// Session log listing and state, one owner: uncurated log counts (`logs()`), freshness of a log or stub (`logState()`, used by `curate prep`) and the recent-activity read model (`recentData()`, `recentLine()`). Stub format: entity/stub.mjs; name head, closed and curated markers: entity/log.mjs.
import { statSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';
import { BANK } from '../infra/roots.mjs';
import { git, project } from '../infra/git.mjs';
import { dirs, mds, load2 } from '../infra/fs.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { logDate, logSlug, isCuratedText, curatedTokens, closedMs, startedMs, OUTCOME_RE } from './log.mjs';
import { isStub, stubNoise } from './stub.mjs';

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

const DAY = 864e5, RECENT_MAX = 400;
// Per project, the logs and stubs touched in the last `days` days, newest first (the current project first). deep: also read curate commit outcomes from git.
export function recentData(days, deep = true) {
  const since = Date.now() - days * DAY, byProj = {}, add = (p, e) => (byProj[p] ||= []).push(e);
  for (const p of dirs(join(BANK, 'work'))) for (const f of mds(join(BANK, 'work', p, 'log'))) {
    const file = join(BANK, 'work', p, 'log', f);
    const ft = load2(file);
    let t = isStub(f) ? closedMs(ft) || startedMs(ft) : closedMs(ft), approx = false; // a stub's time is its own closed:/started:, never mtime (git/copy touch it)
    if (!t) { try { t = statSync(file).mtimeMs; } catch { continue; } approx = true; }
    const cur = isCuratedText(ft) ? curatedTokens(parse(ft).fm)[0] : '';
    if (t >= since) add(p, { t, approx, f, stub: isStub(f), noise: isStub(f) && stubNoise(ft), state: cur ? 'curated' : 'uncurated', open: file, run: cur });
  }
  let outcomes = {};
  const anyCur = Object.values(byProj).some(es => es.some(e => e.run));
  if (deep && anyCur) for (const b of git('-C', BANK, 'log', `--since=${new Date(since).toISOString()}`, '--grep=^curate:', '--format=%x01%B').split('\x01').reverse())
    for (const l of b.split('\n')) { const m = l.match(OUTCOME_RE); if (m) outcomes[basename(m[1])] = m[2].trim(); }
  for (const es of Object.values(byProj)) for (const e of es) if (e.run) e.outcome = outcomes[e.f] || `run ${e.run}`;
  const me = project(), names = Object.keys(byProj).sort((a, b) => (b === me) - (a === me) || a.localeCompare(b));
  return names.map(p => ({ proj: p, entries: byProj[p].sort((a, b) => b.t - a.t) }));
}
// One-line recent summary for SessionStart (`context works`), at most RECENT_MAX chars; '' when no logs in the window.
export function recentLine(days = 2) {
  const head = `Recent session logs (last ${days}d, newest first; \`bank recent\` shows paths and curate state): `; let stubs = 0, s = '', dropped = 0, full = true;
  for (const { proj, entries } of recentData(days, false)) {
    stubs += entries.filter(e => e.stub && !e.noise).length;
    const sl = entries.filter(e => !e.stub).map(e => logSlug(e.f)), shown = sl.slice(0, 5);
    shown.forEach((x, i) => {
      const piece = `${i ? ', ' : (s ? '; ' : '') + proj + ': '}${x}`;
      if (!full || head.length + s.length + piece.length > RECENT_MAX - 60) { full = false; dropped++; } else s += piece;
    });
    if (sl.length > 5) { if (full) s += `, +${sl.length - 5} more`; else dropped += sl.length - 5; }
  }
  if (!s) return '';
  return `${head}${s}${dropped ? `; +${dropped} more logs` : ''}${stubs ? `; +${stubs} stubs (auto-written placeholders)` : ''}`;
}
