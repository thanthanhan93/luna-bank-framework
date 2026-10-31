// Background-curate run state: status.json per run dir, the open-run listing, the atomic lock and the start gate. Domain module; imports node: builtins, util.mjs, logs.mjs.
// RUN_STALE_MS must exceed the worst-case run time (sum of role timeouts over the run's waves) so a live run is never reclaimed as failed.
import { existsSync, readdirSync, mkdirSync, renameSync, rmSync, statSync, accessSync, readFileSync, writeFileSync, constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, delimiter } from 'node:path';
import { readJson, writeJson } from './util.mjs';
import { CURATE_AT, settledLogCount } from './logs.mjs';

export const STATES = Object.freeze({ running: 'running', ready: 'ready', failed: 'failed', expired: 'expired', reviewed: 'reviewed' }); // owner of the run state names
export const READY_EXPIRY_MS = 7 * 864e5, RUN_STALE_MS = 2 * 36e5, FAILED_COOLDOWN_MS = 6 * 36e5, PRUNE_AFTER_MS = 30 * 864e5;
// One window boundary for every `at`-based window (cooldown, notice expiry): strictly younger than the window.
const within = (at, windowMs, now) => now - at < windowMs;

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
  if (existsSync(join(runDir, 'committed.txt'))) return STATES.reviewed;
  if (s.state === STATES.running) return now - s.at > RUN_STALE_MS ? STATES.failed : STATES.running;
  if (s.state === STATES.ready) return now - s.at > READY_EXPIRY_MS ? STATES.expired : STATES.ready;
  return s.state === STATES.failed ? STATES.failed : null;
}

export function openRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return [];
  const out = [];
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run);
    const state = runState(dir, now);
    if (state !== STATES.running && state !== STATES.ready) continue;
    let u;
    try { u = readJson(join(dir, 'units.json')); } catch { continue; }
    out.push({ run, dir, project: u.project, state, manual: !!readStatus(dir)?.manual, files: Object.keys(u.files || {}) });
  }
  return out;
}

// Newest run (by dir name) of the project, shown only when it is ready or failed within READY_EXPIRY_MS; anything newer-and-else (reviewed, running, expired) hides older runs, so null. The returned status carries the effective state (a stale running run reads as failed).
export function noticeRun(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  for (const run of readdirSync(cacheDir).sort().reverse()) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.manual || s.project !== project) continue;
    const state = runState(dir, now);
    return state === STATES.ready || (state === STATES.failed && within(s.at, READY_EXPIRY_MS, now)) ? { run, status: { ...s, state } } : null;
  }
  return null;
}

// Newest failed run of the project whose `at` is within FAILED_COOLDOWN_MS: {step, until} or null. A stale running run reads as failed (runState).
function recentFailure(cacheDir, project, now) {
  if (!existsSync(cacheDir)) return null;
  let best = null;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.manual || s.project !== project || runState(dir, now) !== STATES.failed || !within(s.at, FAILED_COOLDOWN_MS, now)) continue;
    if (!best || s.at > best.at) best = { at: s.at, step: s.step };
  }
  return best && { step: best.step, until: best.at + FAILED_COOLDOWN_MS };
}

// Delete failed, expired and reviewed runs whose status is older than PRUNE_AFTER_MS. Running and ready runs, runs without status.json and non-run entries (bg.lock, bg.log) stay.
export function pruneRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir), state = s && runState(dir, now);
    if ((state === STATES.failed || state === STATES.expired || state === STATES.reviewed) && !within(s.at, PRUNE_AFTER_MS, now)) rmSync(dir, { recursive: true, force: true });
  }
}

export const LOCK_STALE_MS = RUN_STALE_MS; // one constant: a live driver's lock is never reclaimed

// Atomic: non-recursive mkdir, the second taker gets EEXIST. A lock older than LOCK_STALE_MS (crashed driver) is reclaimed by renaming it to a unique name (one rename wins, the loser gets ENOENT and returns false), removing it, then retaking once.
export function takeLock(cacheDir, now = Date.now()) {
  const lock = join(cacheDir, 'bg.lock');
  mkdirSync(cacheDir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { mkdirSync(lock); writeFileSync(join(lock, 'owner'), randomUUID()); return true; } catch (e) { if (e.code !== 'EEXIST') return false; }
    let age; try { age = now - statSync(lock).mtimeMs; } catch { continue; }
    if (age <= LOCK_STALE_MS) return false;
    const moved = join(cacheDir, `bg.lock.stale-${process.pid}-${Date.now()}`);
    try { renameSync(lock, moved); } catch { return false; }
    rmSync(moved, { recursive: true, force: true });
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
  if (open.some(r => r.state === STATES.running)) return { ok: false, reason: 'running' };
  if (open.some(r => r.state === STATES.ready)) return { ok: false, reason: 'unreviewed' };
  const failed = recentFailure(cacheDir, project, now);
  if (failed) return { ok: false, reason: 'cooldown', ...failed };
  if (!takeLock(cacheDir, now)) return { ok: false, reason: 'locked' };
  pruneRuns(cacheDir, now);
  return { ok: true };
}
