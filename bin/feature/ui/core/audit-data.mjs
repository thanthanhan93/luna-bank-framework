// Audit data shaping: period aggregation, series extraction, KPIs, grading, and missing-data detection. Used by: bin/feature/ui/core/audit-catalog.mjs, bin/feature/ui/views/audit-overview.mjs, bin/feature/ui/views/audit-tasks.mjs.
import { isoWeekUtc } from './audit-rules.mjs';

const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const ID_MONTH_RE = /^(.+?)\.(\d{4}-(?:0[1-9]|1[0-2]))(?:\.(.+))?$/;
const ID_WEEK_TAIL_RE = /^(.+?)\.(\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3]))$/;

/**
 * @typedef {{ id?: string, period?: string | null, value?: number | null, n?: number, num?: number, den?: number, samples?: number[], unit?: string, missing?: string[], error?: string }} MeasureRow
 * @typedef {{ value: number | null, n: number | null, num?: number, den?: number, samples?: number[] }} Sample
 * @typedef {'sum' | 'mean' | 'max' | 'ratio' | 'median'} Agg
 * @typedef {{
 *   kind: 'week' | 'month' | 'non-period',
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

/** @param {Date} [d] */
export function currentMonthUtc(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** @param {string} week */
export function isoWeekToMonth(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const dow = new Date(jan4).getUTCDay() || 7;
  const thuMs = jan4 - (dow - 1) * 864e5 + (w - 1) * 7 * 864e5 + 3 * 864e5;
  return currentMonthUtc(new Date(thuMs));
}

/** @param {string} week */
function nextIsoWeek(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const dow = new Date(jan4).getUTCDay() || 7;
  const startMs = jan4 - (dow - 1) * 864e5 + (w - 1) * 7 * 864e5;
  return isoWeekUtc(new Date(startMs + 7 * 864e5));
}

/** @param {string} month */
export function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * @param {string} minP
 * @param {string} maxP
 * @param {(p: string) => string} stepFn
 * @returns {string[]}
 */
export function expandRange(minP, maxP, stepFn) {
  const out = [];
  let cur = minP;
  let guard = 0;
  while (cur <= maxP && guard++ < 520) {
    out.push(cur);
    if (cur === maxP) break;
    cur = stepFn(cur);
  }
  return out;
}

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
  if (ISO_WEEK_RE.test(period)) return { baseId: id, period, kind: /** @type {const} */ ('week') };
  if (MONTH_RE.test(period)) return { baseId: id, period, kind: /** @type {const} */ ('month') };
  const m = id.match(ID_MONTH_RE);
  if (m) return { baseId: m[3] ? `${m[1]}.${m[3]}` : m[1], period: m[2], kind: /** @type {const} */ ('month') };
  const w = id.match(ID_WEEK_TAIL_RE);
  if (w) return { baseId: w[1], period: period || w[2], kind: /** @type {const} */ ('non-period') };
  return { baseId: id, period, kind: /** @type {const} */ ('non-period') };
}

/**
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', agg?: Agg, suffix?: string, nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedSeries}
 */
export function extractSeries(results, measureId, opts = {}) {
  const per = opts.per || 'week';
  const agg = opts.agg || 'mean';
  const targetId = opts.suffix ? `${measureId}.${opts.suffix}` : measureId;
  const nowWeek = opts.nowWeek || isoWeekUtc();
  const nowMonth = opts.nowMonth || currentMonthUtc();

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

  const weekRows = matched.filter((r) => r.kind === 'week');
  const monthRows = matched.filter((r) => r.kind === 'month');
  const nonPeriodRows = matched.filter((r) => r.kind === 'non-period');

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
    let minM = '';
    let maxM = '';
    for (const r of monthRows) {
      if (!minM || r.period < minM) minM = r.period;
      if (!maxM || r.period > maxM) maxM = r.period;
      byMonth.set(r.period, { val: r.value, n: r.n });
    }
    const periods = expandRange(minM, maxM, nextMonth);
    return {
      kind: 'month',
      periods,
      run: periods.map((p) => p === nowMonth),
      values: periods.map((p) => byMonth.get(p)?.val ?? null),
      counts: periods.map((p) => byMonth.get(p)?.n ?? null),
      unit,
      missingFields,
      allMissing,
      storedWeekly: false,
      isNonPeriod: false,
    };
  }

  if (per === 'month') {
    return shapeWeekRows(weekRows, { per, agg, nowWeek, nowMonth, unit, missingFields, allMissing });
  }

  /** @type {Map<string, { val: number | null, n: number | null }>} */
  const byWeek = new Map();
  let minW = '';
  let maxW = '';
  for (const r of weekRows) {
    if (!minW || r.period < minW) minW = r.period;
    if (!maxW || r.period > maxW) maxW = r.period;
    byWeek.set(r.period, { val: r.value, n: r.n });
  }
  const periods = expandRange(minW, maxW, nextIsoWeek);
  return {
    kind: 'week',
    periods,
    run: periods.map((p) => p === nowWeek),
    values: periods.map((p) => byWeek.get(p)?.val ?? null),
    counts: periods.map((p) => byWeek.get(p)?.n ?? null),
    unit,
    missingFields,
    allMissing,
    storedWeekly: per === 'day',
    isNonPeriod: false,
  };
}

/**
 * @param {ShapedSeries} series
 * @param {{ nowWeek?: string, nowMonth?: string }} [opts]
 */
export function computeKpi(series, opts = {}) {
  if (series.isNonPeriod) {
    const val = series.values[series.values.length - 1] ?? null;
    const n = series.counts[series.counts.length - 1] ?? null;
    return { cur: val, prev: null, curPeriod: null, prevPeriod: null, n, isNonPeriod: true };
  }
  const nowLimit = series.kind === 'month' ? (opts.nowMonth || currentMonthUtc()) : (opts.nowWeek || isoWeekUtc());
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

export { isoWeekUtc };

/**
 * @param {Array<Sample & { period: string }>} weekRows
 * @param {{ per?: 'day' | 'week' | 'month', agg?: Agg, nowWeek?: string, nowMonth?: string, unit?: string | null, missingFields?: string[], allMissing?: boolean }} opts
 * @returns {ShapedSeries}
 */
export function shapeWeekRows(weekRows, opts = {}) {
  const per = opts.per || 'week';
  const agg = opts.agg || 'mean';
  const nowWeek = opts.nowWeek || isoWeekUtc();
  const nowMonth = opts.nowMonth || currentMonthUtc();
  const unit = opts.unit ?? null;
  const missingFields = opts.missingFields ?? [];
  const allMissing = opts.allMissing ?? false;
  if (!weekRows.length) {
    return { kind: 'week', periods: [], run: [], values: [], counts: [], unit, missingFields, allMissing, storedWeekly: false, isNonPeriod: false };
  }
  if (per === 'month') {
    const byMonth = /** @type {Map<string, Sample[]>} */ (new Map());
    let minM = '';
    let maxM = '';
    for (const r of weekRows) {
      const m = isoWeekToMonth(r.period);
      if (!minM || m < minM) minM = m;
      if (!maxM || m > maxM) maxM = m;
      if (!hasSample(r)) continue;
      let list = byMonth.get(m);
      if (!list) byMonth.set(m, list = []);
      list.push(r);
    }
    const periods = minM && maxM ? expandRange(minM, maxM, nextMonth) : [];
    const values = [];
    const counts = [];
    for (const m of periods) {
      const list = byMonth.get(m);
      const combined = list ? combineSamples(list, agg) : { value: null, n: null };
      values.push(combined.value);
      counts.push(combined.value == null ? null : combined.n);
    }
    return { kind: 'month', periods, run: periods.map((p) => p === nowMonth), values, counts, unit, missingFields, allMissing, storedWeekly: false, isNonPeriod: false };
  }
  const byWeek = /** @type {Map<string, { val: number | null, n: number | null }>} */ (new Map());
  let minW = '';
  let maxW = '';
  for (const r of weekRows) {
    if (!minW || r.period < minW) minW = r.period;
    if (!maxW || r.period > maxW) maxW = r.period;
    byWeek.set(r.period, { val: r.value, n: r.n });
  }
  const periods = expandRange(minW, maxW, nextIsoWeek);
  return {
    kind: 'week',
    periods,
    run: periods.map((p) => p === nowWeek),
    values: periods.map((p) => byWeek.get(p)?.val ?? null),
    counts: periods.map((p) => byWeek.get(p)?.n ?? null),
    unit,
    missingFields,
    allMissing,
    storedWeekly: per === 'day',
    isNonPeriod: false,
  };
}

