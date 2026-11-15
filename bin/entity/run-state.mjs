// Run-state entity: the one owner of a curate run's status.json, the state names and the windows (stale, cooldown, prune). Run id and run dir stay in run.mjs.
// RUN_STALE_MS must exceed the worst-case run time (sum of role timeouts) so a live run is never reclaimed as failed.
import { existsSync, readdirSync, rmSync, appendFileSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from '../infra/util.mjs';
import { LOCK_STALE_MS } from '../infra/lock.mjs';
import { unitsFile, sourceFiles, RUN_RE } from './run.mjs';
import { RUNS_LOG_FILE } from './cache.mjs';

export const STATES = Object.freeze({ running: 'running', ready: 'ready', failed: 'failed', reviewed: 'reviewed' });
export const RUN_STALE_MS = LOCK_STALE_MS, FAILED_COOLDOWN_MS = 6 * 36e5, PRUNE_AFTER_MS = 30 * 864e5;
export const ERROR_MAX = 300;
// One boundary for every `at`-based window: strictly younger than the window.
const within = (at, windowMs, now) => now - at < windowMs;

// Failure classes: infra (model, auth, budget, router, empty reply: a retry cannot help), timeout (killed: out of time, or stuck repeating a failing call), content (a step or verify rejected the output).
export const FAIL_CLASSES = Object.freeze({ infra: 'infra', timeout: 'timeout', content: 'content' });
const STUCK = 'stuck: ';
// Error of a role call killed for repeating one failing tool call; owned here so failClass reads it as a kill, not a content failure.
export const stuckError = (n, call) => `${STUCK}${n} failed calls in a row: ${call}`;
const INFRA = /^preflight:|unrecognized_model|selected model|authenticate|invalid api key|error_max_budget|empty or malformed|ECONNREFUSED|fetch failed/i;
export const failClass = error => {
  const s = String(error ?? '');
  if (INFRA.test(s)) return FAIL_CLASSES.infra;
  return s === 'timeout' || s.startsWith(STUCK) ? FAIL_CLASSES.timeout : FAIL_CLASSES.content;
};

export function writeStatus(runDir, s) {
  const e = s.error == null ? {} : { error: String(s.error).slice(0, ERROR_MAX) };
  const c = s.state === STATES.failed && s.error != null ? { class: failClass(s.error) } : {};
  writeJson(join(runDir, 'status.json'), { ...s, ...e, ...c, at: Date.now() });
}

export function readStatus(runDir) {
  try { return readJson(join(runDir, 'status.json')); } catch { return null; }
}

// True when status.json exists but does not parse to an object: the run's state is unknown, not absent (a manual run has no status.json).
export function statusUnreadable(runDir) {
  const f = join(runDir, 'status.json');
  if (!existsSync(f)) return false;
  try { const v = readJson(f); return !v || typeof v !== 'object' || Array.isArray(v); } catch { return true; }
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
    out.push({ run, dir, project: u.project, state, manual: !!readStatus(dir)?.manual, files: sourceFiles(u) });
  }
  return out;
}

// Ready runs oldest first: [{run, project}], from status.json alone (the count the gate caps and the notice shows). Run ids sort by time.
export function readyRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return [];
  const out = [];
  for (const run of readdirSync(cacheDir).sort()) {
    const dir = join(cacheDir, run);
    if (runState(dir, now) === STATES.ready) out.push({ run, project: readStatus(dir).project });
  }
  return out;
}

// Tail of every ready-run notice line: any ready run pauses background curate (gate() refuses `unreviewed`).
export const READY_NOTICE_TAIL = ' - run /curate review - background curate paused';

// Notice run, first match wins: (1) the session project's newest non-manual run when ready or failed within FAILED_COOLDOWN_MS; (2) the newest ready run of any project (manual included: it pauses background curate too); (3) the newest failed run of any project inside FAILED_COOLDOWN_MS, where a project's failure counts only while it is that project's newest non-manual run (a newer reviewed or running run hides older ones). The returned status carries the effective state (a stale running run reads as failed) and its project.
export function noticeRun(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  let own = null, ready = null, failed = null;
  const seen = new Set();
  for (const run of readdirSync(cacheDir).sort().reverse()) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s) continue;
    const state = runState(dir, now), hit = { run, status: { ...s, state } };
    if (state === STATES.ready) ready ||= hit;
    if (s.manual || seen.has(s.project)) continue;
    seen.add(s.project);
    const shows = state === STATES.ready || (state === STATES.failed && within(s.at, FAILED_COOLDOWN_MS, now));
    if (!shows) continue;
    if (s.project === project) own = hit;
    else if (state === STATES.failed) failed ||= hit;
  }
  return own || ready || failed;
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

// Delete failed and reviewed runs whose status is older than PRUNE_AFTER_MS, and run dirs without status.json whose mtime is older. Running and ready runs and non-run entries (bg.lock, bg.log) stay.
export function pruneRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir), state = s && runState(dir, now);
    if (!s && RUN_RE.test(run)) {
      let at = now;
      try { at = statSync(dir).mtimeMs; } catch { /* gone */ }
      if (!within(at, PRUNE_AFTER_MS, now)) rmSync(dir, { recursive: true, force: true });
      continue;
    }
    if ((state === STATES.failed || state === STATES.reviewed) && !within(s.at, PRUNE_AFTER_MS, now)) rmSync(dir, { recursive: true, force: true });
  }
}

// Cost record: `costUsd` sums the known costs; `costUnknown` counts role calls whose cost no source reports (a timed-out call), so the total understates spend by those calls. A record without the field reads as 0 unknown.
export const costText = (usd, unknown = 0) => `$${(usd ?? 0).toFixed(2)}${unknown > 0 ? ` + ${unknown} call${unknown === 1 ? '' : 's'} of unknown cost` : ''}`;

// Run ledger: one line per run end `{run, project, state, step?, class?, costUsd, costUnknown, durationMs, manual?, at}`, in curateDir/runs.jsonl. costUsd is what that call spent (a resumed run's earlier cost sits on its earlier line), so a window sum is the known spend; costUnknown counts the calls whose spend is missing from it.
export function appendRunEnd(cacheDir, entry) {
  appendFileSync(join(cacheDir, RUNS_LOG_FILE), JSON.stringify({ ...entry, at: Date.now() }) + '\n');
}

// Ledger lines oldest first; a missing file is [], a bad line is skipped.
export function readRunEnds(cacheDir) {
  let raw = '';
  try { raw = readFileSync(join(cacheDir, RUNS_LOG_FILE), 'utf8'); } catch { return []; }
  const out = [];
  for (const l of raw.split('\n')) { try { if (l.trim()) out.push(JSON.parse(l)); } catch { /* skip */ } }
  return out;
}

export const BREAKER_FAILS = 2;
// True when the newest BREAKER_FAILS ledger lines are all failed with class infra: a retry cannot help, so background curate stops until a run ends otherwise (a manual `drive` that succeeds).
export function infraBreaker(cacheDir) {
  const last = readRunEnds(cacheDir).slice(-BREAKER_FAILS);
  return last.length === BREAKER_FAILS && last.every(e => e.state === STATES.failed && e.class === FAIL_CLASSES.infra);
}
