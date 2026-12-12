// Collector for kind `guard`: one row per day of an ended ISO week, platform (from the record's `cli`), project and guard (v4), from the guard signal files.
import { isoWeek, dayOf, comparePeriods } from '../../../entity/period.mjs';
import { readSignals, signalPlatform, GUARD_KINDS, SIGNAL_EFFECTS } from '../../../entity/guard-signal.mjs';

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
    const platform = signalPlatform(r);
    if (comparePeriods(week, current) >= 0 || !platform) continue;
    const day = dayOf(t), id = `${day}|${platform}|${r.project}|${r.guard}`;
    let g = groups.get(id);
    if (!g) groups.set(id, g = { kind: 'guard', week, day, platform, project: r.project, guard: r.guard, kinds: Object.fromEntries(GUARD_KINDS.map(k => [k, 0])), effects: Object.fromEntries(SIGNAL_EFFECTS.map(k => [k, 0])) });
    if (Object.hasOwn(g.kinds, r.kind)) g.kinds[r.kind]++;
    if (r.kind === 'fire' && Object.hasOwn(g.effects, /** @type {string} */ (r.effect))) g.effects[/** @type {string} */ (r.effect)]++;
  }
  return [...groups.values()];
}


export default {
  kind: 'guard',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return guardRows(bank, now); },
};
