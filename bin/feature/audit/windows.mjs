// Windows (proposal "Windows"): a window decides the result key. `cut(window, rowsByKind, now)` returns [{period, rowsByKind}] oldest first; compute runs once per entry.
import { DAY_MS } from '../../infra/config.mjs';

export function weekMonth(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4), dow = new Date(jan4).getUTCDay() || 7;
  return new Date(jan4 - (dow - 1) * DAY_MS + ((w - 1) * 7 + 3) * DAY_MS).toISOString().slice(0, 7);
}

const mapKinds = (rowsByKind, f) => Object.fromEntries(Object.entries(rowsByKind).map(([k, rows]) => [k, f(rows)]));
const groupBy = (rowsByKind, keyOf) => {
  const groups = new Map();
  for (const [kind, rows] of Object.entries(rowsByKind)) for (const r of rows) {
    const p = keyOf(r);
    if (p === null) continue;
    if (!groups.has(p)) groups.set(p, Object.fromEntries(Object.keys(rowsByKind).map(k => [k, []])));
    groups.get(p)[kind].push(r);
  }
  return [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([period, rbk]) => ({ period, rowsByKind: rbk }));
};

const stamp = (r, by) => (by === 'at' ? Date.parse(r.at) : typeof r[by] === 'number' ? r[by] : Date.parse(r[by]));

export function cut(window, rowsByKind, now) {
  if (window === 'week') return Object.keys(rowsByKind).length ? groupBy(rowsByKind, r => r.week ?? null) : [{ period: null, rowsByKind }];
  if (window === 'month') return Object.keys(rowsByKind).length ? groupBy(rowsByKind, r => (r.week ? weekMonth(r.week) : null)) : [{ period: null, rowsByKind }];
  if (window === 'all') return [{ period: 'all', rowsByKind }];
  if (window.last) {
    const { last, group, by, of } = window;
    const newestN = rows => {
      const newest = new Map();
      for (const r of rows) if (!newest.has(r[group]) || stamp(r, by) >= stamp(newest.get(r[group]), by)) newest.set(r[group], r);
      return [...newest.values()].sort((a, b) => stamp(a, by) - stamp(b, by)).slice(-last);
    };
    if (!of) return [{ period: `last-${last}`, rowsByKind: mapKinds(rowsByKind, newestN) }];
    const kept = new Set(newestN(rowsByKind[of] ?? []).map(r => r[group]));
    return [{ period: `last-${last}`, rowsByKind: mapKinds(rowsByKind, rows => rows.filter(r => kept.has(r[group]))) }];
  }
  if (window.days) {
    const [from, to] = window.days, by = window.by ?? 'at';
    return [{ period: `days-${from}-${to}`, rowsByKind: mapKinds(rowsByKind, rows => rows.filter(r => { const t = stamp(r, by); return t >= now - to * DAY_MS && t <= now - from * DAY_MS; })) }];
  }
  throw new Error(`unknown window ${JSON.stringify(window)}`);
}
