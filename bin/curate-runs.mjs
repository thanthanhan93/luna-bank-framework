// Background-curate run state: status.json per run dir, the open-run listing, the atomic lock and the start gate. Domain module; imports node: builtins, util.mjs, logs.mjs, paths.mjs.
// RUN_STALE_MS must exceed the worst-case run time (sum of role timeouts over the run's waves) so a live run is never reclaimed as failed.
import { existsSync, readdirSync, mkdirSync, rmSync, statSync, accessSync, readFileSync, writeFileSync, constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, delimiter } from 'node:path';
import { readJson, writeJson } from './util.mjs';
import { CURATE_AT, settledLogCount } from './logs.mjs';

export const READY_EXPIRY_MS = 7 * 864e5, RUN_STALE_MS = 2 * 36e5, FAILED_COOLDOWN_MS = 6 * 36e5;

export const ERROR_MAX = 300;
export function writeStatus(runDir, s) {
  const e = s.error == null ? {} : { error: String(s.error).slice(0, ERROR_MAX) };
  writeJson(join(runDir, 'status.json'), { ...s, ...e, at: Date.now() });
}

export function readStatus(runDir) {
  try { return readJson(join(runDir, 'status.json')); } catch { return null; }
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

// Atomic: non-recursive mkdir, the second taker gets EEXIST. A lock older than LOCK_STALE_MS (crashed driver) is removed and retaken once.
export function takeLock(cacheDir, now = Date.now()) {
  const lock = join(cacheDir, 'bg.lock');
  mkdirSync(cacheDir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { mkdirSync(lock); writeFileSync(join(lock, 'owner'), randomUUID()); return true; } catch (e) { if (e.code !== 'EEXIST') return false; }
    let age; try { age = now - statSync(lock).mtimeMs; } catch { continue; }
    if (age <= LOCK_STALE_MS) return false;
    rmSync(lock, { recursive: true, force: true });
  }
  return false;
}
// Token written into the lock dir by takeLock: the driver spawned after a successful gate proves it owns the lock by presenting it.
export function lockToken(cacheDir) {
  try { return readFileSync(join(cacheDir, 'bg.lock', 'owner'), 'utf8'); } catch { return null; }
}
export function releaseLock(cacheDir) { rmSync(join(cacheDir, 'bg.lock'), { recursive: true, force: true }); }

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
