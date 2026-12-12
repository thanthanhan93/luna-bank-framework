// Audit rules data shaping: aggregates reviewer-findings-by-kind measure rows into periods, CLIs, and KPIs. Used by: bin/feature/ui/views/audit-rules.mjs.
import { CLIS, FKINDS } from './charts.mjs';
import { isoWeek, dayOf, monthOf, monthOfDay, periodKind, monthOfWeek, weekOfDay, expandRange, comparePeriods } from '../../../entity/period.mjs';
import { combineSamples, commonCombineKind, sampleOf } from '../../../entity/audit-combine.mjs';

const MEASURE_PREFIX = 'reviewer-findings-by-kind.';
const CLI_PREFIX = 'reviewer-findings-by-kind.cli.';
const KIND_KEYS = FKINDS.map(([k]) => k);
const KIND_SET = new Set(KIND_KEYS);
const CLI_KEYS = ['all', ...CLIS];

/**
 * @typedef {import('../../../entity/audit-combine.mjs').MeasureRow} MeasureResultRow
 * @typedef {{
 *   kinds: Record<string, Array<number | null>>,
 *   totals: Array<number | null>,
 *   n: Array<number | null>,
 * }} CliFindingsSeries
 * @typedef {{
 *   periods: string[],
 *   run: boolean[],
 *   byCli: Record<string, CliFindingsSeries>,
 *   kpi: { cur: number | null, prev: number | null, curWeek: string | null, prevWeek: string | null, n: number | null },
 * }} ShapedFindingsByKind
 */

/**
 * Shape `reviewer-findings-by-kind` measure result rows into chart-ready series and KPI numbers.
 *
 * @param {MeasureResultRow[] | null | undefined} results
 * @param {{ per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 * @returns {ShapedFindingsByKind}
 */
export function shapeFindingsByKind(results, opts = {}) {
  const per = opts.per || 'week';
  /** @typedef {{ kinds: Record<string, import('../../../entity/audit-combine.mjs').Sample>, n: number }} RowEntry */
  /** @typedef {{ kinds: Record<string, number>, n: number }} PeriodEntry */
  /** @type {Map<string, Map<string, RowEntry>>} */
  const dayBucket = new Map();
  /** @type {Map<string, Map<string, RowEntry>>} */
  const weekBucket = new Map();
  /** @type {MeasureResultRow[]} */
  const matched = [];

  for (const r of results || []) {
    if (!r || typeof r.id !== 'string' || typeof r.period !== 'string') continue;
    const kind0 = periodKind(r.period);
    const isDay = kind0 === 'day';
    if (!isDay && kind0 !== 'week') continue;
    if (r.value == null || !Number.isFinite(Number(r.value))) continue;
    let cli = '';
    let kind = '';
    if (r.id.startsWith(CLI_PREFIX)) {
      const rest = r.id.slice(CLI_PREFIX.length);
      const dot = rest.indexOf('.');
      if (dot <= 0) continue;
      cli = rest.slice(0, dot);
      kind = rest.slice(dot + 1);
    } else if (r.id.startsWith(MEASURE_PREFIX)) {
      cli = 'all';
      kind = r.id.slice(MEASURE_PREFIX.length);
    } else {
      continue;
    }
    if (!CLI_KEYS.includes(cli) || !KIND_SET.has(kind)) continue;
    matched.push(r);

    const target = isDay ? dayBucket : weekBucket;
    let byPeriod = target.get(cli);
    if (!byPeriod) target.set(cli, byPeriod = new Map());
    let entry = byPeriod.get(r.period);
    if (!entry) byPeriod.set(r.period, entry = { kinds: {}, n: 0 });
    entry.kinds[kind] = sampleOf(r);
    if (typeof r.n === 'number' && Number.isFinite(r.n) && r.n > entry.n) entry.n = r.n;
  }
  const agg = commonCombineKind(matched);

  /**
   * Join the period entries of one bucket by the measure's combine kind; a kind a period has no row for counts as no finding over that period's items.
   * @param {RowEntry[]} entries @returns {PeriodEntry}
   */
  const combineEntries = (entries) => {
    /** @type {Record<string, number>} */
    const kinds = {};
    for (const k of new Set(entries.flatMap((e) => Object.keys(e.kinds)))) {
      const v = combineSamples(entries.map((e) => e.kinds[k] ?? { value: 0, n: e.n }), agg).value;
      if (v != null) kinds[k] = v;
    }
    return { kinds, n: entries.reduce((a, e) => a + e.n, 0) };
  };

  /** @param {Map<string, RowEntry>} src @param {(p: string) => string | null} bucketOf @param {Map<string, PeriodEntry>} dest */
  const rollup = (src, bucketOf, dest) => {
    /** @type {Map<string, RowEntry[]>} */
    const groups = new Map();
    for (const [p, entry] of src) {
      const b = bucketOf(p);
      if (b === null) continue;
      let list = groups.get(b);
      if (!list) groups.set(b, list = []);
      list.push(entry);
    }
    for (const [b, list] of groups) if (!dest.has(b)) dest.set(b, combineEntries(list));
  };
  /** @param {string} p */
  const monthOfPeriod = (p) => (periodKind(p) === 'day' ? monthOfDay(p) : monthOfWeek(p));

  const hasDay = dayBucket.size > 0;
  const useDay = hasDay && per === 'day';
  const useMonth = per === 'month';
  const nowLimit = useDay
    ? (opts.nowDay || dayOf(Date.now()))
    : useMonth
      ? (opts.nowMonth || monthOf(Date.now()))
      : (opts.nowWeek || isoWeek());

  /** @type {Map<string, Map<string, PeriodEntry>>} */
  const bucket = new Map();
  let minP = '';
  let maxP = '';
  for (const cli of CLI_KEYS) {
    /** @type {Map<string, PeriodEntry>} */
    const merged = new Map();
    const wMap = weekBucket.get(cli);
    const dMap = dayBucket.get(cli);
    if (useDay) {
      if (dMap) for (const [p, e] of dMap) merged.set(p, combineEntries([e]));
    } else if (useMonth) {
      rollup(new Map([...(wMap ?? []), ...(dMap ?? [])]), monthOfPeriod, merged);
    } else {
      if (wMap) for (const [p, e] of wMap) merged.set(p, combineEntries([e]));
      if (dMap) rollup(dMap, weekOfDay, merged);
    }
    if (merged.size) {
      bucket.set(cli, merged);
      for (const p of merged.keys()) {
        if (!minP || comparePeriods(p, minP) < 0) minP = p;
        if (!maxP || comparePeriods(p, maxP) > 0) maxP = p;
      }
    }
  }

  const periods = minP && maxP ? expandRange(minP, maxP) : [];
  const run = periods.map((p) => p === nowLimit);

  /** @type {Record<string, CliFindingsSeries>} */
  const byCli = {};
  for (const cli of CLI_KEYS) {
    const byPeriod = bucket.get(cli);
    /** @type {Record<string, Array<number | null>>} */
    const kinds = {};
    for (const k of KIND_KEYS) kinds[k] = [];
    /** @type {Array<number | null>} */
    const totals = [];
    /** @type {Array<number | null>} */
    const n = [];

    for (const p of periods) {
      const entry = byPeriod?.get(p);
      if (!entry) {
        for (const k of KIND_KEYS) kinds[k].push(null);
        totals.push(null);
        n.push(null);
        continue;
      }
      let sum = 0;
      let hasAny = false;
      for (const k of KIND_KEYS) {
        const v = Object.hasOwn(entry.kinds, k) ? entry.kinds[k] : null;
        kinds[k].push(v);
        if (v != null) {
          sum += v;
          hasAny = true;
        }
      }
      totals.push(hasAny ? sum : null);
      n.push(entry.n);
    }
    byCli[cli] = { kinds, totals, n };
  }

  const endedIndices = [];
  for (let i = 0; i < periods.length; i++) {
    if (!run[i] && periods[i] < nowLimit && byCli.all.totals[i] != null) endedIndices.push(i);
  }
  const curIdx = endedIndices.length ? endedIndices[endedIndices.length - 1] : -1;
  const prevIdx = endedIndices.length >= 2 ? endedIndices[endedIndices.length - 2] : -1;

  return {
    periods,
    run,
    byCli,
    kpi: {
      cur: curIdx >= 0 ? byCli.all.totals[curIdx] : null,
      prev: prevIdx >= 0 ? byCli.all.totals[prevIdx] : null,
      curWeek: curIdx >= 0 ? periods[curIdx] : null,
      prevWeek: prevIdx >= 0 ? periods[prevIdx] : null,
      n: curIdx >= 0 ? byCli.all.n[curIdx] : null,
    },
  };
}
