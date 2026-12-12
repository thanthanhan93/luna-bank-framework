// Audit data shaping: period aggregation, series extraction, KPIs, grading, and missing-data detection. Used by: bin/feature/ui/core/audit-catalog.mjs, bin/feature/ui/views/audit-overview.mjs, bin/feature/ui/views/audit-tasks.mjs.
import { combineSamples, commonCombineKind, sampleOf } from '../../../entity/audit-combine.mjs';
import { isoWeek, periodKind, dayOf, monthOf, monthOfDay, weekOfDay, monthOfWeek, expandRange, comparePeriods, splitPeriodId } from '../../../entity/period.mjs';

/**
 * @typedef {import('../../../entity/audit-combine.mjs').MeasureRow} MeasureRow
 * @typedef {import('../../../entity/audit-combine.mjs').Sample} Sample
 * @typedef {import('../../../entity/audit-combine.mjs').CombineKind} Agg
 * @typedef {{
 *   kind: 'day' | 'week' | 'month' | 'non-period',
 *   periods: string[],
 *   run: boolean[],
 *   values: Array<number | null>,
 *   counts: Array<number | null>,
 *   unit: string | null,
 *   missingFields: string[],
 *   allMissing: boolean,
 *   storedWeekly: boolean,
 *   isNonPeriod: boolean,
 * }} ShapedSeries
 */

/** @param {Agg | undefined} agg @returns {Agg} */
function requireAgg(agg) {
  if (!agg) throw new Error('series shaping needs the combine kind of its rows');
  return agg;
}

/** @param {Sample} s */
const hasSample = (s) => s.value != null || s.num != null || (s.samples?.length ?? 0) > 0;

/** @param {MeasureRow} row */
export function parseRowPeriod(row) {
  const id = String(row?.id || '');
  const period = typeof row?.period === 'string' ? row.period : '';
  const own = periodKind(period);
  if (own) return { baseId: id, period, kind: own };
  const split = splitPeriodId(id);
  if (split?.kind === 'day' && !split.rest) return { baseId: split.base, period: split.period, kind: /** @type {const} */ ('day') };
  if (split?.kind === 'month') return { baseId: split.rest ? `${split.base}.${split.rest}` : split.base, period: split.period, kind: /** @type {const} */ ('month') };
  if (split?.kind === 'week' && !split.rest) return { baseId: split.base, period: period || split.period, kind: /** @type {const} */ ('non-period') };
  return { baseId: id, period, kind: /** @type {const} */ ('non-period') };
}

/**
 * @param {Array<Sample & { period: string }>} rows
 * @param {(period: string) => string | null} bucketOf
 * @param {Agg} agg
 * @returns {Map<string, { val: number | null, n: number | null }>}
 */
function rollupToBuckets(rows, bucketOf, agg) {
  const byBucket = /** @type {Map<string, Sample[]>} */ (new Map());
  for (const r of rows) {
    const b = bucketOf(r.period);
    if (b === null) continue;
    let list = byBucket.get(b);
    if (!list) byBucket.set(b, list = []);
    if (hasSample(r)) list.push(r);
  }
  const out = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
  for (const [b, list] of byBucket) {
    const combined = list.length ? combineSamples(list, agg) : { value: null, n: null };
    out.set(b, { val: combined.value, n: combined.value == null ? null : combined.n });
  }
  return out;
}

/**
 * A rolled-up bucket replaces a stored native one, except a recompute bucket: finer rows cannot be joined, so a native bucket is the value and a passthrough of one finer row never replaces it.
 * @param {Map<string, { val: number | null, n: number | null }>} buckets
 * @param {string} key
 * @param {{ val: number | null, n: number | null }} sample
 * @param {Agg} agg
 */
function setRolled(buckets, key, sample, agg) {
  if (agg === 'recompute' && buckets.has(key)) return;
  buckets.set(key, sample);
}

/**
 * @param {Map<string, { val: number | null, n: number | null }>} byPeriod
 * @param {string} nowPeriod
 * @param {'day' | 'week' | 'month'} kind
 * @param {{ unit: string | null, missingFields: string[], allMissing: boolean, storedWeekly: boolean }} meta
 * @returns {ShapedSeries}
 */
function buildShapedSeries(byPeriod, nowPeriod, kind, meta) {
  let minP = '';
  let maxP = '';
  for (const p of byPeriod.keys()) {
    if (!minP || comparePeriods(p, minP) < 0) minP = p;
    if (!maxP || comparePeriods(p, maxP) > 0) maxP = p;
  }
  const periods = minP && maxP ? expandRange(minP, maxP) : [];
  return {
    kind,
    periods,
    run: periods.map((p) => p === nowPeriod),
    values: periods.map((p) => byPeriod.get(p)?.val ?? null),
    counts: periods.map((p) => byPeriod.get(p)?.n ?? null),
    unit: meta.unit,
    missingFields: meta.missingFields,
    allMissing: meta.allMissing,
    storedWeekly: meta.storedWeekly,
    isNonPeriod: false,
  };
}

/**
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', suffix?: string, nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedSeries}
 */
export function extractSeries(results, measureId, opts = {}) {
  const per = opts.per || 'week';
  const targetId = opts.suffix ? `${measureId}.${opts.suffix}` : measureId;
  const nowDay = opts.nowDay || dayOf(Date.now());
  const nowWeek = opts.nowWeek || isoWeek();
  const nowMonth = opts.nowMonth || monthOf(Date.now());

  const matched = [];
  const missingSet = new Set();
  let unit = null;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (parsed.baseId !== targetId) continue;
    if (!unit && r.unit) unit = r.unit;
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    matched.push({ ...parsed, ...sampleOf(r), id: r.id, combine: r.combine });
  }
  const agg = commonCombineKind(matched);

  const hasNumeric = matched.some((r) => r.value != null);
  const allMissing = matched.length > 0 && !hasNumeric && missingSet.size > 0;
  const missingFields = [...missingSet].sort();

  if (!matched.length) {
    return { kind: 'week', periods: [], run: [], values: [], counts: [], unit, missingFields, allMissing: false, storedWeekly: false, isNonPeriod: false };
  }

  const dayRows = matched.filter((r) => r.kind === 'day');
  const weekRows = matched.filter((r) => r.kind === 'week');
  const monthRows = matched.filter((r) => r.kind === 'month');
  const nonPeriodRows = matched.filter((r) => r.kind === 'non-period');

  if (dayRows.length) {
    return shapeDayRows(dayRows, { per, agg, nowDay, nowWeek, nowMonth, weekRows, monthRows, unit, missingFields, allMissing });
  }

  if (!weekRows.length && !monthRows.length) {
    const latest = nonPeriodRows[nonPeriodRows.length - 1];
    return {
      kind: 'non-period',
      periods: [latest.period || 'all'],
      run: [false],
      values: [latest.value],
      counts: [latest.n],
      unit,
      missingFields,
      allMissing,
      storedWeekly: false,
      isNonPeriod: true,
    };
  }

  if (monthRows.length && !weekRows.length) {
    /** @type {Map<string, { val: number | null, n: number | null }>} */
    const byMonth = new Map();
    for (const r of monthRows) byMonth.set(r.period, { val: r.value, n: r.n });
    return buildShapedSeries(byMonth, nowMonth, 'month', { unit, missingFields, allMissing, storedWeekly: false });
  }

  return shapeWeekRows(weekRows, { per, agg, nowWeek, nowMonth, monthRows, unit, missingFields, allMissing });
}

/**
 * @param {ShapedSeries} series
 * @param {{ nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 */
export function computeKpi(series, opts = {}) {
  if (series.isNonPeriod) {
    const val = series.values[series.values.length - 1] ?? null;
    const n = series.counts[series.counts.length - 1] ?? null;
    return { cur: val, prev: null, curPeriod: null, prevPeriod: null, n, isNonPeriod: true };
  }
  const nowLimit = series.kind === 'day'
    ? (opts.nowDay || dayOf(Date.now()))
    : series.kind === 'month'
      ? (opts.nowMonth || monthOf(Date.now()))
      : (opts.nowWeek || isoWeek());
  const ended = [];
  for (let i = 0; i < series.periods.length; i++) {
    if (!series.run[i] && series.periods[i] < nowLimit && series.values[i] != null) ended.push(i);
  }
  if (!ended.length) {
    for (let i = series.periods.length - 1; i >= 0; i--) {
      if (series.periods[i] <= nowLimit && series.values[i] != null) {
        return { cur: series.values[i], prev: null, curPeriod: series.periods[i], prevPeriod: null, n: series.counts[i], isNonPeriod: false };
      }
    }
  }
  const curIdx = ended.length ? ended[ended.length - 1] : -1;
  const prevIdx = ended.length >= 2 ? ended[ended.length - 2] : -1;
  return {
    cur: curIdx >= 0 ? series.values[curIdx] : null,
    prev: prevIdx >= 0 ? series.values[prevIdx] : null,
    curPeriod: curIdx >= 0 ? series.periods[curIdx] : null,
    prevPeriod: prevIdx >= 0 ? series.periods[prevIdx] : null,
    n: curIdx >= 0 ? series.counts[curIdx] : null,
    isNonPeriod: false,
  };
}

/**
 * @param {{ cur: number | null, prev: number | null, curPeriod: string | null, prevPeriod: string | null, good?: 'up' | 'down' | 'flat' | 'steady', nograde?: boolean, allMissing?: boolean, isNonPeriod?: boolean }} opts
 */
export function judgeMeasure(opts) {
  const { cur, prev, curPeriod, prevPeriod, good = 'flat', nograde = false, allMissing = false, isNonPeriod = false } = opts;
  if (nograde || allMissing || isNonPeriod || good === 'flat' || good === 'steady' || cur == null || prev == null) {
    return { state: /** @type {const} */ ('not_graded'), a: prev, b: cur, ch: null, lab: curPeriod, prev: prevPeriod };
  }
  const ch = prev === 0 ? (cur === 0 ? 0 : 1) : (cur - prev) / Math.abs(prev);
  const better = good === 'up' ? ch > 0.03 : ch < -0.03;
  const worse = good === 'up' ? ch < -0.03 : ch > 0.03;
  const state = better ? /** @type {const} */ ('better') : worse ? /** @type {const} */ ('worse') : /** @type {const} */ ('flat');
  return { state, a: prev, b: cur, ch, lab: curPeriod, prev: prevPeriod };
}

/**
 * @param {Array<Sample & { period: string }>} dayRows
 * @param {{ per?: 'day' | 'week' | 'month', agg?: Agg, nowDay?: string, nowWeek?: string, nowMonth?: string, weekRows?: Array<Sample & { period: string }>, monthRows?: Array<Sample & { period: string }>, unit?: string | null, missingFields?: string[], allMissing?: boolean }} opts
 * @returns {ShapedSeries}
 */
export function shapeDayRows(dayRows, opts = {}) {
  const per = opts.per || 'week';
  const agg = requireAgg(opts.agg);
  const nowDay = opts.nowDay || dayOf(Date.now());
  const nowWeek = opts.nowWeek || isoWeek();
  const nowMonth = opts.nowMonth || monthOf(Date.now());
  const unit = opts.unit ?? null;
  const missingFields = opts.missingFields ?? [];
  const allMissing = opts.allMissing ?? false;
  const weekRows = opts.weekRows ?? [];
  const monthRows = opts.monthRows ?? [];
  if (!dayRows.length) {
    return shapeWeekRows(weekRows, { per, agg, nowWeek, nowMonth, monthRows, unit, missingFields, allMissing });
  }
  const meta = { unit, missingFields, allMissing, storedWeekly: false };
  if (per === 'day') {
    const byDay = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
    for (const r of dayRows) byDay.set(r.period, { val: r.value, n: r.n });
    return buildShapedSeries(byDay, nowDay, 'day', meta);
  }
  if (per === 'month') {
    const dayWeeks = new Set(dayRows.map((r) => weekOfDay(r.period)));
    const dayMonths = new Set(dayRows.map((r) => monthOfDay(r.period)));
    const keptWeeks = weekRows.filter((r) => !dayWeeks.has(r.period));
    const byMonth = rollupToBuckets(keptWeeks.filter((r) => !dayMonths.has(monthOfWeek(r.period))), monthOfWeek, agg);
    for (const r of monthRows) byMonth.set(r.period, { val: r.value, n: r.n });
    const monthOfPeriod = (/** @type {string} */ p) => (periodKind(p) === 'day' ? monthOfDay(p) : monthOfWeek(p));
    for (const [m, sample] of rollupToBuckets([...keptWeeks, ...dayRows], monthOfPeriod, agg)) if (dayMonths.has(m)) setRolled(byMonth, m, sample, agg);
    return buildShapedSeries(byMonth, nowMonth, 'month', meta);
  }
  const byWeek = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
  for (const r of weekRows) byWeek.set(r.period, { val: r.value, n: r.n });
  for (const [w, sample] of rollupToBuckets(dayRows, weekOfDay, agg)) setRolled(byWeek, w, sample, agg);
  return buildShapedSeries(byWeek, nowWeek, 'week', meta);
}

/**
 * @param {Array<Sample & { period: string }>} weekRows
 * @param {{ per?: 'day' | 'week' | 'month', agg?: Agg, nowWeek?: string, nowMonth?: string, monthRows?: Array<Sample & { period: string }>, unit?: string | null, missingFields?: string[], allMissing?: boolean }} opts
 * @returns {ShapedSeries}
 */
export function shapeWeekRows(weekRows, opts = {}) {
  const per = opts.per || 'week';
  const agg = requireAgg(opts.agg);
  const nowWeek = opts.nowWeek || isoWeek();
  const nowMonth = opts.nowMonth || monthOf(Date.now());
  const unit = opts.unit ?? null;
  const missingFields = opts.missingFields ?? [];
  const allMissing = opts.allMissing ?? false;
  if (!weekRows.length) {
    return { kind: 'week', periods: [], run: [], values: [], counts: [], unit, missingFields, allMissing, storedWeekly: false, isNonPeriod: false };
  }
  if (per === 'month') {
    const byMonth = rollupToBuckets(weekRows, monthOfWeek, agg);
    for (const r of opts.monthRows ?? []) byMonth.set(r.period, { val: r.value, n: r.n });
    return buildShapedSeries(byMonth, nowMonth, 'month', {
      unit,
      missingFields,
      allMissing,
      storedWeekly: false,
    });
  }
  const byWeek = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
  for (const r of weekRows) byWeek.set(r.period, { val: r.value, n: r.n });
  return buildShapedSeries(byWeek, nowWeek, 'week', {
    unit,
    missingFields,
    allMissing,
    storedWeekly: per === 'day',
  });
}

