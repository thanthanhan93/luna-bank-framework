// Run-state entity: the one owner of a curate run's status.json, the state names and the windows (stale, cooldown, prune). Run id and run dir stay in run.mjs.
import { existsSync, readdirSync, rmSync, appendFileSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, tryJson, writeJson, parseJsonLines } from '../infra/util.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { runFiles, sourceFiles, RUN_RE, runDate } from './run.mjs';
import { dayOf } from './period.mjs';
import { RUNS_LOG_FILE } from './cache.mjs';

export const STATES = Object.freeze({ running: 'running', ready: 'ready', failed: 'failed', reviewed: 'reviewed', closed: 'closed' });
export const ERROR_MAX = 300;
/** @param {number} at @param {number} windowMs @param {number} now */
const within = (at, windowMs, now) => now - at < windowMs;

const FAIL_CLASSES = Object.freeze({ infra: 'infra', timeout: 'timeout', content: 'content' });
const STUCK = 'stuck: ';
/** @param {number} n @param {string} call */
export const stuckError = (n, call) => `${STUCK}${n} failed calls in a row: ${call}`;
const INFRA = /^preflight:|unrecognized_model|selected model|authenticate|invalid api key|error_max_budget|empty or malformed|ECONNREFUSED|fetch failed/i;
/** @param {unknown} error */
export const failClass = error => {
  const s = String(error ?? '');
  if (INFRA.test(s)) return FAIL_CLASSES.infra;
  return s === 'timeout' || s.startsWith(STUCK) ? FAIL_CLASSES.timeout : FAIL_CLASSES.content;
};

/** @param {string} runDir @param {{ state: string, error?: unknown, [key: string]: unknown }} s */
export function writeStatus(runDir, s) {
  const e = s.error == null ? {} : { error: String(s.error).slice(0, ERROR_MAX) };
  const c = s.state === STATES.failed ? { class: failClass(s.error) } : {};
  writeJson(runFiles(runDir).status, { ...s, ...e, ...c, at: Date.now() });
}

/** @param {string} runDir */
export function readStatus(runDir) {
  return tryJson(runFiles(runDir).status);
}

/** @param {string} runDir */
export function statusUnreadable(runDir) {
  const f = runFiles(runDir).status;
  if (!existsSync(f)) return false;
  try { const v = readJson(f); return !v || typeof v !== 'object' || Array.isArray(v); } catch { return true; }
}

/** @param {string} runDir */
export function runState(runDir, now = Date.now()) {
  const s = readStatus(runDir);
  if (!s) return null;
  if (s.state === STATES.closed) return STATES.closed;
  if (existsSync(runFiles(runDir).committed)) return s.state === STATES.closed ? STATES.closed : STATES.reviewed;
  if (s.state === STATES.running) return now - s.at > cfg('curate.lock_stale_ms') ? STATES.failed : STATES.running;
  if (s.state === STATES.ready) return STATES.ready;
  return s.state === STATES.failed ? STATES.failed : null;
}

/** @param {string} cacheDir */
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

/** @param {string} cacheDir */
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

/** @param {string} cacheDir @param {string} project */
export function noticeRun(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  const cooldownMs = cfg('curate.failed_cooldown_ms');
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

/** @param {string} cacheDir @param {string} project */
export function recentFailure(cacheDir, project, now = Date.now()) {
  if (!existsSync(cacheDir)) return null;
  const cooldownMs = cfg('curate.failed_cooldown_ms');
  let best = null;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if (!s || s.manual || s.project !== project || runState(dir, now) !== STATES.failed || !within(s.at, cooldownMs, now)) continue;
    if (!best || s.at > best.at) best = { at: s.at, step: s.step };
  }
  return best && { step: best.step, until: best.at + cooldownMs };
}

/** @param {string} cacheDir */
export function pruneRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return;
  const pruneMs = cfg('curate.prune_days') * DAY_MS;
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run), s = readStatus(dir), state = s && runState(dir, now);
    if (!s && RUN_RE.test(run)) {
      let at = now;
      try { at = statSync(dir).mtimeMs; } catch { }
      if (!within(at, pruneMs, now)) rmSync(dir, { recursive: true, force: true });
      continue;
    }
    if ((state === STATES.failed || state === STATES.reviewed || state === STATES.closed) && !within(s.at, pruneMs, now)) rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {number | null | undefined} usd */
export const costText = (usd, unknown = 0) => `$${(usd ?? 0).toFixed(2)}${unknown > 0 ? ` + ${unknown} call${unknown === 1 ? '' : 's'} of unknown cost` : ''}`;

/** @param {string} cacheDir @param {Record<string, unknown>} entry */
export function appendRunEnd(cacheDir, entry) {
  appendFileSync(join(cacheDir, RUNS_LOG_FILE), JSON.stringify({ ...entry, at: Date.now() }) + '\n');
}

/** @param {string} cacheDir */
export function readRunEnds(cacheDir) {
  const f = join(cacheDir, RUNS_LOG_FILE);
  let raw = '';
  try { raw = readFileSync(f, 'utf8'); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`); return []; }
  return parseJsonLines(raw, f);
}

/** The ledger lines of each run, by run id. @param {string} cacheDir @returns {Map<string, Array<Record<string, any>>>} */
export function readRunEndsByRun(cacheDir) {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const byRun = new Map();
  for (const e of readRunEnds(cacheDir)) if (typeof e?.run === 'string') byRun.set(e.run, [...(byRun.get(e.run) ?? []), e]);
  return byRun;
}

/** The UTC day of a curate run's newest ledger end; null when the ledger holds none. @param {Array<Record<string, any>>} ends */
export function runEndDay(ends) {
  const stamps = ends.map(e => e?.at).filter(Number.isFinite);
  return stamps.length ? dayOf(Math.max(...stamps)) : null;
}

/** The UTC day a curate run is filed under: the day of its newest ledger end, else the day its id says it started; null when the id carries no date. @param {string} run @param {Array<Record<string, any>>} ends */
export function runDay(run, ends) {
  const start = runDate(run);
  return runEndDay(ends) ?? (start ? dayOf(start.getTime()) : null);
}

/** @param {string} cacheDir @param {number} [now] */
export function lastCurateAt(cacheDir, now = Date.now()) {
  let best = /** @type {number | null} */ (null);
  /** @param {unknown} v */
  const consider = v => { if (typeof v === 'number' && Number.isFinite(v) && (best === null || v > best)) best = v; };
  for (const e of readRunEnds(cacheDir)) {
    if (e?.state === STATES.ready || e?.state === STATES.reviewed || e?.state === STATES.closed) consider(e?.at);
  }
  if (existsSync(cacheDir)) {
    for (const run of readdirSync(cacheDir)) {
      if (!RUN_RE.test(run)) continue;
      const dir = join(cacheDir, run);
      const state = runState(dir, now);
      if (state === STATES.ready || state === STATES.reviewed || state === STATES.closed) consider(readStatus(dir)?.at);
    }
  }
  return best;
}

/** @param {string} cacheDir */
export function infraBreaker(cacheDir) {
  const fails = cfg('curate.breaker_fails_count');
  const last = readRunEnds(cacheDir).slice(-fails);
  return last.length === fails && last.every(e => e.state === STATES.failed && e.class === FAIL_CLASSES.infra);
}
