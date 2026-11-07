// Guard view entity: the one owner of the derived views of a guard (signal counts, versions); used by guard list and show.
import { CLIS } from './guard.mjs';

export const SILENT = ['snapshot', 'fix', 'rewrite']; // the agent never sees these fires

const list = v => v == null || v === '' ? [] : [].concat(v).map(String);
export const eventsOf = fm => list(fm?.event);
export const clisOf = fm => fm?.cli == null || fm.cli === '' ? CLIS : list(fm.cli);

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
