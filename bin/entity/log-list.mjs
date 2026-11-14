// Session log listing and state, one owner: uncurated log counts (`logs()`), freshness of a log or stub (`logState()`, used by `curate prep`) and the recent-activity read model (`recentData()`, `recentLines()`). Stub format: entity/stub.mjs; name head, closed and curated markers: entity/log.mjs.
import { statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { dirs, mds, load2, clip } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { ageText, day, clock } from '../infra/time.mjs';
import { logDate, logSlug, logOpenMs, logBacklogId, isCuratedText, curatedTokens, closedMs, startedMs } from './log.mjs';
import { isStub, stubNoise, stubTranscript } from './stub.mjs';
import { itemIntent } from './backlog.mjs';
import { cfg, cfgDefault, DAY_MS } from '../infra/config.mjs';

export const TRANSCRIPT_FRESH = cfgDefault('windows.transcript_fresh_ms'); // a transcript touched more recently than this is a live session (also the sweep idle gate)
export const CLOSED_TOLERANCE = 5000; // mtime slack after closed: before a log counts as edited since close (also the sweep reopen margin)

const isCurated = f => isCuratedText(load2(f)); // marker written by `curate commit` (curated: <run-id> [<hash>]); a log edited since is uncurated
export function logs(proj) {
  const dir = join(BANK, 'work', proj, 'log'), all = mds(dir).filter(f => !isCurated(join(dir, f)));
  return { real: all.filter(f => !isStub(f)).map(logDate).sort(), stubs: all.filter(f => isStub(f) && !stubNoise(load2(join(dir, f)))).length }; // noise stubs (nothing to curate) are not counted
}

// Freshness of a log/stub, used by `curate prep`: fresh = open session (mtime < windows.log_fresh_ms, not closed); liveTr = stub of a session whose transcript is still moving. null when unreadable.
export function logState(fullPath, f, p, now = Date.now()) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closedMs) && (isStub(f) || st.mtimeMs <= closedMs + CLOSED_TOLERANCE); // a closed stub stays closed whatever touched its mtime (git/copy); logs can be edited after close
  let liveTr = false;
  if (isStub(f) && !isClosed) {
    const { value: tr, path: x } = stubTranscript(p?.raw);
    let ts = null; if (tr && tr !== '?' && !tr.startsWith('opencode ') && existsSync(x)) try { ts = statSync(x); } catch {}
    liveTr = (ts ? now - ts.mtimeMs : fileAgeMs) < cfg('windows.transcript_fresh_ms');
  }
  return { st, fileAgeMs, closedMs, isClosed, fresh: !isClosed && fileAgeMs < cfg('windows.log_fresh_ms'), liveTr };
}

export const CURATE_AT = 5; // settled uncurated logs a project needs before a background curate starts
// Dates (name head, oldest first) of the uncurated non-stub logs of a project whose logState is readable and not fresh, minus the file names in `held` (logs an open run holds, `openRuns()[].files`). The curate gate counts them against CURATE_AT and picks the project whose first date is oldest.
export function settledLogDates(proj, now = Date.now(), held = new Set()) {
  const dir = join(BANK, 'work', proj, 'log');
  return mds(dir).filter(f => {
    if (isStub(f) || held.has(f)) return false;
    const t = load2(join(dir, f));
    if (isCuratedText(t)) return false;
    const S = logState(join(dir, f), f, parse(t), now);
    return !!S && !S.fresh;
  }).map(logDate).sort();
}

const INTENT_CLIP = 100;
// Per project, the logs and stubs in the last `days` days (window: close time of a closed log or stub, else its file mtime), newest open time first (the current project first). A log carries openMs (name head), closedMs (0 while open), mtimeMs and item (its first `(backlog <id>)` tag).
export function recentData(days) {
  const since = Date.now() - days * DAY_MS, byProj = {}, add = (p, e) => (byProj[p] ||= []).push(e);
  for (const p of dirs(join(BANK, 'work'))) {
    const logBase = join(BANK, 'work', p, 'log');
    const logFiles = [
      ...mds(logBase).map(f => ({ f, file: join(logBase, f), archived: false })),
      ...mds(join(logBase, 'archive')).map(f => ({ f, file: join(logBase, 'archive', f), archived: true })),
    ];
    for (const { f, file, archived } of logFiles) {
      const ft = load2(file), stub = isStub(f), closed = closedMs(ft);
      let t = stub ? closed || startedMs(ft) : closed, mtimeMs = 0; // a stub's time is its own closed:/started:, never mtime (git/copy touch it)
      try { mtimeMs = statSync(file).mtimeMs; } catch { continue; }
      if (!t) t = mtimeMs;
      const cur = isCuratedText(ft) ? curatedTokens(parse(ft).fm)[0] : '';
      if (t >= since) add(p, { t, f, stub, noise: stub && stubNoise(ft), run: cur || (archived ? 'archived' : ''), openMs: logOpenMs(f) || t, closedMs: closed, mtimeMs, item: stub ? '' : logBacklogId(ft) });
    }
  }
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.openMs - a.openMs || b.f.localeCompare(a.f)) }));
}
// One log: `<MM-DD HH:MM> -> <close time | curated, no close time | open <age since last edit>>  <slug>`, then its backlog item's Intent. Local times.
function logLines(proj, e, now) {
  const o = new Date(e.openMs), c = e.closedMs ? new Date(e.closedMs) : null;
  const end = c ? `${day(c) === day(o) ? '' : day(c) + ' '}${clock(c)} closed` : (e.run ? 'curated, no close time' : `open ${ageText(now - e.mtimeMs)}`);
  const intent = e.item && itemIntent(proj, e.item);
  return [`  ${day(o)} ${clock(o)} -> ${end}  ${logSlug(e.f)}`, ...(intent ? [`      intent: ${clip(intent, INTENT_CLIP)} (backlog ${e.item})`] : [])];
}
// The text lines of the recent logs (non-stubs of `recentData(days)`): `<proj>:` before each project's logs, then `logLines()` per log.
export function recentLines(days, now = Date.now()) {
  const lines = [];
  for (const { proj, entries } of recentData(days)) {
    const shown = entries.filter(e => !e.stub);
    if (shown.length) lines.push(`${proj}:`, ...shown.flatMap(e => logLines(proj, e, now)));
  }
  return { lines };
}
