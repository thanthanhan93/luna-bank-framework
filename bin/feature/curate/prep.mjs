// curate prep: group settled session logs and stubs into batches and write run manifests.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from '../../infra/frontmatter.mjs';
import { sessionOf } from '../../entity/log.mjs';
import { BANK } from '../../infra/roots.mjs';
import { project } from '../../infra/git.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { initCacheDir, curateDir } from '../../entity/cache.mjs';
import { runStamp, newRunId, runDir, runFiles, writeUnits } from '../../entity/run.mjs';
import { dirs, mds, load2 } from '../../infra/fs.mjs';
import { writeStatus, openRuns, STATES } from '../../entity/run-state.mjs';
import { existsSync } from 'node:fs';
import { logState, readSessionPids } from '../../entity/log-list.mjs';
import { cfg } from '../../infra/config.mjs';
import { isStub, stubId, stubLoadedSkills } from '../../entity/stub.mjs';
import { LAYER } from '../../entity/ledger.mjs';
import { layerOf } from './target.mjs';
import { pairUnits, unitText, hasCuratable, EXTRACT_SECTIONS } from '../../infra/sections.mjs';

/**
 * @typedef {{ f: string, text: string, session: string, fm: Record<string, unknown> | null, S: ReturnType<typeof logState> }} PrepEntry
 * @typedef {{ batch: number | null, budget: number, projs: string[], latest: number, maxBatches: number | null, skip: string | undefined }} PrepOpts
 * @typedef {{ o: Record<string, unknown>, git: (...args: string[]) => string }} PrepCtx
 */

/** @param {unknown} v */
export const skipSessionError = v => v !== undefined && (typeof v !== 'string' || v.length < 8) ? '--skip-session needs a session id (full or a prefix of >= 8 chars)' : null;

/**
 * @template T
 * @param {unknown} v
 * @param {T} dflt
 */
const intFlag = (v, dflt) => v === undefined ? dflt : Number(v);

/**
 * @param {Record<string, unknown>} o
 * @returns {{ error: string } | ({ error?: undefined } & PrepOpts)}
 */
function parseOptions(o) {
  const all = !!o.all, batch = intFlag(o.batch, null);
  if (batch !== null && (!Number.isInteger(batch) || batch < 1)) return { error: 'bank: curate prep: --batch needs an integer >= 1' };
  const budget = intFlag(o.budget, cfg('curate.batch_budget_chars'));
  if (!Number.isInteger(budget) || budget < 1) return { error: 'bank: curate prep: --budget needs an integer >= 1' };
  const projs = all ? dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : project()];
  if (!all && !isProjectName(projs[0] || '')) return { error: 'bank: curate prep needs a project (git repo or --project <name>) or --all' };
  const latest = intFlag(o.latest, 0);
  if (!Number.isInteger(latest) || (o.latest !== undefined && latest < 1)) return { error: 'bank: curate prep: --latest needs an integer >= 1' };
  const maxBatches = intFlag(o['max-batches'], null);
  if (maxBatches !== null && (!Number.isInteger(maxBatches) || maxBatches < 1)) return { error: 'bank: curate prep: --max-batches needs an integer >= 1' };
  const skip = /** @type {string | undefined} */ (o['skip-session']);
  const skipErr = skipSessionError(skip);
  if (skipErr) return { error: `bank: curate prep: ${skipErr}` };
  return { batch, budget, projs, latest, maxBatches, skip };
}

/**
 * @param {string} p
 * @param {string | undefined} skip
 * @param {ReturnType<typeof openRuns>} open
 * @param {ReturnType<typeof readSessionPids>} pids
 * @returns {PrepEntry[]}
 */
function collectEntries(p, skip, open, pids) {
  const dir = join(BANK, 'work', p, 'log'), now = Date.now();
  let skipped = 0;
  const held = new Set(open.filter(r => r.project === p).flatMap(r => r.files));
  const entries = mds(dir).map(f => {
    const t = load2(join(dir, f)), pp = parse(t);
    return { f, text: t, session: sessionOf(t), fm: pp.fm, S: logState(join(dir, f), f, pp, now, { pids }) };
  });
  const E = entries.filter(e => !held.has(e.f))
    .filter(e => !skip || !(
      e.session.startsWith(skip) ||
      (isStub(e.f) && stubId(e.f) === skip.slice(0, 8))
    ) || (skipped++, false));
  if (skipped) console.log(`skip session ${skip}: ${skipped} files`);
  return E;
}

/**
 * @param {PrepEntry[]} E
 * @param {string} p
 * @param {number} latest
 */
function classifyUnits(E, p, latest) {
  const logs = E.filter(e => !isStub(e.f)), stubs = E.filter(e => isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
  const { units, orphans } = pairUnits(logs, stubs);
  /** @type {string[]} */
  const noise = [];
  let keep = [];
  for (const u of units) {
    const l = byF[u.log];
    if (l.S?.ended) keep.push(u);
  }
  for (const f of orphans) {
    const e = byF[f];
    if (!e.S?.ended) continue;
    noise.push(f);
  }
  /** @type {(typeof keep[number] & { loadedSkills?: string[] })[]} */
  const curatable = [];
  for (const u of keep) {
    if (!hasCuratable(byF[u.log].text, EXTRACT_SECTIONS)) noise.push(.../** @type {string[]} */ ([u.log, u.stub].filter(Boolean)));
    else {
      const loadedSkills = u.stub
        ? stubLoadedSkills(byF[u.stub].text).filter(t => layerOf(t, p) === LAYER.skill && existsSync(join(BANK, t)))
        : [];
      curatable.push(loadedSkills.length ? { ...u, loadedSkills } : u);
    }
  }
  keep = curatable;
  keep.sort((a, b) => a.log < b.log ? -1 : a.log > b.log ? 1 : 0);
  if (latest && keep.length > latest) keep.splice(0, keep.length - latest);
  return { keep, noise, byF };
}

/**
 * @param {string[]} texts
 * @param {number} budget
 * @param {number | null} batch
 */
function packBatches(texts, budget, batch) {
  /** @type {number[][]} */
  const batches = [];
  let size = 0;
  texts.forEach((t, i) => {
    const last = batches[batches.length - 1];
    if (!last || size + t.length > budget || (batch && last.length >= batch)) { batches.push([i]); size = t.length; }
    else { last.push(i); size += t.length; }
  });
  return batches;
}

/**
 * @param {PrepCtx} ctx
 * @param {string} rdir
 * @param {string} run
 * @param {string} p
 * @param {{ keep: unknown[], noise: string[], texts: string[], batches: number[][], batch: number | null, budget: number, started: number, left: number }} data
 */
function writeRun(ctx, rdir, run, p, { keep, noise, texts, batches, batch, budget, started, left }) {
  const { o } = ctx;
  mkdirSync(rdir, { recursive: true });
  const startCommit = ctx.git('rev-parse', 'HEAD').trim();
  writeUnits(BANK, run, { project: p, batch, budget, batches, units: keep, noise, started, startCommit, ...(left > 0 ? { left } : {}) });
  writeStatus(rdir, { state: STATES.running, project: p, ...(o.manual ? { manual: true } : {}) });
  mkdirSync(dirname(runFiles(rdir).prepPrompt(1)), { recursive: true });
  batches.forEach((idx, k) => writeFileSync(runFiles(rdir).prepPrompt(k + 1), idx.map(i => texts[i]).join('\n')));
  if (o.json) console.log(JSON.stringify({ run, dir: rdir, units: keep.length, batches: batches.length, ...(left > 0 ? { left } : {}) }));
  else {
    console.log(`run ${run} ${p}: ${keep.length} units in ${batches.length} batches, ${noise.length} noise, dir ${rdir}`);
    if (left > 0) console.log(`left for a later run: ${left} units`);
  }
}

/**
 * @param {PrepCtx} ctx
 * @param {string} p
 * @param {PrepOpts} opts
 * @param {{ stamp: string, open: ReturnType<typeof openRuns>, pids: ReturnType<typeof readSessionPids> }} run0
 */
function prepProject(ctx, p, opts, run0) {
  const { batch, budget, latest, skip } = opts;
  const E = collectEntries(p, skip, run0.open, run0.pids);
  if (!E.length) { console.log(`${p}: nothing to curate`); return; }
  const { keep, noise, byF } = classifyUnits(E, p, latest);
  if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all active)`); return; }
  const started = Date.now(), run = newRunId(BANK, run0.stamp, p);
  const rdir = runDir(BANK, run);
  let texts = keep.map(u => unitText(u, byF[u.log].text));
  const batches = packBatches(texts, budget, batch);
  let left = 0;
  if (opts.maxBatches !== null && batches.length > opts.maxBatches) {
    const n = batches.slice(0, opts.maxBatches).reduce((acc, b) => acc + b.length, 0);
    left = keep.length - n;
    keep.splice(n);
    texts = texts.slice(0, n);
    batches.splice(opts.maxBatches);
  }
  writeRun(ctx, rdir, run, p, { keep, noise, texts, batches, batch, budget, started, left });
}

/** @param {PrepCtx} ctx */
export function prep(ctx) {
  const { o } = ctx;
  const opts = parseOptions(o);
  if (opts.error) {
    console.error(opts.error);
    return 2;
  }
  initCacheDir(BANK);
  const run0 = { stamp: runStamp(), open: openRuns(curateDir(BANK)), pids: readSessionPids() };
  const parsed = /** @type {PrepOpts} */ (opts);
  for (const p of parsed.projs) prepProject(ctx, p, parsed, run0);
  return 0;
}
