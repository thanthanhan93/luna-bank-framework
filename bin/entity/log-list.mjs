// Session log listing and state, one owner: uncurated log counts (`logs()`), session-end gate (`sessionEnded()`, `readSessionPids()`, `logState()`, `settledLogDates()`, used by `curate prep`, `curate-bg` and `log-sweep`) and the recent-activity read model (`recentData()`, `recentLines()`). Stub format: entity/stub.mjs; name head, closed and curated markers: entity/log.mjs.
import { statSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { dirs, mds, load2, clip } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { ageText, day, clock } from '../infra/time.mjs';
import { sessionOf, logDate, logSlug, logOpenMs, logBacklogId, closedMs, startedMs } from './log.mjs';
import { isStub, stubNoise } from './stub.mjs';
import { itemIntent } from './backlog.mjs';
import { opencodeSessionsDir, agySessionsDir } from './cache.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';

/** @param {string} proj */
export function logs(proj) {
  const dir = join(BANK, 'work', proj, 'log'), all = mds(dir);
  return { real: all.filter(f => !isStub(f)).map(logDate).sort(), stubs: all.filter(f => isStub(f) && !stubNoise(load2(join(dir, f)))).length };
}

/** @param {number} pid */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    const err = /** @type {{ code?: string }} */ (e);
    return err?.code !== 'ESRCH';
  }
}

/** @param {string} dir @param {(pid: number) => boolean} alive @param {Map<string, string>} bySession @param {boolean} [prune] */
function readPidDir(dir, alive, bySession, prune = false) {
  let files;
  try { files = readdirSync(dir); } catch { return; }
  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    const p = join(dir, f);
    let o;
    try { o = JSON.parse(readFileSync(p, 'utf8')); } catch { continue; }
    if (!Number.isInteger(o?.pid) || o.pid <= 0 || typeof o?.sessionId !== 'string' || !o.sessionId) continue;
    if (alive(o.pid)) {
      bySession.set(o.sessionId, 'live');
    } else {
      if (bySession.get(o.sessionId) !== 'live') bySession.set(o.sessionId, 'dead');
      if (prune) try { unlinkSync(p); } catch {}
    }
  }
}

/** @param {{ bank?: string, claudeDir?: string, alive?: (pid: number) => boolean }} [opts] */
export function readSessionPids({ bank = BANK, claudeDir, alive = pidAlive } = {}) {
  const bySession = new Map();
  const cDir = claudeDir ?? join(cfg('paths.claude_config_dir') || join(homedir(), '.claude'), 'sessions');
  readPidDir(cDir, alive, bySession, false);
  if (bank) {
    readPidDir(opencodeSessionsDir(bank), alive, bySession, true);
    readPidDir(agySessionsDir(bank), alive, bySession, true);
  }
  return { bySession };
}

/** @param {{ session?: string, isClosed?: boolean, ageMs?: number, pids?: { bySession: Map<string, string> } | null }} [opts] */
export function sessionEnded({ session = '', isClosed = false, ageMs = 0, pids = null } = {}) {
  if (isClosed) return true;
  if (session) {
    const state = pids?.bySession?.get(session);
    if (state === 'live') return false;
    if (state === 'dead') return true;
  }
  return ageMs >= cfg('windows.session_idle_ms');
}

/** @param {string} fullPath @param {string} f @param {{ fm?: Record<string, string> | null, raw?: string } | null} p @param {number} [now] @param {{ pids?: { bySession: Map<string, string> } | null }} [opts] */
export function logState(fullPath, f, p, now = Date.now(), { pids = null } = {}) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closed = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closed) && (isStub(f) || st.mtimeMs <= closed + cfg('windows.log_closed_tolerance_ms'));
  const session = (typeof p?.fm?.session === 'string' && p.fm.session) || sessionOf(p?.raw || '');
  const ended = sessionEnded({ session, isClosed, ageMs: fileAgeMs, pids });
  return { st, fileAgeMs, closedMs: closed, isClosed, ended };
}

/** @param {string} proj @param {number} [now] @param {Set<string>} [held] @param {{ bySession: Map<string, string> }} [pids] */
export function settledLogDates(proj, now = Date.now(), held = new Set(), pids = readSessionPids()) {
  const dir = join(BANK, 'work', proj, 'log');
  const entries = mds(dir).map(f => {
    const t = load2(join(dir, f));
    return { f, S: logState(join(dir, f), f, parse(t), now, { pids }) };
  });
  return entries.filter(e => !isStub(e.f) && !held.has(e.f) && e.S?.ended).map(e => logDate(e.f)).sort();
}

const INTENT_CLIP = 100;
/** @typedef {{ t: number, f: string, stub: boolean, noise: boolean, run: string, openMs: number, closedMs: number, mtimeMs: number, item: string }} RecentEntry */
/** @param {number} days */
export function recentData(days) {
  const since = Date.now() - days * DAY_MS;
  /** @type {Record<string, RecentEntry[]>} */
  const byProj = {};
  /** @param {string} p @param {RecentEntry} e */
  const add = (p, e) => (byProj[p] ||= []).push(e);
  for (const p of dirs(join(BANK, 'work'))) {
    const logBase = join(BANK, 'work', p, 'log');
    const logFiles = [
      ...mds(logBase).map(f => ({ f, file: join(logBase, f), archived: false })),
      ...mds(join(logBase, 'archive')).map(f => ({ f, file: join(logBase, 'archive', f), archived: true })),
    ];
    for (const { f, file, archived } of logFiles) {
      const ft = load2(file), stub = isStub(f), closed = closedMs(ft);
      let t = stub ? closed || startedMs(ft) : closed, mtimeMs = 0;
      try { mtimeMs = statSync(file).mtimeMs; } catch { continue; }
      if (!t) t = mtimeMs;
      if (t >= since) add(p, { t, f, stub, noise: stub && stubNoise(ft), run: archived ? 'archived' : '', openMs: logOpenMs(f) || t, closedMs: closed, mtimeMs, item: stub ? '' : logBacklogId(ft) });
    }
  }
  const me = project(), names = Object.keys(byProj).sort((a, b) => (/** @type {number} */ (/** @type {unknown} */ (b === me)) - /** @type {number} */ (/** @type {unknown} */ (a === me))) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.openMs - a.openMs || b.f.localeCompare(a.f)) }));
}
/** @param {string} proj @param {RecentEntry} e @param {number} now */
function logLines(proj, e, now) {
  const o = new Date(e.openMs), c = e.closedMs ? new Date(e.closedMs) : null;
  const end = c ? `${day(c) === day(o) ? '' : day(c) + ' '}${clock(c)} closed` : (e.run ? 'curated, no close time' : `open ${ageText(now - e.mtimeMs)}`);
  const intent = e.item && itemIntent(proj, e.item);
  return [`  ${day(o)} ${clock(o)} -> ${end}  ${logSlug(e.f)}`, ...(intent ? [`      intent: ${clip(intent, INTENT_CLIP)} (backlog ${e.item})`] : [])];
}
/** @param {number} days @param {number} [now] */
export function recentLines(days, now = Date.now()) {
  /** @type {string[]} */
  const lines = [];
  for (const { proj, entries } of recentData(days)) {
    const shown = entries.filter(e => !e.stub);
    if (shown.length) lines.push(`${proj}:`, ...shown.flatMap(e => logLines(proj, e, now)));
  }
  return { lines };
}
