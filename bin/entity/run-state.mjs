// Run-state entity: the one owner of a curate run's status.json, the state names and the windows (stale, cooldown, prune). Run id and run dir stay in run.mjs.
import { existsSync, readdirSync, rmSync, appendFileSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from '../infra/util.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { runFiles, sourceFiles, RUN_RE } from './run.mjs';
import { RUNS_LOG_FILE } from './cache.mjs';

export const STATES = Object.freeze({ running: 'running', ready: 'ready', failed: 'failed', reviewed: 'reviewed' });
export const ERROR_MAX = 300;
const within = (at, windowMs, now) => now - at < windowMs;

const FAIL_CLASSES = Object.freeze({ infra: 'infra', timeout: 'timeout', content: 'content' });
const STUCK = 'stuck: ';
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
  writeJson(runFiles(runDir).status, { ...s, ...e, ...c, at: Date.now() });
}

export function readStatus(runDir) {
  try { return readJson(runFiles(runDir).status); } catch { return null; }
}

export function statusUnreadable(runDir) {
  const f = runFiles(runDir).status;
  if (!existsSync(f)) return false;
  try { const v = readJson(f); return !v || typeof v !== 'object' || Array.isArray(v); } catch { return true; }
}

export function runState(runDir, now = Date.now()) {
  const s = readStatus(runDir);
  if (!s) return null;
  if (existsSync(runFiles(runDir).committed)) return STATES.reviewed;
  if (s.state === STATES.running) return now - s.at > cfg('timeouts.curate_lock_stale_ms') ? STATES.failed : STATES.running;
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
    try { u = readJson(runFiles(dir).units); } catch { continue; }
    out.push({ run, dir, project: u.project, state, manual: !!readStatus(dir)?.manual, files: sourceFiles(u) });
  }
  return out;
}

export function readyRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return [];
  const out = [];
  for (const run of readdirSync(cacheDir).sort()) {
    const dir = join(cacheDir, run);
    if (runState(dir, now) === STATES.ready) out.push({ run, project: readStatus(dir).project });
  }
  return out;
}

export const READY_NOTICE_TAIL = ' - run /curate review - background curate paused';

export function noticeRun(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  const cooldownMs = cfg('windows.curate_failed_cooldown_ms');
  let own = null, ready = null, failed = null;
  const seen = new Set();
  for (const run of readdirSync(cacheDir).sort().reverse()) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s) continue;
    const state = runState(dir, now), hit = { run, status: { ...s, state } };
    if (state === STATES.ready) ready ||= hit;
    if (s.manual || seen.has(s.project)) continue;
    seen.add(s.project);
    const shows = state === STATES.ready || (state === STATES.failed && within(s.at, cooldownMs, now));
    if (!shows) continue;
    if (s.project === project) own = hit;
    else if (state === STATES.failed) failed ||= hit;
  }
  return own || ready || failed;
}

export function recentFailure(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  const cooldownMs = cfg('windows.curate_failed_cooldown_ms');
  let best = null;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.manual || s.project !== project || runState(dir, now) !== STATES.failed || !within(s.at, cooldownMs, now)) continue;
    if (!best || s.at > best.at) best = { at: s.at, step: s.step };
  }
  return best && { step: best.step, until: best.at + cooldownMs };
}

export function pruneRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return;
  const pruneMs = cfg('windows.curate_prune_days') * DAY_MS;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir), state = s && runState(dir, now);
    if (!s && RUN_RE.test(run)) {
      let at = now;
      try { at = statSync(dir).mtimeMs; } catch { }
      if (!within(at, pruneMs, now)) rmSync(dir, { recursive: true, force: true });
      continue;
    }
    if ((state === STATES.failed || state === STATES.reviewed) && !within(s.at, pruneMs, now)) rmSync(dir, { recursive: true, force: true });
  }
}

export const costText = (usd, unknown = 0) => `$${(usd ?? 0).toFixed(2)}${unknown > 0 ? ` + ${unknown} call${unknown === 1 ? '' : 's'} of unknown cost` : ''}`;

export function appendRunEnd(cacheDir, entry) {
  appendFileSync(join(cacheDir, RUNS_LOG_FILE), JSON.stringify({ ...entry, at: Date.now() }) + '\n');
}

export function readRunEnds(cacheDir) {
  let raw = '';
  try { raw = readFileSync(join(cacheDir, RUNS_LOG_FILE), 'utf8'); } catch { return []; }
  const out = [];
  for (const l of raw.split('\n')) { try { if (l.trim()) out.push(JSON.parse(l)); } catch { } }
  return out;
}

export function infraBreaker(cacheDir) {
  const fails = cfg('curate.breaker_fails_count');
  const last = readRunEnds(cacheDir).slice(-fails);
  return last.length === fails && last.every(e => e.state === STATES.failed && e.class === FAIL_CLASSES.infra);
}
