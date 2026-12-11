// Shaping helpers for the curate audit screen, split from audit-shaping.mjs. Used by: bin/feature/ui/views/audit-curate.mjs.
import { CURATE_ROLES } from './charts.mjs';
import { parseRowPeriod } from './audit-data.mjs';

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
