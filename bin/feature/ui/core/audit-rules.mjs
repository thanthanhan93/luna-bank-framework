// Audit rules data shaping: aggregates reviewer-findings-by-kind measure rows into periods, CLIs, and KPIs. Used by: bin/feature/ui/views/audit-rules.mjs.
import { CLIS, FKINDS } from './charts.mjs';

const MEASURE_PREFIX = 'reviewer-findings-by-kind.';
const CLI_PREFIX = 'reviewer-findings-by-kind.cli.';
const KIND_KEYS = FKINDS.map(([k]) => k);
const KIND_SET = new Set(KIND_KEYS);
const CLI_KEYS = ['all', ...CLIS];
const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;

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
 * @param {string} minWeek
 * @param {string} maxWeek
 * @returns {string[]}
 */
function expandWeeks(minWeek, maxWeek) {
  const out = [];
  let cur = minWeek;
  let guard = 0;
  while (cur <= maxWeek && guard++ < 520) {
    out.push(cur);
    if (cur === maxWeek) break;
    cur = nextIsoWeek(cur);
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
 * @param {{ nowWeek?: string }} [opts]
 * @returns {ShapedFindingsByKind}
 */
export function shapeFindingsByKind(results, opts = {}) {
  const nowWeek = opts.nowWeek || isoWeekUtc();
  /** @type {Map<string, Map<string, { kinds: Record<string, number>, n: number }>>} */
  const bucket = new Map();
  let minWeek = '';
  let maxWeek = '';

  for (const r of results || []) {
    if (!r || typeof r.id !== 'string' || typeof r.period !== 'string' || !ISO_WEEK_RE.test(r.period)) continue;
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

    if (!minWeek || r.period < minWeek) minWeek = r.period;
    if (!maxWeek || r.period > maxWeek) maxWeek = r.period;

    let byPeriod = bucket.get(cli);
    if (!byPeriod) bucket.set(cli, byPeriod = new Map());
    let entry = byPeriod.get(r.period);
    if (!entry) byPeriod.set(r.period, entry = { kinds: {}, n: 0 });
    entry.kinds[kind] = Number(r.value);
    if (typeof r.n === 'number' && Number.isFinite(r.n) && r.n > entry.n) entry.n = r.n;
  }

  const periods = minWeek && maxWeek ? expandWeeks(minWeek, maxWeek) : [];
  const run = periods.map((p) => p === nowWeek);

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
    if (!run[i] && periods[i] < nowWeek && byCli.all.totals[i] != null) endedIndices.push(i);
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
