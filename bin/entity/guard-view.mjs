// Guard view entity: the one owner of the derived views of a guard (signal counts, parent coverage, per-CLI coverage, references); used by guard list, show and remove.
import { join, isAbsolute } from 'node:path';
import { CLIS } from './guard.mjs';
import { effectPath, list } from './guard-lint.mjs';
import { underDir, isDir, load2 } from '../infra/fs.mjs';
import { HOME } from '../infra/roots.mjs';
import { existsSync } from 'node:fs';

export const SILENT = ['snapshot', 'fix', 'rewrite']; // the agent never sees these fires
export { CLIS };

export const eventsOf = fm => list(fm?.event);
export const clisOf = fm => fm?.cli == null || fm.cli === '' ? CLIS : list(fm.cli);
export const refKey = g => `${g.scope}/${g.id}`;

export function findGuard(guards, id, scope = '') {
  const hits = guards.filter(g => g.id === id && (!scope || g.scope === scope));
  if (hits.length === 1) return { guard: hits[0] };
  if (hits.length === 0) return { error: 'unknown' };
  return { error: 'ambiguous', scopes: hits.map(g => g.scope) };
}

const mine = (recs, id) => recs.filter(r => r && typeof r === 'object' && typeof r.guard === 'string' && r.guard === id);

export function tally(recs, id, version) {
  const t = { runs: 0, fires: 0, errors: 0, caps: 0, pending: 0, delivered: 0, changed: 0, unchanged: 0, failed: 0, last: '' };
  const kinds = { run: 'runs', error: 'errors', cap: 'caps', pending: 'pending', delivered: 'delivered' };
  for (const r of mine(Array.isArray(recs) ? recs : [], id)) {
    if (version !== undefined && (r.version || '?') !== version) continue;
    if (r.kind === 'fire') {
      t.fires++;
      if (r.result === 'changed' || r.result === 'unchanged' || r.result === 'failed') t[r.result]++;
      if (typeof r.ts === 'string' && r.ts > t.last) t.last = r.ts;
    } else if (kinds[r.kind]) t[kinds[r.kind]]++;
  }
  return t;
}

export function byVersion(recs, id) {
  const first = new Map();
  for (const r of mine(Array.isArray(recs) ? recs : [], id)) {
    const v = r.version || '?', ts = typeof r.ts === 'string' ? r.ts : '';
    if (!first.has(v) || ts < first.get(v)) first.set(v, ts);
  }
  return [...first.entries()]
    .sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([version]) => ({ version, ...tally(recs, id, version) }));
}

export function parentOf(fm) {
  const raw = fm?.parent;
  if (typeof raw !== 'string') return { kind: 'unknown', raw };
  const s = raw.trim();
  if (/^bug$/i.test(s)) return { kind: 'bug' };
  if (/^user order$/i.test(s)) return { kind: 'user-order' };
  const m = s.match(/^(\S+)\s+(["'])(.+)\2$/);
  return m ? { kind: 'anchor', path: m[1], anchor: m[3] } : { kind: 'unknown', raw };
}

export function coverage(fm, { bank, home = HOME }) {
  const p = parentOf(fm);
  const res = (state, line, local = false) => ({ state, local, line: local ? `${line} (this machine only)` : line });
  if (p.kind === 'bug') return res('nothing-left', 'nothing left: parent is a bug');
  if (p.kind === 'user-order') return res('nothing-left', 'nothing left: parent is a user order');
  if (p.kind === 'unknown') return res('unknown', 'unknown: parent not readable');
  const abs = p.path.startsWith('~/') ? join(home, p.path.slice(2)) : isAbsolute(p.path) ? p.path : join(bank, p.path);
  const local = !underDir(abs, bank);
  if (!existsSync(abs) || isDir(abs)) return res('nothing-left', `nothing left: ${p.path} is gone`, local);
  if (!load2(abs).split(/\r?\n/).some(l => l.includes(p.anchor))) return res('nothing-left', `nothing left: anchor not found in ${p.path}`, local);
  return res('covered', `covered: ${p.path} still holds the anchor`, local);
}

export function cliCoverage(guard, cli, cov) {
  const fm = guard.fm, events = eventsOf(fm);
  const effects = list(fm?.effect);
  const rank = { none: 0, late: 1, ok: 2 }; // a non-late path beats a late one for the same event
  const paths = events.map(e => effects.map(x => effectPath(e, x, cli)).reduce((best, p) => (rank[p] > rank[best] ? p : best), 'none'));
  if (clisOf(fm).includes(cli) && paths.some(p => p !== 'none')) {
    const late = events.filter((e, i) => paths[i] === 'late');
    return { runs: true, line: late.length ? `${cli}: runs, arrives after the action on ${late.join(', ')}` : `${cli}: runs` };
  }
  const why = clisOf(fm).includes(cli) ? `no path for ${effects.join(', ')} on ${events.join(', ')}` : 'excluded by cli field';
  return { runs: false, line: `${cli}: does not run (${why}); ${cov.state === 'covered' ? 'parent text covers' : `uncovered on ${cli}`}` };
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function guardRefs(guards, g) {
  const re = new RegExp(`(^|[^\\w-])${esc(g.id)}($|[^\\w-])`);
  return guards.filter(o => refKey(o) !== refKey(g) && (re.test(o.body ?? '') || (o.fm && re.test(JSON.stringify(Object.values(o.fm)))))).map(refKey);
}

export function sameEvent(guards, g) {
  const mineEv = eventsOf(g.fm);
  return guards.filter(o => refKey(o) !== refKey(g)).flatMap(o => {
    const events = eventsOf(o.fm).filter(e => mineEv.includes(e));
    return events.length ? [{ ref: refKey(o), events, effect: o.fm.effect }] : [];
  });
}
