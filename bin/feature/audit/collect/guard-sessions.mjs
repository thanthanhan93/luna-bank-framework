// Collector for kind `guard-sessions`: one row per day of an ended ISO week and platform (from the record's `cli`) with the distinct signal files (sessions) that logged that day, over all guards.
import { isoWeek, dayOf, comparePeriods } from '../../../entity/period.mjs';
import { readSignals, signalPlatform } from '../../../entity/guard-signal.mjs';

/**
 * @param {string} bank
 * @param {number | Date} now
 */
function sessionRows(bank, now) {
  const current = isoWeek(new Date(now)), groups = new Map();
  for (const r of readSignals(bank, { withProject: true, withFile: true })) {
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t)) continue;
    const week = isoWeek(new Date(t));
    const platform = signalPlatform(r);
    if (comparePeriods(week, current) >= 0 || !platform) continue;
    const day = dayOf(t), id = `${day}|${platform}`;
    if (!groups.has(id)) groups.set(id, { week, day, platform, files: new Set() });
    groups.get(id).files.add(`${r.project}/${r.file}`);
  }
  return [...groups.values()].map(({ week, day, platform, files }) => ({ kind: 'guard-sessions', week, day, platform, sessions: files.size }));
}

export default {
  kind: 'guard-sessions',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return sessionRows(bank, now); },
};
