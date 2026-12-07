// Audit data shaping helpers for suffix aggregation, grouping, guard fires, and p50-p95 bands. Used by: bin/feature/ui/core/audit-data.mjs, bin/feature/ui/core/audit-catalog.mjs.
import { CLIS, ROLES } from './charts.mjs';
import { isoWeekUtc, currentMonthUtc, isoWeekToMonth, parseRowPeriod, shapeWeekRows } from './audit-data.mjs';

/** @typedef {import('./audit-data.mjs').MeasureRow} MeasureRow */
/** @typedef {import('./audit-data.mjs').ShapedSeries} ShapedSeries */

/** @param {string} raw */
export function classifyCli(raw) {
  const s = raw.replace(/^cli\./, '');
  if (s === 'claude-code' || s === 'claude') return 'claude';
  return CLIS.includes(s) ? s : 'other';
}

/** @param {string} raw */
export function classifyRole(raw) {
  return ROLES.includes(raw) ? raw : 'other';
}

/** @param {string} raw */
export function classifyModel(raw) {
  const s = raw.toLowerCase();
  if (s.includes('opus')) return 'opus';
  if (s.includes('sonnet')) return 'sonnet';
  if (s.includes('gemini')) return 'gemini';
  return 'other';
}

/**
 * Combine a list of { value, n } samples for one period by sum or n-weighted mean.
 * @param {Array<{ value: number, n: number | null }>} items
 * @param {'sum' | 'mean'} agg
 */
function combineSamples(items, agg) {
  let totalN = 0;
  let hasN = false;
  if (agg === 'sum') {
    let sum = 0;
    for (const it of items) {
      sum += it.value;
      if (it.n != null) { totalN += it.n; hasN = true; }
    }
    return { value: sum, n: hasN ? totalN : null };
  }
  let wSum = 0;
  let wTotal = 0;
  for (const it of items) {
    const w = it.n != null && it.n > 0 ? it.n : 1;
    wSum += it.value * w;
    wTotal += w;
    if (it.n != null) { totalN += it.n; hasN = true; }
  }
  return { value: wTotal > 0 ? wSum / wTotal : null, n: hasN ? totalN : null };
}

/**
 * Aggregate all suffix rows matching `${measureId}.*` (or exact `measureId`) into one series.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', agg?: 'sum' | 'mean', nowWeek?: string, nowMonth?: string, filter?: (suffix: string, row: MeasureRow) => boolean }} [opts]
 * @returns {ShapedSeries}
 */
export function aggregateSuffixSeries(results, measureId, opts = {}) {
  const agg = opts.agg || 'sum';
  const prefix = `${measureId}.`;
  const byWeek = /** @type {Map<string, Array<{ value: number, n: number | null }>>} */ (new Map());
  const missingSet = new Set();
  let unit = null;
  let matchedCount = 0;
  let hasNumeric = false;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (parsed.baseId !== measureId && !parsed.baseId.startsWith(prefix)) continue;
    const suffix = parsed.baseId === measureId ? '' : parsed.baseId.slice(prefix.length);
    if (opts.filter && !opts.filter(suffix, r)) continue;
    if (parsed.kind !== 'week') continue;
    matchedCount++;
    if (!unit && r.unit) unit = r.unit;
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    if (val != null) {
      hasNumeric = true;
      let list = byWeek.get(parsed.period);
      if (!list) byWeek.set(parsed.period, list = []);
      list.push({ value: val, n });
    } else if (!byWeek.has(parsed.period)) {
      byWeek.set(parsed.period, []);
    }
  }

  const weekRows = [...byWeek.entries()].map(([period, list]) => {
    if (!list.length) return { period, value: null, n: null };
    const { value, n } = combineSamples(list, agg);
    return { period, value, n };
  });
  return shapeWeekRows(weekRows, {
    ...opts,
    unit,
    missingFields: [...missingSet].sort(),
    allMissing: matchedCount > 0 && !hasNumeric && missingSet.size > 0,
  });
}

/**
 * Group suffix rows of a measure into named series via a classifier.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {(suffix: string, row: MeasureRow) => string | null} classifyFn
 * @param {{ per?: 'day' | 'week' | 'month', agg?: 'sum' | 'mean', nowWeek?: string, nowMonth?: string, keys?: readonly string[] }} [opts]
 */
export function groupSeriesBySuffix(results, measureId, classifyFn, opts = {}) {
  const agg = opts.agg || 'sum';
  const prefix = `${measureId}.`;
  const byGroupWeek = /** @type {Map<string, Map<string, Array<{ value: number, n: number | null }>>>} */ (new Map());
  const allWeeks = new Set();
  const missingSet = new Set();
  let matchedCount = 0;
  let hasNumeric = false;

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const suffix = parsed.baseId.slice(prefix.length);
    const grp = classifyFn(suffix, r);
    if (!grp) continue;
    matchedCount++;
    allWeeks.add(parsed.period);
    if (Array.isArray(r.missing)) for (const f of r.missing) missingSet.add(f);
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    if (val != null) {
      hasNumeric = true;
      let gw = byGroupWeek.get(grp);
      if (!gw) byGroupWeek.set(grp, gw = new Map());
      let list = gw.get(parsed.period);
      if (!list) gw.set(parsed.period, list = []);
      list.push({ value: val, n });
    }
  }

  const keys = opts.keys ? [...opts.keys].filter((k) => byGroupWeek.has(k)) : [...byGroupWeek.keys()];
  const groups = /** @type {Map<string, Array<number | null>>} */ (new Map());
  let periods = /** @type {string[]} */ ([]);
  let run = /** @type {boolean[]} */ ([]);
  let storedWeekly = false;

  for (const k of keys) {
    const gw = byGroupWeek.get(k);
    const weekRows = [...allWeeks].map((period) => {
      const list = gw?.get(period);
      if (!list || !list.length) return { period, value: null, n: null };
      const { value, n } = combineSamples(list, agg);
      return { period, value, n };
    });
    const shaped = shapeWeekRows(weekRows, opts);
    if (!periods.length && shaped.periods.length) {
      periods = shaped.periods;
      run = shaped.run;
      storedWeekly = shaped.storedWeekly;
    }
    groups.set(k, shaped.values);
  }

  return {
    periods,
    run,
    storedWeekly,
    groups,
    allMissing: matchedCount > 0 && !hasNumeric && missingSet.size > 0,
  };
}

/**
 * Shape guard-block-fires-per-session or guard-inject-fires-per-session rows:
 * each row is fires/session for (guard, platform); total rate = sum(value * n) / sum(distinct platform n).
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ per?: 'day' | 'week' | 'month', nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedSeries}
 */
export function shapeGuardFires(results, measureId, opts = {}) {
  const prefix = `${measureId}.`;
  const byWeek = /** @type {Map<string, { fires: number, platN: Map<string, number> }>} */ (new Map());

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const suffix = parsed.baseId.slice(prefix.length);
    const dot = suffix.lastIndexOf('.');
    const platform = dot >= 0 ? suffix.slice(dot + 1) : suffix;
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : 0;
    if (val == null || n <= 0) continue;
    let w = byWeek.get(parsed.period);
    if (!w) byWeek.set(parsed.period, w = { fires: 0, platN: new Map() });
    w.fires += val * n;
    w.platN.set(platform, Math.max(w.platN.get(platform) || 0, n));
  }

  const weekRows = [...byWeek.entries()].map(([period, w]) => {
    let sessions = 0;
    for (const n of w.platN.values()) sessions += n;
    return { period, value: sessions > 0 ? w.fires / sessions : null, n: sessions };
  });
  return shapeWeekRows(weekRows, { ...opts, agg: 'mean', unit: 'fires/session', allMissing: false });
}

/**
 * Extract p50..p95 band series per group.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {(suffix: string, row: MeasureRow) => { group: string, stat: 'p50' | 'p95' } | null} parseFn
 * @param {{ per?: 'day' | 'week' | 'month', nowWeek?: string, nowMonth?: string }} [opts]
 */
export function extractBandSeries(results, measureId, parseFn, opts = {}) {
  const prefix = `${measureId}.`;
  const byGroupStat = /** @type {Map<string, { p50: Array<{ period: string, value: number | null, n: number | null }>, p95: Array<{ period: string, value: number | null, n: number | null }> }>} */ (new Map());
  const allWeeks = new Set();

  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const parsed = parseRowPeriod(r);
    if (!parsed.baseId.startsWith(prefix) || parsed.kind !== 'week') continue;
    const info = parseFn(parsed.baseId.slice(prefix.length), r);
    if (!info) continue;
    allWeeks.add(parsed.period);
    let entry = byGroupStat.get(info.group);
    if (!entry) byGroupStat.set(info.group, entry = { p50: [], p95: [] });
    const val = r.value == null || !Number.isFinite(Number(r.value)) ? null : Number(r.value);
    const n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : null;
    entry[info.stat].push({ period: parsed.period, value: val, n });
  }

  const weekList = [...allWeeks].sort();
  let periods = /** @type {string[]} */ ([]);
  let run = /** @type {boolean[]} */ ([]);
  const bands = /** @type {Map<string, { p50: Array<number | null>, p95: Array<number | null> }>} */ (new Map());

  if (!weekList.length) return { periods, run, bands };

  const dummy = shapeWeekRows(weekList.map((period) => ({ period, value: 0, n: 1 })), opts);
  periods = dummy.periods;
  run = dummy.run;

  for (const [grp, entry] of byGroupStat) {
    const s50 = shapeWeekRows(entry.p50, { ...opts, agg: 'mean' });
    const s95 = shapeWeekRows(entry.p95, { ...opts, agg: 'mean' });
    bands.set(grp, {
      p50: periods.map((p) => { const i = s50.periods.indexOf(p); return i >= 0 ? s50.values[i] : null; }),
      p95: periods.map((p) => { const i = s95.periods.indexOf(p); return i >= 0 ? s95.values[i] : null; }),
    });
  }
  return { periods, run, bands };
}

export { isoWeekUtc, currentMonthUtc, isoWeekToMonth };
