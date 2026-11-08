// Run-state entity: the one owner of a curate run's status.json, the state names and the windows (stale, cooldown, prune). Run id and run dir stay in run.mjs.
// RUN_STALE_MS must exceed the worst-case run time (sum of role timeouts) so a live run is never reclaimed as failed.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from '../infra/util.mjs';
import { LOCK_STALE_MS } from '../infra/lock.mjs';
import { unitsFile } from './run.mjs';

export const STATES = Object.freeze({ running: 'running', ready: 'ready', failed: 'failed', reviewed: 'reviewed' });
export const RUN_STALE_MS = LOCK_STALE_MS, FAILED_COOLDOWN_MS = 6 * 36e5, PRUNE_AFTER_MS = 30 * 864e5;
export const ERROR_MAX = 300;
// One boundary for every `at`-based window: strictly younger than the window.
const within = (at, windowMs, now) => now - at < windowMs;

export function writeStatus(runDir, s) {
  const e = s.error == null ? {} : { error: String(s.error).slice(0, ERROR_MAX) };
  writeJson(join(runDir, 'status.json'), { ...s, ...e, at: Date.now() });
}

export function readStatus(runDir) {
  try { return readJson(join(runDir, 'status.json')); } catch { return null; }
}

// A ready run stays ready at any age: only the user's review ends it.
export function runState(runDir, now = Date.now()) {
  const s = readStatus(runDir);
  if (!s) return null;
  if (existsSync(join(runDir, 'committed.txt'))) return STATES.reviewed;
  if (s.state === STATES.running) return now - s.at > RUN_STALE_MS ? STATES.failed : STATES.running;
  if (s.state === STATES.ready) return STATES.ready;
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
    try { u = readJson(unitsFile(dir)); } catch { continue; }
    out.push({ run, dir, project: u.project, state, manual: !!readStatus(dir)?.manual, files: Object.keys(u.files || {}) });
  }
  return out;
}

// Notice run for the project: its newest non-manual run (by dir name), shown only when ready or failed within FAILED_COOLDOWN_MS; a newer reviewed or running run hides older ones. A ready run of any project (manual included) blocks the gate, so when the project has no notice of its own, the newest ready run anywhere shows. The returned status carries the effective state (a stale running run reads as failed) and its project.
export function noticeRun(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  const runs = readdirSync(cacheDir).sort().reverse();
  let own = null;
  for (const run of runs) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.manual || s.project !== project) continue;
    const state = runState(dir, now);
    if (state === STATES.ready || (state === STATES.failed && within(s.at, FAILED_COOLDOWN_MS, now))) own = { run, status: { ...s, state } };
    break;
  }
  if (own) return own;
  for (const run of runs) {
    const dir = join(cacheDir, run);
    if (runState(dir, now) === STATES.ready) return { run, status: { ...readStatus(dir), state: STATES.ready } };
  }
  return null;
}

// Newest non-manual failed run of the project inside FAILED_COOLDOWN_MS: {step, until} or null. A stale running run reads as failed (runState).
export function recentFailure(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  let best = null;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.manual || s.project !== project || runState(dir, now) !== STATES.failed || !within(s.at, FAILED_COOLDOWN_MS, now)) continue;
    if (!best || s.at > best.at) best = { at: s.at, step: s.step };
  }
  return best && { step: best.step, until: best.at + FAILED_COOLDOWN_MS };
}

// Delete failed and reviewed runs whose status is older than PRUNE_AFTER_MS. Running and ready runs, runs without status.json and non-run entries (bg.lock, bg.log) stay.
export function pruneRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir), state = s && runState(dir, now);
    if ((state === STATES.failed || state === STATES.reviewed) && !within(s.at, PRUNE_AFTER_MS, now)) rmSync(dir, { recursive: true, force: true });
  }
}
