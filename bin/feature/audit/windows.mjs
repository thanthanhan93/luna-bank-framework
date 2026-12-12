// Windows (proposal "Windows"): a window decides the result key. `cut(window, rowsByKind, now)` returns [{period, rowsByKind}] oldest first; compute runs once per entry.
import { DAY_MS } from '../../infra/config.mjs';
import { dayOf, monthOfDay, monthOfWeek, weekOfDay, periodKind, comparePeriods } from '../../entity/period.mjs';


/** @typedef {Record<string, unknown>} AuditRow */
/** @typedef {Record<string, AuditRow[]>} RowsByKind */

/** @param {RowsByKind} rowsByKind @param {(rows: AuditRow[]) => AuditRow[]} f @returns {RowsByKind} */
const mapKinds = (rowsByKind, f) => Object.fromEntries(Object.entries(rowsByKind).map(([k, rows]) => [k, f(rows)]));
/** @param {RowsByKind} rowsByKind @param {(r: AuditRow) => string | null} keyOf @returns {Array<{ period: string | null, rowsByKind: RowsByKind }>} */
const groupBy = (rowsByKind, keyOf) => {
  const groups = new Map();
  for (const [kind, rows] of Object.entries(rowsByKind)) for (const r of rows) {
    const p = keyOf(r);
    if (p === null) continue;
    if (!groups.has(p)) groups.set(p, Object.fromEntries(Object.keys(rowsByKind).map(k => [k, []])));
    groups.get(p)[kind].push(r);
  }
  return [...groups].sort((a, b) => comparePeriods(a[0], b[0])).map(([period, rbk]) => ({ period, rowsByKind: rbk }));
};

/** @param {AuditRow} r @param {string} by @returns {number} */
const stamp = (r, by) => (by === 'at' ? Date.parse(/** @type {string} */ (r.at)) : typeof r[by] === 'number' ? /** @type {number} */ (r[by]) : Date.parse(/** @type {string} */ (r[by])));

/** @param {AuditRow} r @returns {string | null} */
const rowDay = r => {
  if (typeof r.day === 'string' && r.day) return r.day;
  if (r.at == null) return null;
  const ms = typeof r.at === 'number' ? r.at : Date.parse(/** @type {string} */ (r.at));
  return Number.isFinite(ms) ? dayOf(ms) : null;
};

/** The period a row stands for: its own day when it is a day row, else its week (a legacy week row). @param {AuditRow} r @returns {string | null} */
const rowPeriod = r => (typeof r.day === 'string' && r.day ? r.day : /** @type {string | null} */ (r.week ?? null));

/** The calendar grains a window's results also come in, finest first (`cutCoarser`). */
export const COARSER = /** @type {Record<string, Array<'week' | 'month'>>} */ ({ day: ['week', 'month'], 'day-or-week': ['week', 'month'] });

/** The finest period of a row under each window that has coarser grains. @type {Record<string, (r: AuditRow) => string | null>} */
const FINE_PERIOD = { day: rowDay, 'day-or-week': rowPeriod };

/**
 * The coarser period a day or a week falls in: a day belongs to its ISO week and to its own calendar month, a week to the month of its Thursday.
 * @param {string} p @param {'week' | 'month'} grain @returns {string | null}
 */
function coarsen(p, grain) {
  const kind = periodKind(p);
  if (grain === 'week') return kind === 'day' ? weekOfDay(p) : kind === 'week' ? p : null;
  return kind === 'day' ? monthOfDay(p) : kind === 'week' ? monthOfWeek(p) : null;
}

/**
 * Cut rows into a coarser grain than the window's own: every row of one week or month lands in one group, so a measure computed per group sees whole entities (a run, a session) once.
 * @param {string} window a key of COARSER
 * @param {'week' | 'month'} grain
 * @param {RowsByKind} rowsByKind
 */
export function cutCoarser(window, grain, rowsByKind) {
  const fine = FINE_PERIOD[window];
  if (!fine || !COARSER[window].includes(grain)) throw new Error(`window ${window} has no ${grain} grain`);
  return groupBy(rowsByKind, r => { const p = fine(r); return p === null ? null : coarsen(p, grain); });
}

/**
 * @param {string | { last?: number, group?: string, by?: string, of?: string, days?: [number, number] }} window
 * @param {RowsByKind} rowsByKind
 * @param {number} now
 */
export function cut(window, rowsByKind, now) {
  if (window === 'day') return Object.keys(rowsByKind).length ? groupBy(rowsByKind, rowDay) : [{ period: null, rowsByKind }];
  if (window === 'day-or-week') return Object.keys(rowsByKind).length ? groupBy(rowsByKind, rowPeriod) : [{ period: null, rowsByKind }];
  if (window === 'week') return Object.keys(rowsByKind).length ? groupBy(rowsByKind, r => /** @type {string | null} */ (r.week ?? null)) : [{ period: null, rowsByKind }];
  if (window === 'month') return Object.keys(rowsByKind).length ? groupBy(rowsByKind, r => (r.week ? monthOfWeek(/** @type {string} */ (r.week)) : null)) : [{ period: null, rowsByKind }];
  if (window === 'all') return [{ period: 'all', rowsByKind }];
  const spec = /** @type {{ last?: number, group: string, by: string, of?: string, days?: [number, number] }} */ (window);
  if (spec.last) {
    const { last, group, by, of } = spec;
    /** @param {AuditRow[]} rows */
    const newestN = rows => {
      const newest = new Map();
      for (const r of rows) if (!newest.has(r[group]) || stamp(r, by) >= stamp(newest.get(r[group]), by)) newest.set(r[group], r);
      return [...newest.values()].sort((a, b) => stamp(a, by) - stamp(b, by)).slice(-last);
    };
    if (!of) return [{ period: `last-${last}`, rowsByKind: mapKinds(rowsByKind, newestN) }];
    const kept = new Set(newestN(rowsByKind[of] ?? []).map(r => r[group]));
    return [{ period: `last-${last}`, rowsByKind: mapKinds(rowsByKind, rows => rows.filter(r => kept.has(r[group]))) }];
  }
  if (spec.days) {
    const [from, to] = spec.days, by = spec.by ?? 'at';
    return [{ period: `days-${from}-${to}`, rowsByKind: mapKinds(rowsByKind, rows => rows.filter(r => { const t = stamp(r, by); return t >= now - to * DAY_MS && t <= now - from * DAY_MS; })) }];
  }
  throw new Error(`unknown window ${JSON.stringify(window)}`);
}
