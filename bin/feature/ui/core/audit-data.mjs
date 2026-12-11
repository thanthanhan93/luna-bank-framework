// Audit data shaping: period aggregation, series extraction, KPIs, grading, and missing-data detection. Used by: bin/feature/ui/core/audit-catalog.mjs, bin/feature/ui/views/audit-overview.mjs, bin/feature/ui/views/audit-tasks.mjs.
import { isoWeek, periodKind, dayOf, monthOf, monthOfDay, weekOfDay, monthOfWeek, expandRange, comparePeriods, splitPeriodId } from '../../../entity/period.mjs';

/**
 * @typedef {{ id?: string, period?: string | null, value?: number | null, n?: number, num?: number, den?: number, samples?: number[], unit?: string, missing?: string[], error?: string }} MeasureRow
 * @typedef {{ value: number | null, n: number | null, num?: number, den?: number, samples?: number[] }} Sample
 * @typedef {'sum' | 'mean' | 'max' | 'ratio' | 'median'} Agg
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

/** @param {MeasureRow} row @returns {Sample} */
export function sampleOf(row) {
  const value = row.value == null || !Number.isFinite(Number(row.value)) ? null : Number(row.value);
  const n = typeof row.n === 'number' && Number.isFinite(row.n) ? row.n : null;
  /** @type {Sample} */
  const out = { value, n };
  if (Number.isFinite(row.num) && Number.isFinite(row.den)) { out.num = row.num; out.den = row.den; }
  if (Array.isArray(row.samples)) out.samples = row.samples.filter(Number.isFinite);
  return out;
}

/** @param {number[]} xs */
function medianOf(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Combine samples of one period: sum, max, n-weighted mean, ratio (sum num / sum den) or median of raw samples.
 * Ratio and median results keep their parts so a coarser period combines the parts, not the combined values.
 * @param {Sample[]} items
 * @param {Agg} agg
 * @returns {Sample}
 */
export function combineSamples(items, agg) {
  let totalN = 0;
  let hasN = false;
  for (const it of items) if (it.n != null) { totalN += it.n; hasN = true; }
  const n = hasN ? totalN : null;
  if (agg === 'ratio') {
    let num = 0;
    let den = 0;
    for (const it of items) if (it.num != null && it.den != null) { num += it.num; den += it.den; }
    return { value: den > 0 ? num / den : null, n, num, den };
  }
  if (agg === 'median') {
    const samples = items.flatMap((it) => it.samples ?? []);
    return { value: medianOf(samples), n, samples };
  }
  const known = /** @type {Array<{ value: number, n: number | null }>} */ (items.filter((it) => it.value != null));
  if (agg === 'max') {
    let mx = -Infinity;
    for (const it of known) if (it.value > mx) mx = it.value;
    return { value: mx === -Infinity ? null : mx, n };
  }
  if (agg === 'sum') return { value: known.reduce((a, it) => a + it.value, 0), n };
  let wSum = 0;
  let wTotal = 0;
  for (const it of known) {
    const w = it.n != null && it.n > 0 ? it.n : 1;
    wSum += it.value * w;
    wTotal += w;
  }
  return { value: wTotal > 0 ? wSum / wTotal : null, n };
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
 * @param {{ per?: 'day' | 'week' | 'month', agg?: Agg, suffix?: string, nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedSeries}
 */
export function extractSeries(results, measureId, opts = {}) {
  const per = opts.per || 'week';
  const agg = opts.agg || 'mean';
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
    matched.push({ ...parsed, ...sampleOf(r) });
  }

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

  return shapeWeekRows(weekRows, { per, agg, nowWeek, nowMonth, unit, missingFields, allMissing });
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
  const agg = opts.agg || 'mean';
  const nowDay = opts.nowDay || dayOf(Date.now());
  const nowWeek = opts.nowWeek || isoWeek();
  const nowMonth = opts.nowMonth || monthOf(Date.now());
  const unit = opts.unit ?? null;
  const missingFields = opts.missingFields ?? [];
  const allMissing = opts.allMissing ?? false;
  const weekRows = opts.weekRows ?? [];
  const monthRows = opts.monthRows ?? [];
  if (!dayRows.length) {
    return shapeWeekRows(weekRows, { per, agg, nowWeek, nowMonth, unit, missingFields, allMissing });
  }
  const meta = { unit, missingFields, allMissing, storedWeekly: false };
  if (per === 'day') {
    const byDay = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
    for (const r of dayRows) byDay.set(r.period, { val: r.value, n: r.n });
    return buildShapedSeries(byDay, nowDay, 'day', meta);
  }
  if (per === 'month') {
    const byMonth = weekRows.length ? rollupToBuckets(weekRows, monthOfWeek, agg) : /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
    for (const r of monthRows) byMonth.set(r.period, { val: r.value, n: r.n });
    for (const [m, sample] of rollupToBuckets(dayRows, monthOfDay, agg)) byMonth.set(m, sample);
    return buildShapedSeries(byMonth, nowMonth, 'month', meta);
  }
  const byWeek = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
  for (const r of weekRows) byWeek.set(r.period, { val: r.value, n: r.n });
  for (const [w, sample] of rollupToBuckets(dayRows, weekOfDay, agg)) byWeek.set(w, sample);
  return buildShapedSeries(byWeek, nowWeek, 'week', meta);
}

/**
 * @param {Array<Sample & { period: string }>} weekRows
 * @param {{ per?: 'day' | 'week' | 'month', agg?: Agg, nowWeek?: string, nowMonth?: string, unit?: string | null, missingFields?: string[], allMissing?: boolean }} opts
 * @returns {ShapedSeries}
 */
export function shapeWeekRows(weekRows, opts = {}) {
  const per = opts.per || 'week';
  const agg = opts.agg || 'mean';
  const nowWeek = opts.nowWeek || isoWeek();
  const nowMonth = opts.nowMonth || monthOf(Date.now());
  const unit = opts.unit ?? null;
  const missingFields = opts.missingFields ?? [];
  const allMissing = opts.allMissing ?? false;
  if (!weekRows.length) {
    return { kind: 'week', periods: [], run: [], values: [], counts: [], unit, missingFields, allMissing, storedWeekly: false, isNonPeriod: false };
  }
  if (per === 'month') {
    return buildShapedSeries(rollupToBuckets(weekRows, monthOfWeek, agg), nowMonth, 'month', {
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

