// Shaping helpers for the curate audit screen, split from audit-shaping.mjs. Used by: bin/feature/ui/views/audit-curate.mjs.
import { CURATE_ROLES } from './charts.mjs';
import { parseRowPeriod, extractSeries } from './audit-data.mjs';
import { comparePeriods } from '../../../entity/period.mjs';

/** @typedef {import('./audit-data.mjs').MeasureRow} MeasureRow */

/** @param {MeasureRow[] | null | undefined} results @param {string} prefix */
function pickLatestPeriod(results, prefix) {
  let latestDay = '';
  let latestWeek = '';
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    const parsed = parseRowPeriod(r);
    if (parsed.kind === 'day' && parsed.period > latestDay) latestDay = parsed.period;
    else if (parsed.kind === 'week' && parsed.period > latestWeek) latestWeek = parsed.period;
  }
  return latestDay || latestWeek;
}

/**
 * Shape `curate-role-cost-and-timeouts` for the latest available period per curate role.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCurateRoleCost(results) {
  const prefix = 'curate-role-cost-and-timeouts.';
  const latest = pickLatestPeriod(results, prefix);
  if (!latest) return [];
  const byRole = /** @type {Map<string, { role: string, avgCost: number | null, failShare: number | null, durationMs: number | null, n: number }>} */ (new Map());
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    if (parseRowPeriod(r).period !== latest) continue;
    const rest = r.id.slice(prefix.length);
    const dot = rest.indexOf('.');
    if (dot < 0) continue;
    const metric = rest.slice(0, dot);
    const role = rest.slice(dot + 1);
    let entry = byRole.get(role);
    if (!entry) byRole.set(role, entry = { role, avgCost: null, failShare: null, durationMs: null, n: Number(r.n ?? 0) });
    const val = r.value == null ? null : Number(r.value);
    if (metric === 'avg-cost') entry.avgCost = val;
    else if (metric === 'fail-share') entry.failShare = val;
    else if (metric === 'duration-median') entry.durationMs = val;
  }
  return CURATE_ROLES.filter((r) => byRole.has(r)).map((r) => /** @type {NonNullable<ReturnType<typeof byRole.get>>} */ (byRole.get(r)));
}

/**
 * Shape `curate-accepted-items-per-run.{median,p90}.{note,skill,rule}`.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCurateAcceptedPerRun(results) {
  const prefix = 'curate-accepted-items-per-run.';
  const layers = ['note', 'skill', 'rule'];
  const byLayer = /** @type {Map<string, { layer: string, median: number | null, p90: number | null, n: number }>} */ (new Map());
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix)) continue;
    const [stat, layer] = r.id.slice(prefix.length).split('.');
    if (!layer || (stat !== 'median' && stat !== 'p90')) continue;
    let entry = byLayer.get(layer);
    if (!entry) byLayer.set(layer, entry = { layer, median: null, p90: null, n: Number(r.n ?? 0) });
    if (r.value != null) entry[stat] = Number(r.value);
  }
  return layers.filter((l) => byLayer.has(l)).map((l) => /** @type {NonNullable<ReturnType<typeof byLayer.get>>} */ (byLayer.get(l)));
}

/**
 * Shape `curate-decline-reasons-by-layer` kept vs declined shares and top decline reasons per layer.
 * @param {MeasureRow[] | null | undefined} results
 */
export function shapeCurateDeclineByLayer(results) {
  const prefix = 'curate-decline-reasons-by-layer.';
  const layers = ['note', 'skill', 'rule'];
  const latest = pickLatestPeriod(results, prefix);
  if (!latest) return [];

  const byLayer = /** @type {Map<string, { declinedShare: number | null, reasons: Map<string, number> }>} */ (new Map());
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix) || r.value == null) continue;
    if (parseRowPeriod(r).period !== latest) continue;
    const rest = r.id.slice(prefix.length);
    if (rest.startsWith('declined-share.')) {
      const layer = rest.slice('declined-share.'.length);
      let entry = byLayer.get(layer);
      if (!entry) byLayer.set(layer, entry = { declinedShare: null, reasons: new Map() });
      entry.declinedShare = Number(r.value);
    } else if (rest.startsWith('reason.')) {
      const parts = rest.slice('reason.'.length).split('.');
      const layer = parts[0];
      const reason = parts.slice(1).join('.');
      if (!layer || !reason) continue;
      let entry = byLayer.get(layer);
      if (!entry) byLayer.set(layer, entry = { declinedShare: null, reasons: new Map() });
      entry.reasons.set(reason, (entry.reasons.get(reason) ?? 0) + Number(r.value));
    }
  }

  return layers
    .filter((l) => byLayer.has(l) && byLayer.get(l)?.declinedShare != null)
    .map((l) => {
      const entry = /** @type {NonNullable<ReturnType<typeof byLayer.get>>} */ (byLayer.get(l));
      const declinedShare = /** @type {number} */ (entry.declinedShare);
      const topReasons = [...entry.reasons.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);
      return {
        layer: l,
        keptShare: Math.max(0, 1 - declinedShare),
        declinedShare,
        topReasons,
      };
    });
}

/** @typedef {'day' | 'week' | 'month'} Per */

/**
 * Align the series of one measure's suffixes on the union of their periods; an all-history row is no period and is left out.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {Per} per
 * @param {string[]} suffixes
 */
function alignedSeries(results, measureId, per, suffixes) {
  const shaped = suffixes.map((suffix) => extractSeries(results, measureId, { per, suffix }));
  const periods = [...new Set(shaped.flatMap((s) => (s.isNonPeriod ? [] : s.periods)))].sort(comparePeriods);
  const run = periods.map((p) => shaped.some((s) => !s.isNonPeriod && s.run[s.periods.indexOf(p)]));
  const values = new Map(suffixes.map((suffix, i) => [suffix, periods.map((p) => {
    const j = shaped[i].isNonPeriod ? -1 : shaped[i].periods.indexOf(p);
    return j < 0 ? null : shaped[i].values[j];
  })]));
  const has = periods.length > 0 && [...values.values()].some((v) => v.some((x) => x != null));
  return { periods, run, values, has };
}

/** @param {Array<Array<number | null>>} lists */
function sumByIndex(lists) {
  return (lists[0] ?? []).map((_, i) => {
    const known = lists.map((l) => l[i]).filter((x) => x != null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  });
}

/**
 * Roles named by the suffix `<metric>.<role>` of a measure, curate roles first.
 * @param {MeasureRow[] | null | undefined} results
 * @param {string} metricPrefix
 */
function rolesOf(results, metricPrefix) {
  const found = new Set();
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string') continue;
    const base = parseRowPeriod(r).baseId;
    if (base.startsWith(metricPrefix)) found.add(base.slice(metricPrefix.length));
  }
  return [...CURATE_ROLES.filter((r) => found.has(r)), ...[...found].filter((r) => !CURATE_ROLES.includes(r)).sort()];
}

/**
 * Shape `curate-retry-cost-by-role` per period and role, plus the latest ended period's totals.
 * @param {MeasureRow[] | null | undefined} results
 * @param {Per} per
 */
export function shapeCurateRetry(results, per) {
  const measure = 'curate-retry-cost-by-role';
  const roles = rolesOf(results, `${measure}.calls.`);
  const metrics = ['calls', 'retries', 'cost', 'retry-cost'];
  const aligned = alignedSeries(results, measure, per, roles.flatMap((r) => metrics.map((m) => `${m}.${r}`)));
  /** @param {string} m @param {string} r */
  const at = (m, r) => aligned.values.get(`${m}.${r}`) ?? [];
  const byRole = roles.map((role) => ({ role, calls: at('calls', role), retries: at('retries', role), cost: at('cost', role), retryCost: at('retry-cost', role) }));
  const total = (/** @type {'calls' | 'retries' | 'cost' | 'retryCost'} */ k) => sumByIndex(byRole.map((r) => r[k]));
  const totals = { calls: total('calls'), retries: total('retries'), cost: total('cost'), retryCost: total('retryCost') };
  let latestIdx = -1;
  aligned.periods.forEach((_, i) => { if (!aligned.run[i] && totals.cost[i] != null) latestIdx = i; });
  const latest = latestIdx < 0 ? null : {
    period: aligned.periods[latestIdx],
    retryCost: totals.retryCost[latestIdx] ?? 0,
    cost: totals.cost[latestIdx] ?? 0,
    retries: totals.retries[latestIdx] ?? 0,
    calls: totals.calls[latestIdx] ?? 0,
  };
  return { periods: aligned.periods, run: aligned.run, has: aligned.has, roles: byRole, latest };
}

const FUNNEL_STEPS = {
  knowledge: [['claims', 'fact claims'], ['drafted', 'draft notes'], ['accepted', 'accepted notes']],
  skill: [['claims', 'lesson claims'], ['drafted', 'skill drafts'], ['accepted', 'owner-accepted']],
  rule: [['claims', 'lesson claims'], ['drafted', 'rule drafts'], ['accepted', 'owner-accepted']],
};

/**
 * Shape `curate-funnel` per period, layer and step.
 * @param {MeasureRow[] | null | undefined} results
 * @param {Per} per
 */
export function shapeCurateFunnel(results, per) {
  const layers = /** @type {Array<'knowledge' | 'skill' | 'rule'>} */ (['knowledge', 'skill', 'rule']);
  const aligned = alignedSeries(results, 'curate-funnel', per, layers.flatMap((l) => FUNNEL_STEPS[l].map(([k]) => `${l}.${k}`)));
  return {
    periods: aligned.periods,
    run: aligned.run,
    has: aligned.has,
    layers: Object.fromEntries(layers.map((l) => [l, FUNNEL_STEPS[l].map(([k, name]) => ({ name, v: aligned.values.get(`${l}.${k}`) ?? [] }))])),
  };
}

/**
 * Shape `curate-accepted-by-scope` per period: totals by scope, by kind, and every kind and scope cell.
 * @param {MeasureRow[] | null | undefined} results
 * @param {Per} per
 */
export function shapeCurateScope(results, per) {
  const kinds = ['note', 'skill', 'rule'];
  const scopes = ['project', 'global'];
  const aligned = alignedSeries(results, 'curate-accepted-by-scope', per, kinds.flatMap((k) => scopes.map((s) => `${k}.${s}`)));
  /** @param {string} k @param {string} s */
  const cell = (k, s) => aligned.values.get(`${k}.${s}`) ?? [];
  return {
    periods: aligned.periods,
    run: aligned.run,
    has: aligned.has,
    byScope: scopes.map((s) => ({ name: s, v: sumByIndex(kinds.map((k) => cell(k, s))) })),
    byKind: kinds.map((k) => ({ name: k, v: sumByIndex(scopes.map((s) => cell(k, s))) })),
    cells: kinds.flatMap((k) => scopes.map((s) => ({ kind: k, scope: s, v: cell(k, s) }))),
  };
}
