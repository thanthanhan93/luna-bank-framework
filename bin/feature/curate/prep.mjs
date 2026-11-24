// curate prep: group fresh session logs and stubs into batches and write run manifests.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from '../../infra/frontmatter.mjs';
import { sessionOf } from '../../entity/log.mjs';
import { BANK } from '../../infra/roots.mjs';
import { project } from '../../infra/git.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { ensureCache, curateDir } from '../../entity/cache.mjs';
import { runStamp, newRunId, runDir, runFiles, writeUnits } from '../../entity/run.mjs';
import { dirs, mds, load2 } from '../../infra/fs.mjs';
import { writeStatus, openRuns, STATES } from '../../entity/run-state.mjs';
import { existsSync } from 'node:fs';
import { logState, liveHold } from '../../entity/log-list.mjs';
import { cfg } from '../../infra/config.mjs';
import { liveTranscripts } from './live.mjs';
import { isStub, stubId, stubLoadedSkills } from '../../entity/stub.mjs';
import { LAYER } from '../../entity/ledger.mjs';
import { layerOf } from './target.mjs';
import { pairUnits, unitText, hasCuratable, EXTRACT_SECTIONS, BATCH_BUDGET } from './sections.mjs';

// Owner of the --skip-session check (prep and drive): null when absent or valid.
export const skipSessionError = v => v !== undefined && (typeof v !== 'string' || v.length < 8) ? '--skip-session needs a session id (full or a prefix of >= 8 chars)' : null;

const intFlag = (v, dflt) => v === undefined ? dflt : Number(v);

// Validated options of `curate prep`; { error } carries the message for exit 2.
function parseOptions(o) {
  const all = !!o.all, batch = intFlag(o.batch, null);
  if (batch !== null && (!Number.isInteger(batch) || batch < 1)) return { error: 'bank: curate prep: --batch needs an integer >= 1' };
  const budget = intFlag(o.budget, BATCH_BUDGET);
  if (!Number.isInteger(budget) || budget < 1) return { error: 'bank: curate prep: --budget needs an integer >= 1' };
  const projs = all ? dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : project()];
  if (!all && !isProjectName(projs[0] || '')) return { error: 'bank: curate prep needs a project (git repo or --project <name>) or --all' };
  const latest = intFlag(o.latest, 0);
  if (!Number.isInteger(latest) || latest < 0) return { error: 'bank: curate prep: --latest needs an integer >= 1' };
  const skip = o['skip-session'];
  const skipErr = skipSessionError(skip);
  if (skipErr) return { error: `bank: curate prep: ${skipErr}` };
  return { batch, budget, projs, latest, skip };
}

// The log and stub files of project p that no open run holds and --skip-session does not name, each with its parsed state.
function collectEntries(p, skip, open) {
  const dir = join(BANK, 'work', p, 'log'), now = Date.now();
  let skipped = 0;
  const held = new Set(open.filter(r => r.project === p).flatMap(r => r.files));
  const entries = mds(dir).map(f => {
    const t = load2(join(dir, f)), pp = parse(t);
    return { f, text: t, session: sessionOf(t), fm: pp.fm, S: logState(join(dir, f), f, pp, now) };
  });
  const E = entries.filter(e => !held.has(e.f))
    .filter(e => !skip || !(
      e.session.startsWith(skip) ||
      (isStub(e.f) && stubId(e.f) === skip.slice(0, 8))
    ) || (skipped++, false));
  if (skipped) console.log(`skip session ${skip}: ${skipped} files`);
  return E;
}

// Units to extract (keep, oldest first) and files that are noise.
function classifyUnits(E, p, live, latest) {
  const logs = E.filter(e => !isStub(e.f)), stubs = E.filter(e => isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
  const { units, orphans } = pairUnits(logs, stubs), noise = [];
  let keep = [];
  const heldLive = liveHold(E, p, live);
  for (const u of units) {
    const l = byF[u.log];
    if (l.S && !l.S.fresh && !heldLive.has(l.f)) keep.push(u);
  }
  for (const f of orphans) {
    const e = byF[f];
    if (!e.S || e.S.fresh || e.S.liveTr) continue;
    noise.push(f);
  }
  // A unit whose log has every extract section blank or only `- none` has nothing to curate: the extractor would
  // return [] and validation would deadlock the run. Route it (log and stub) to noise so the extractor never sees an empty unit.
  const curatable = [];
  for (const u of keep) {
    if (!hasCuratable(byF[u.log].text, EXTRACT_SECTIONS)) noise.push(...[u.log, u.stub].filter(Boolean));
    else {
      const loadedSkills = u.stub
        ? stubLoadedSkills(byF[u.stub].text).filter(t => layerOf(t, p) === LAYER.skill && existsSync(join(BANK, t)))
        : [];
      curatable.push(loadedSkills.length ? { ...u, loadedSkills } : u);
    }
  }
  keep = curatable;
  // log names are YYYY-MM-DD-HHMM: sort by name = time, so batches run in time order and --latest keeps the newest N (orphan stubs are noise, not units)
  keep.sort((a, b) => a.log < b.log ? -1 : a.log > b.log ? 1 : 0);
  if (latest && keep.length > latest) keep.splice(0, keep.length - latest);
  return { keep, noise, byF };
}

// Pack greedily in time order: a new batch starts when the next unit would pass the budget or the unit cap; an oversize unit is alone.
function packBatches(texts, budget, batch) {
  const batches = [];
  let size = 0;
  texts.forEach((t, i) => {
    const last = batches[batches.length - 1];
    if (!last || size + t.length > budget || (batch && last.length >= batch)) { batches.push([i]); size = t.length; }
    else { last.push(i); size += t.length; }
  });
  return batches;
}

function writeRun(ctx, rdir, run, p, { keep, noise, texts, batches, batch, budget, started, left, staged }) {
  const { o } = ctx;
  mkdirSync(rdir, { recursive: true });
  const startCommit = ctx.git('rev-parse', 'HEAD').trim();
  writeUnits(BANK, run, { project: p, batch, budget, batches, units: keep, noise, started, startCommit, staged });
  if (staged) writeStatus(rdir, { state: STATES.running, project: p, ...(o.manual ? { manual: true } : {}) });
  mkdirSync(dirname(runFiles(rdir).prepPrompt(1)), { recursive: true });
  batches.forEach((idx, k) => writeFileSync(runFiles(rdir).prepPrompt(k + 1), idx.map(i => texts[i]).join('\n')));
  if (o.json) console.log(JSON.stringify({ run, dir: rdir, units: keep.length, batches: batches.length }));
  else {
    console.log(`run ${run} ${p}: ${keep.length} units in ${batches.length} batches, ${noise.length} noise, dir ${rdir}`);
    if (left > 0) console.log(`left for a later run: ${left} units`);
  }
}

function prepProject(ctx, p, opts, run0) {
  const { o } = ctx, { batch, budget, latest, skip } = opts;
  const E = collectEntries(p, skip, run0.open);
  if (!E.length) { console.log(`${p}: nothing to curate`); return; }
  const { keep, noise, byF } = classifyUnits(E, p, run0.live, latest);
  if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all fresh)`); return; }
  const started = Date.now(), run = newRunId(BANK, run0.stamp, p);
  const rdir = runDir(BANK, run);
  let texts = keep.map(u => unitText(u, byF[u.log].text));
  const batches = packBatches(texts, budget, batch);
  // --one-batch: a background run takes only the oldest units that fit one batch; the rest stay out of the run, so they stay uncurated
  let left = 0;
  if (o['one-batch'] && batches.length) {
    const n = batches[0].length;
    left = keep.length - n;
    keep.splice(n);
    texts = texts.slice(0, n);
    batches.splice(1);
  }
  writeRun(ctx, rdir, run, p, { keep, noise, texts, batches, batch, budget, started, left, staged: run0.staged });
}

export function prep(ctx) {
  const { o } = ctx;
  const opts = parseOptions(o);
  if (opts.error) {
    console.error(opts.error);
    return 2;
  }
  ensureCache(BANK);
  const run0 = { stamp: runStamp(), staged: !!o.stage, open: openRuns(curateDir(BANK)), live: liveTranscripts() };
  for (const p of opts.projs) prepProject(ctx, p, opts, run0);
  return 0;
}
