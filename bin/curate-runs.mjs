// Curate run dirs: status.json, agents.jsonl (one row per background agent call), outcome counts (runCounts), the open-run listing, the lock and the start gate.
// Domain module; imports node: builtins, util.mjs, logs.mjs.
// RUN_STALE_MS must exceed the worst-case run time (sum of role timeouts over the run's waves) so a live run is never reclaimed as failed.
import { existsSync, readdirSync, readFileSync, appendFileSync, accessSync, constants } from 'node:fs';
import { join, delimiter } from 'node:path';
import { readJson, writeJson, dirLock, dirUnlock } from './util.mjs';
import { CURATE_AT, settledLogCount } from './logs.mjs';

export const READY_EXPIRY_MS = 7 * 864e5, RUN_STALE_MS = 2 * 36e5, FAILED_COOLDOWN_MS = 6 * 36e5;

export function writeStatus(runDir, s) {
  writeJson(join(runDir, 'status.json'), { ...s, at: Date.now() });
}

export function readStatus(runDir) {
  try { return readJson(join(runDir, 'status.json')); } catch { return null; }
}

// agents.jsonl: one row per background agent call {role, ok, ms, model, in, cw, cr, out, reportedUsd, error?, at}; tokens null = spend unknown (no result json).
export function appendAgentRow(runDir, row) {
  appendFileSync(join(runDir, 'agents.jsonl'), JSON.stringify({ ...row, at: Date.now() }) + '\n');
}
export function readAgentRows(runDir) {
  let t; try { t = readFileSync(join(runDir, 'agents.jsonl'), 'utf8'); } catch { return []; }
  return t.split('\n').flatMap(l => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
}

// Outcome counts of one run dir, one owner of its file names. null = that file is missing; partial = the run predates
// claims-fact.json (older schema, or stopped before validate). apply.json: {applied, declined, vetoed} or the older [{target, outcome}].
export function runCounts(runDir) {
  const j = f => { try { return readJson(join(runDir, f)); } catch { return null; } };
  const len = f => { const v = j(f); return Array.isArray(v) ? v.length : null; };
  const u = j('units.json'), units = Array.isArray(u?.units) ? u.units : null;
  const man = j(join('writer', 'manifest.json')), dr = j('drafts.json'), ap = j('apply.json');
  const st = s => Array.isArray(man) ? man.filter(e => e?.status === s).length : null;
  const old = Array.isArray(ap), arr = k => old ? null : Array.isArray(ap?.[k]) ? ap[k] : null;
  return {
    project: u?.project ?? null, started: typeof u?.started === 'number' ? u.started : null,
    mode: existsSync(join(runDir, 'status.json')) ? 'background' : 'manual',
    units: units?.length ?? null,
    logs: units ? units.filter(x => !x?.orphan).length : null,
    stubs: units ? units.filter(x => x?.orphan || x?.stub).length : null,
    noise: Array.isArray(u?.noise) ? u.noise.length : null,
    facts: len('claims-fact.json'), lessons: len('claims-lesson.json'), drops: len('drops.json'),
    notesNew: st('new'), notesUpdated: st('updated'), notesSkipped: st('skip'),
    drafts: Array.isArray(dr) ? dr.filter(e => !e?.skip).length : null,
    draftsSkipped: Array.isArray(dr) ? dr.filter(e => e?.skip).length : null,
    applied: ap === null ? null : old ? ap.filter(e => e?.outcome === 'written').length : arr('applied')?.length ?? null,
    rulesApplied: ap === null ? null : old ? ap.filter(e => e?.outcome === 'written' && /^rules\//.test(e?.target || '')).length : arr('applied')?.filter(e => e?.kind === 'rule').length ?? null,
    declined: ap === null ? null : old ? ap.filter(e => e?.outcome === 'declined').length : arr('declined')?.length ?? null,
    vetoed: ap === null || old ? null : arr('vetoed')?.length ?? null,
    committed: existsSync(join(runDir, 'committed.txt')),
    partial: !existsSync(join(runDir, 'claims-fact.json')),
  };
}

export function runState(runDir, now = Date.now()) {
  const s = readStatus(runDir);
  if (!s) return null;
  if (existsSync(join(runDir, 'committed.txt'))) return 'reviewed';
  if (s.state === 'running') return now - s.at > RUN_STALE_MS ? 'failed' : 'running';
  if (s.state === 'ready') return now - s.at > READY_EXPIRY_MS ? 'expired' : 'ready';
  return s.state === 'failed' ? 'failed' : null;
}

export function openRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return [];
  const out = [];
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run);
    const state = runState(dir, now);
    if (state !== 'running' && state !== 'ready') continue;
    let u;
    try { u = readJson(join(dir, 'units.json')); } catch { continue; }
    out.push({ run, dir, project: u.project, state, files: Object.keys(u.files || {}) });
  }
  return out;
}

// Newest run (by dir name) of the project that is ready, or failed with `at` within READY_EXPIRY_MS. The returned status carries the effective state (a stale running run reads as failed).
export function noticeRun(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  for (const run of readdirSync(cacheDir).sort().reverse()) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.project !== project) continue;
    const state = runState(dir, now);
    if (state === 'ready' || (state === 'failed' && now - s.at <= READY_EXPIRY_MS)) return { run, status: { ...s, state } };
  }
  return null;
}

// Newest failed run of the project whose `at` is within FAILED_COOLDOWN_MS: {step, until} or null. A stale running run reads as failed (runState).
function recentFailure(cacheDir, project, now) {
  if (!existsSync(cacheDir)) return null;
  let best = null;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.project !== project || runState(dir, now) !== 'failed' || now - s.at >= FAILED_COOLDOWN_MS) continue;
    if (!best || s.at > best.at) best = { at: s.at, step: s.step };
  }
  return best && { step: best.step, until: best.at + FAILED_COOLDOWN_MS };
}

export const LOCK_STALE_MS = RUN_STALE_MS; // one constant: a live driver's lock is never reclaimed

// Atomic (util.mjs dirLock): the second taker loses; a lock older than LOCK_STALE_MS (crashed driver) is reclaimed.
export function takeLock(cacheDir, now = Date.now()) { return dirLock(join(cacheDir, 'bg.lock'), LOCK_STALE_MS, now); }
export function releaseLock(cacheDir) { dirUnlock(join(cacheDir, 'bg.lock')); }

const onPath = name => (process.env.PATH || '').split(delimiter).some(d => { try { accessSync(join(d, name), constants.X_OK); return true; } catch { return false; } });

// {ok:true} = lock held, caller releases. Order matters: the lock is taken last so a refused gate never leaves one.
export function gate({ project, cacheDir, now = Date.now(), which = onPath }) {
  if (!which('claude')) return { ok: false, reason: 'no-claude' };
  if (settledLogCount(project, now) < CURATE_AT) return { ok: false, reason: 'below-threshold' };
  const open = openRuns(cacheDir, now);
  if (open.some(r => r.state === 'running')) return { ok: false, reason: 'running' };
  if (open.some(r => r.state === 'ready')) return { ok: false, reason: 'unreviewed' };
  const failed = recentFailure(cacheDir, project, now);
  if (failed) return { ok: false, reason: 'cooldown', ...failed };
  return takeLock(cacheDir, now) ? { ok: true } : { ok: false, reason: 'locked' };
}
