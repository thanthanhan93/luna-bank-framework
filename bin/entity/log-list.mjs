// Session log listing and state, one owner: uncurated log counts (`logs()`), freshness of a log or stub (`logState()`, used by `curate prep`) and the recent-activity read model (`recentData()`, `recentLines()`). Stub format: entity/stub.mjs; name head, closed and curated markers: entity/log.mjs.
import { statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { project } from '../infra/git.mjs';
import { dirs, mds, load2, clip } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { ageText, day, clock } from '../infra/time.mjs';
import { sessionOf, logDate, logSlug, logOpenMs, logBacklogId, closedMs, startedMs } from './log.mjs';
import { isStub, stubNoise, stubTranscript } from './stub.mjs';
import { itemIntent } from './backlog.mjs';
import { cfg, cfgDefault, DAY_MS } from '../infra/config.mjs';

export const TRANSCRIPT_FRESH = cfgDefault('windows.transcript_fresh_ms');
export const CLOSED_TOLERANCE = 5000;

export function logs(proj) {
  const dir = join(BANK, 'work', proj, 'log'), all = mds(dir);
  return { real: all.filter(f => !isStub(f)).map(logDate).sort(), stubs: all.filter(f => isStub(f) && !stubNoise(load2(join(dir, f)))).length };
}

export function logState(fullPath, f, p, now = Date.now()) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closedMs) && (isStub(f) || st.mtimeMs <= closedMs + CLOSED_TOLERANCE);
  let liveTr = false;
  if (isStub(f) && !isClosed) {
    const { value: tr, path: x } = stubTranscript(p?.raw);
    let ts = null; if (tr && tr !== '?' && !tr.startsWith('opencode ') && existsSync(x)) try { ts = statSync(x); } catch {}
    liveTr = (ts ? now - ts.mtimeMs : fileAgeMs) < cfg('windows.transcript_fresh_ms');
  }
  return { st, fileAgeMs, closedMs, isClosed, fresh: !isClosed && fileAgeMs < cfg('windows.log_fresh_ms'), liveTr };
}

export const CURATE_AT = 8;

export function liveHold(entries, proj, live) {
  const liveSessions = new Set(entries.filter(e => isStub(e.f) && e.session && e.S?.liveTr).map(e => e.session));
  const liveProject = live.projects.has(proj) || liveSessions.size > 0;
  return new Set(entries.filter(e => !isStub(e.f) && e.S && (
    liveSessions.has(e.session) || (!e.S.isClosed && (e.session ? live.ids.has(e.session) : liveProject))
  )).map(e => e.f));
}

export function settledLogDates(proj, now = Date.now(), held = new Set(), live = null) {
  const dir = join(BANK, 'work', proj, 'log');
  const entries = mds(dir).map(f => {
    const t = load2(join(dir, f));
    return { f, session: sessionOf(t), S: logState(join(dir, f), f, parse(t), now) };
  });
  const heldLive = live ? liveHold(entries, proj, live) : new Set();
  return entries.filter(e => !isStub(e.f) && !held.has(e.f) && !heldLive.has(e.f) && e.S && !e.S.fresh).map(e => logDate(e.f)).sort();
}

const INTENT_CLIP = 100;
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
      let t = stub ? closed || startedMs(ft) : closed, mtimeMs = 0;
      try { mtimeMs = statSync(file).mtimeMs; } catch { continue; }
      if (!t) t = mtimeMs;
      if (t >= since) add(p, { t, f, stub, noise: stub && stubNoise(ft), run: archived ? 'archived' : '', openMs: logOpenMs(f) || t, closedMs: closed, mtimeMs, item: stub ? '' : logBacklogId(ft) });
    }
  }
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.openMs - a.openMs || b.f.localeCompare(a.f)) }));
}
function logLines(proj, e, now) {
  const o = new Date(e.openMs), c = e.closedMs ? new Date(e.closedMs) : null;
  const end = c ? `${day(c) === day(o) ? '' : day(c) + ' '}${clock(c)} closed` : (e.run ? 'curated, no close time' : `open ${ageText(now - e.mtimeMs)}`);
  const intent = e.item && itemIntent(proj, e.item);
  return [`  ${day(o)} ${clock(o)} -> ${end}  ${logSlug(e.f)}`, ...(intent ? [`      intent: ${clip(intent, INTENT_CLIP)} (backlog ${e.item})`] : [])];
}
export function recentLines(days, now = Date.now()) {
  const lines = [];
  for (const { proj, entries } of recentData(days)) {
    const shown = entries.filter(e => !e.stub);
    if (shown.length) lines.push(`${proj}:`, ...shown.flatMap(e => logLines(proj, e, now)));
  }
  return { lines };
}
