// curate prep: group fresh session logs and stubs into batches and write run manifests.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '../../infra/frontmatter.mjs';
import { sessionOf } from '../../entity/log.mjs';
import { BANK } from '../../infra/roots.mjs';
import { project } from '../../infra/git.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { ensureCache, curateDir } from '../../entity/cache.mjs';
import { runStamp, newRunId, runDir, writeUnits } from '../../entity/run.mjs';
import { dirs, mds, load2 } from '../../infra/fs.mjs';
import { writeStatus, openRuns, STATES } from '../../entity/run-state.mjs';
import { existsSync } from 'node:fs';
import { logState } from '../../entity/log-list.mjs';
import { cfg } from '../../infra/config.mjs';
import * as claudeSource from '../../source/claude.mjs';
import * as piSource from '../../source/pi.mjs';
import { isStub, stubNoise, stubId } from '../../entity/stub.mjs';
import { pairUnits, unitText, hasCuratable, EXTRACT_SECTIONS, BATCH_BUDGET } from './sections.mjs';

// Sessions whose Claude Code or pi transcript was touched within windows.transcript_fresh_ms: their ids and their projects (project of the transcript's cwd).
// prep holds an unclosed log of a live session; a log without `session:` has no link to its transcript, so it waits while any session of its project is live.
function liveTranscripts(now = Date.now()) {
  const since = now - cfg('windows.transcript_fresh_ms'), ids = new Set(), projects = new Set(), byCwd = new Map();
  for (const c of [claudeSource, piSource].flatMap(src => src.list(since))) {
    ids.add(c.session_id);
    if (c.cwd && !byCwd.has(c.cwd)) byCwd.set(c.cwd, existsSync(c.cwd) ? project(c.cwd) : '');
    if (byCwd.get(c.cwd)) projects.add(byCwd.get(c.cwd));
  }
  return { ids, projects };
}

// Owner of the --skip-session check (prep and drive): null when absent or valid.
export const skipSessionError = v => v !== undefined && (typeof v !== 'string' || v.length < 8) ? '--skip-session needs a session id (full or a prefix of >= 8 chars)' : null;

export function prep(ctx) {
  const { o } = ctx;
  const all = !!o.all, batch = o.batch === undefined ? null : Number(o.batch);
  if (batch !== null && (!Number.isInteger(batch) || batch < 1)) {
    console.error('bank: curate prep: --batch needs an integer >= 1');
    return 2;
  }
  const budget = o.budget === undefined ? BATCH_BUDGET : Number(o.budget);
  if (!Number.isInteger(budget) || budget < 1) {
    console.error('bank: curate prep: --budget needs an integer >= 1');
    return 2;
  }
  const projs = all ? dirs(join(BANK, 'work')).sort() : [typeof o.project === 'string' ? o.project : project()];
  if (!all && !isProjectName(projs[0] || '')) {
    console.error('bank: curate prep needs a project (git repo or --project <name>) or --all');
    return 2;
  }
  const latest = o.latest === undefined ? 0 : Number(o.latest);
  if (!Number.isInteger(latest) || latest < 0) {
    console.error('bank: curate prep: --latest needs an integer >= 1');
    return 2;
  }
  const skip = o['skip-session'];
  const skipErr = skipSessionError(skip);
  if (skipErr) {
    console.error(`bank: curate prep: ${skipErr}`);
    return 2;
  }
  ensureCache(BANK);
  const stamp = runStamp(), staged = !!o.stage, open = openRuns(curateDir(BANK)), live = liveTranscripts();
  for (const p of projs) {
    const dir = join(BANK, 'work', p, 'log'), now = Date.now();
    let skipped = 0;
    const held = new Set(open.filter(r => r.project === p).flatMap(r => r.files));
    const entries = mds(dir).map(f => {
      const t = load2(join(dir, f)), pp = parse(t);
      return { f, text: t, session: sessionOf(t), fm: pp.fm, S: logState(join(dir, f), f, pp, now) };
    });
    const liveSessions = new Set(entries.filter(e => isStub(e.f) && e.session && e.S?.liveTr).map(e => e.session));
    const E = entries.filter(e => !held.has(e.f))
      .filter(e => !skip || !(
        e.session.startsWith(skip) ||
        (isStub(e.f) && stubId(e.f) === skip.slice(0, 8))
      ) || (skipped++, false));
    if (skipped) console.log(`skip session ${skip}: ${skipped} files`);
    if (!E.length) { console.log(`${p}: nothing to curate`); continue; }
    const logs = E.filter(e => !isStub(e.f)), stubs = E.filter(e => isStub(e.f)), byF = Object.fromEntries(E.map(e => [e.f, e]));
    const { units, orphans } = pairUnits(logs, stubs), keep = [], noise = [];
    // R1: an unclosed log waits while its session is live; without `session:`, while any session of the project is live
    const liveProject = live.projects.has(p) || liveSessions.size > 0;
    const inUse = l => !l.S.isClosed && (l.session ? live.ids.has(l.session) : liveProject);
    for (const u of units) {
      const l = byF[u.log];
      if (l.S && !l.S.fresh && !liveSessions.has(l.session) && !inUse(l)) keep.push(u);
    }
    for (const f of orphans) {
      const e = byF[f];
      if (!e.S || e.S.fresh || e.S.liveTr) continue;
      if (stubNoise(e.text)) noise.push(f);
      else keep.push({ log: f, stub: null, orphan: true });
    }
    // A unit whose every extract section is blank or only `- none` (e.g. a stub without a `signals:` heading, or a
    // log with no Lessons/Failures/Facts) has nothing to curate: the extractor would return [] and
    // validation would deadlock the run. Route it to noise so the extractor never sees an empty unit.
    const curatable = [];
    for (const u of keep) {
      const l = byF[u.log], s = u.stub && byF[u.stub];
      const logSections = u.orphan ? EXTRACT_SECTIONS.stub : EXTRACT_SECTIONS.log;
      const blank = !hasCuratable(l.text, logSections) &&
        (!u.stub || !hasCuratable(s.text, EXTRACT_SECTIONS.stub));
      if (blank) noise.push(...[u.log, u.stub].filter(Boolean));
      else curatable.push(u);
    }
    keep.length = 0;
    keep.push(...curatable);
    // log names are YYYY-MM-DD-HHMM: sort by name = time, so batches run in time order and --latest keeps the newest N (orphans included)
    keep.sort((a, b) => a.log < b.log ? -1 : a.log > b.log ? 1 : 0);
    if (latest && keep.length > latest) keep.splice(0, keep.length - latest);
    if (!keep.length && !noise.length) { console.log(`${p}: nothing to curate (all fresh)`); continue; }
    const started = Date.now(), run = newRunId(BANK, stamp, p);
    const rdir = runDir(BANK, run);
    let texts = keep.map(u => unitText(u, byF[u.log].text, u.stub ? byF[u.stub].text : ''));
    // pack greedily in time order: a new batch starts when the next unit would pass the budget or the unit cap; an oversize unit is alone
    const batches = [];
    let size = 0;
    texts.forEach((t, i) => {
      const last = batches[batches.length - 1];
      if (!last || size + t.length > budget || (batch && last.length >= batch)) { batches.push([i]); size = t.length; }
      else { last.push(i); size += t.length; }
    });
    // --one-batch: a background run takes only the oldest units that fit one batch; the rest stay out of the run, so they stay uncurated
    let left = 0;
    if (o['one-batch'] && batches.length) {
      const n = batches[0].length;
      left = keep.length - n;
      keep.splice(n);
      texts = texts.slice(0, n);
      batches.splice(1);
    }
    mkdirSync(rdir, { recursive: true });
    const startCommit = ctx.git('rev-parse', 'HEAD').trim();
    writeUnits(BANK, run, { project: p, batch, budget, batches, units: keep, noise, started, startCommit, staged });
    if (staged) writeStatus(rdir, { state: STATES.running, project: p, ...(o.manual ? { manual: true } : {}) });
    batches.forEach((idx, k) => writeFileSync(join(rdir, `batch-${k + 1}.prompt.md`), idx.map(i => texts[i]).join('\n')));
    if (o.json) console.log(JSON.stringify({ run, dir: rdir, units: keep.length, batches: batches.length }));
    else {
      console.log(`run ${run} ${p}: ${keep.length} units in ${batches.length} batches, ${noise.length} noise, dir ${rdir}`);
      if (left > 0) console.log(`left for a later run: ${left} units`);
    }
  }
  return 0;
}
