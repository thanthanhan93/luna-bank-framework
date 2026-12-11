// Audit rules data shaping: aggregates reviewer-findings-by-kind measure rows into periods, CLIs, and KPIs. Used by: bin/feature/ui/views/audit-rules.mjs.
import { CLIS, FKINDS } from './charts.mjs';

const MEASURE_PREFIX = 'reviewer-findings-by-kind.';
const CLI_PREFIX = 'reviewer-findings-by-kind.cli.';
const KIND_KEYS = FKINDS.map(([k]) => k);
const KIND_SET = new Set(KIND_KEYS);
const CLI_KEYS = ['all', ...CLIS];
const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const DAY_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;

/** @param {Date} [d] */
function currentDayUtc(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

/** @param {Date} [d] */
function currentMonthUtc(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** @param {string} day */
function nextDay(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
}

/** @param {string} month */
function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** @param {string} week */
function weekMonth(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const dow = new Date(jan4).getUTCDay() || 7;
  return currentMonthUtc(new Date(jan4 - (dow - 1) * 864e5 + ((w - 1) * 7 + 3) * 864e5));
}

/** @param {Date} [d] */
export function isoWeekUtc(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((Number(t) - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/** @param {string} week */
function nextIsoWeek(week) {
  const [y, w] = week.split('-W').map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const dow = new Date(jan4).getUTCDay() || 7;
  const startMs = jan4 - (dow - 1) * 864e5 + (w - 1) * 7 * 864e5;
  return isoWeekUtc(new Date(startMs + 7 * 864e5));
}

/**
 * @param {string} minP
 * @param {string} maxP
 * @param {(p: string) => string} stepFn
 * @returns {string[]}
 */
function expandPeriods(minP, maxP, stepFn) {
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

/**
 * @typedef {{ id?: string, period?: string | null, value?: number | null, n?: number, unit?: string }} MeasureResultRow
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
  /** @typedef {{ kinds: Record<string, number>, n: number }} PeriodEntry */
  /** @type {Map<string, Map<string, PeriodEntry>>} */
  const dayBucket = new Map();
  /** @type {Map<string, Map<string, PeriodEntry>>} */
  const weekBucket = new Map();

  for (const r of results || []) {
    if (!r || typeof r.id !== 'string' || typeof r.period !== 'string') continue;
    const isDay = DAY_RE.test(r.period);
    const isWeek = ISO_WEEK_RE.test(r.period);
    if (!isDay && !isWeek) continue;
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

    const target = isDay ? dayBucket : weekBucket;
    let byPeriod = target.get(cli);
    if (!byPeriod) target.set(cli, byPeriod = new Map());
    let entry = byPeriod.get(r.period);
    if (!entry) byPeriod.set(r.period, entry = { kinds: {}, n: 0 });
    entry.kinds[kind] = Number(r.value);
    if (typeof r.n === 'number' && Number.isFinite(r.n) && r.n > entry.n) entry.n = r.n;
  }

  /** @param {Map<string, PeriodEntry>} src @param {(p: string) => string} bucketOf @param {Map<string, PeriodEntry>} dest */
  const mergeRollup = (src, bucketOf, dest) => {
    /** @type {Map<string, { wSum: Record<string, number>, wTot: Record<string, number>, n: number }>} */
    const acc = new Map();
    for (const [p, entry] of src) {
      const b = bucketOf(p);
      let g = acc.get(b);
      if (!g) acc.set(b, g = { wSum: {}, wTot: {}, n: 0 });
      const w = entry.n > 0 ? entry.n : 1;
      g.n += entry.n;
      for (const [k, v] of Object.entries(entry.kinds)) {
        g.wSum[k] = (g.wSum[k] || 0) + v * w;
        g.wTot[k] = (g.wTot[k] || 0) + w;
      }
    }
    for (const [b, g] of acc) {
      /** @type {Record<string, number>} */
      const kinds = {};
      for (const k of Object.keys(g.wSum)) kinds[k] = g.wSum[k] / g.wTot[k];
      dest.set(b, { kinds, n: g.n });
    }
  };

  const hasDay = dayBucket.size > 0;
  const useDay = hasDay && per === 'day';
  const useMonth = per === 'month';
  const nowLimit = useDay
    ? (opts.nowDay || currentDayUtc())
    : useMonth
      ? (opts.nowMonth || currentMonthUtc())
      : (opts.nowWeek || isoWeekUtc());
  const stepFn = useDay ? nextDay : useMonth ? nextMonth : nextIsoWeek;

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
      if (dMap) for (const [p, e] of dMap) merged.set(p, e);
    } else if (useMonth) {
      if (wMap) mergeRollup(wMap, weekMonth, merged);
      if (dMap) mergeRollup(dMap, (p) => p.slice(0, 7), merged);
    } else {
      if (wMap) for (const [p, e] of wMap) merged.set(p, e);
      if (dMap) mergeRollup(dMap, (p) => isoWeekUtc(new Date(Date.parse(`${p}T00:00:00Z`))), merged);
    }
    if (merged.size) {
      bucket.set(cli, merged);
      for (const p of merged.keys()) {
        if (!minP || p < minP) minP = p;
        if (!maxP || p > maxP) maxP = p;
      }
    }
  }

  const periods = minP && maxP ? expandPeriods(minP, maxP, stepFn) : [];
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
