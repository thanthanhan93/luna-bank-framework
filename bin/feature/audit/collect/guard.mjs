// Collector for kind `guard`: one row per ended ISO week, platform, project and guard (v2), from the guard signal files.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { readSignals, signalPlatform, GUARD_KINDS, SIGNAL_RESULTS, SIGNAL_EFFECTS } from '../../../entity/guard-signal.mjs';

/**
 * @param {string} bank
 * @param {number | Date} now
 */
function guardRows(bank, now) {
  const current = isoWeek(new Date(now)), groups = new Map();
  for (const r of readSignals(bank, { withProject: true, withFile: true })) {
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t) || typeof r.guard !== 'string' || r.kind === 'latency') continue;
    const week = isoWeek(new Date(t));
    if (week >= current) continue;
    const platform = signalPlatform(/** @type {string} */ (r.file)), id = `${week}|${platform}|${r.project}|${r.guard}`;
    let g = groups.get(id);
    if (!g) groups.set(id, g = { kind: 'guard', week, platform, project: r.project, guard: r.guard, kinds: Object.fromEntries(GUARD_KINDS.map(k => [k, 0])), results: Object.fromEntries(SIGNAL_RESULTS.map(k => [k, 0])), effects: Object.fromEntries(SIGNAL_EFFECTS.map(k => [k, 0])) });
    if (Object.hasOwn(g.kinds, r.kind)) g.kinds[r.kind]++;
    if (Object.hasOwn(g.results, /** @type {string} */ (r.result))) g.results[/** @type {string} */ (r.result)]++;
    if (r.kind === 'fire' && Object.hasOwn(g.effects, /** @type {string} */ (r.effect))) g.effects[/** @type {string} */ (r.effect)]++;
  }
  return [...groups.values()];
}


export default {
  kind: 'guard',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return guardRows(bank, now); },
};
