// Session log listing and state, one owner: uncurated log counts (`logs()`), freshness of a log or stub (`logState()`, used by `curate prep`) and the recent-activity read model (`recentData()`, `recentLines()`, `recentLine()`). Stub format: entity/stub.mjs; name head, closed and curated markers: entity/log.mjs.
import { statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { dirs, mds, load2, clip } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { logDate, logSlug, logOpenMs, logBacklogId, isCuratedText, curatedTokens, closedMs, startedMs } from './log.mjs';
import { isStub, stubNoise } from './stub.mjs';
import { itemIntent } from './backlog.mjs';

const LOG_FRESH = 45 * 60 * 1000;
export const TRANSCRIPT_FRESH = 60 * 60 * 1000; // a transcript touched more recently than this is a live session (also the sweep idle gate)
export const CLOSED_TOLERANCE = 5000; // mtime slack after closed: before a log counts as edited since close (also the sweep reopen margin)

const isCurated = f => isCuratedText(load2(f)); // marker written by `curate commit` (curated: <run-id> [<hash>]); a log edited since is uncurated
export function logs(proj) {
  const dir = join(BANK, 'work', proj, 'log'), all = mds(dir).filter(f => !isCurated(join(dir, f)));
  return { real: all.filter(f => !isStub(f)).map(logDate).sort(), stubs: all.filter(f => isStub(f) && !stubNoise(load2(join(dir, f)))).length }; // noise stubs (nothing to curate) are not counted
}

// Freshness of a log/stub, used by `curate prep`: fresh = open session (mtime < LOG_FRESH, not closed); liveTr = stub of a session whose transcript is still moving. null when unreadable.
export function logState(fullPath, f, p, now = Date.now()) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closedMs) && (isStub(f) || st.mtimeMs <= closedMs + CLOSED_TOLERANCE); // a closed stub stays closed whatever touched its mtime (git/copy); logs can be edited after close
  let liveTr = false;
  if (isStub(f) && !isClosed) {
    const tr = p?.raw?.match(/^transcript:[ \t]*(.*)$/m)?.[1]?.trim() || '', x = tr.startsWith('~') ? join(homedir(), tr.slice(1)) : tr;
    let ts = null; if (tr && tr !== '?' && !tr.startsWith('opencode ') && existsSync(x)) try { ts = statSync(x); } catch {}
    liveTr = (ts ? now - ts.mtimeMs : fileAgeMs) < TRANSCRIPT_FRESH;
  }
  return { st, fileAgeMs, closedMs, isClosed, fresh: !isClosed && fileAgeMs < LOG_FRESH, liveTr };
}

const DAY = 864e5, RECENT_LIMIT = 10, INTENT_CLIP = 100;
// Per project, the logs and stubs in the last `days` days (window: close time of a closed log or stub, else its file mtime), newest open time first (the current project first). A log carries openMs (name head), closedMs (0 while open), mtimeMs and item (its first `(backlog <id>)` tag).
export function recentData(days) {
  const since = Date.now() - days * DAY, byProj = {}, add = (p, e) => (byProj[p] ||= []).push(e);
  for (const p of dirs(join(BANK, 'work'))) for (const f of mds(join(BANK, 'work', p, 'log'))) {
    const file = join(BANK, 'work', p, 'log', f);
    const ft = load2(file), stub = isStub(f), closed = closedMs(ft);
    let t = stub ? closed || startedMs(ft) : closed, mtimeMs = 0; // a stub's time is its own closed:/started:, never mtime (git/copy touch it)
    try { mtimeMs = statSync(file).mtimeMs; } catch { continue; }
    if (!t) t = mtimeMs;
    const cur = isCuratedText(ft) ? curatedTokens(parse(ft).fm)[0] : '';
    if (t >= since) add(p, { t, f, stub, noise: stub && stubNoise(ft), run: cur, openMs: logOpenMs(f) || t, closedMs: closed, mtimeMs, item: stub ? '' : logBacklogId(ft) });
  }
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.openMs - a.openMs || b.f.localeCompare(a.f)) }));
}
const z = n => String(n).padStart(2, '0');
const day = d => `${z(d.getMonth() + 1)}-${z(d.getDate())}`, clock = d => `${z(d.getHours())}:${z(d.getMinutes())}`;
const age = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${z(m % 60)}` : `${Math.floor(m / 1440)}d`; };
// One log: `<MM-DD HH:MM> -> <close time | curated, no close time | open <age since last edit>>  <slug>`, then its backlog item's Intent. Local times.
function logLines(proj, e, now) {
  const o = new Date(e.openMs), c = e.closedMs ? new Date(e.closedMs) : null;
  const end = c ? `${day(c) === day(o) ? '' : day(c) + ' '}${clock(c)} closed` : (e.run ? 'curated, no close time' : `open ${age(now - e.mtimeMs)}`);
  const intent = e.item && itemIntent(proj, e.item);
  return [`  ${day(o)} ${clock(o)} -> ${end}  ${logSlug(e.f)}`, ...(intent ? [`      intent: ${clip(intent, INTENT_CLIP)} (backlog ${e.item})`] : [])];
}
// The text lines of the recent logs (non-stubs of `recentData(days)`): `<proj>:` before each project's logs, then `logLines()` per log; at most `limit` logs across projects, `more` = logs not shown.
export function recentLines(days, limit = Infinity, now = Date.now()) {
  const lines = []; let left = limit, more = 0;
  for (const { proj, entries } of recentData(days)) {
    const logs = entries.filter(e => !e.stub), shown = logs.slice(0, left);
    left -= shown.length; more += logs.length - shown.length;
    if (shown.length) lines.push(`${proj}:`, ...shown.flatMap(e => logLines(proj, e, now)));
  }
  return { lines, more };
}
// Recent-logs block for SessionStart (`context works`): the `bank recent` lines of the newest RECENT_LIMIT logs; '' when no logs in the window.
export function recentLine(days = 2) {
  const { lines, more } = recentLines(days, RECENT_LIMIT);
  if (!lines.length) return '';
  return [`Recent session logs (last ${days}d, newest open time first, max ${RECENT_LIMIT}; run \`bank recent\` for the full list, open/closed state and each task's Intent):`, ...lines, ...(more ? [`…${more} more (bank recent)`] : [])].join('\n');
}
