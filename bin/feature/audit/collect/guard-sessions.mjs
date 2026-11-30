// Collector for kind `guard-sessions`: one row per ended ISO week and platform with the distinct signal files (sessions) over all guards.
import { isoWeek } from '../../../entity/audit-history.mjs';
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
    if (week >= current) continue;
    const platform = signalPlatform(/** @type {string} */ (r.file)), id = `${week}|${platform}`;
    if (!groups.has(id)) groups.set(id, { week, platform, files: new Set() });
    groups.get(id).files.add(`${r.project}/${r.file}`);
  }
  return [...groups.values()].map(({ week, platform, files }) => ({ kind: 'guard-sessions', week, platform, sessions: files.size }));
}

export default {
  kind: 'guard-sessions',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return sessionRows(bank, now); },
};
