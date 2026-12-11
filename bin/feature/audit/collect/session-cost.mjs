// Collector for kind `session-cost`: one row per session and agent in an ended week (scan: bin/feature/audit/audit-session-cost.mjs, loaded lazily).
import { claudeSessionRecorded } from '../../../entity/audit-history.mjs';
/** @typedef {{ kind?: string, platform?: string, session?: string, agent?: string | null }} SessionCostKey */

/** @param {SessionCostKey} r */
const id = r => `${r.platform}|${r.session}|${r.platform === 'opencode' || r.platform === 'agy' ? '' : r.agent}`;

/**
 * @param {Array<Record<string, any>>} scanned
 * @param {SessionCostKey[]} history
 * @returns {Array<Record<string, any>>}
 */
export const freshRows = (scanned, history) => {
  const written = new Set(history.filter(r => r.kind === 'session-cost').map(id));
  return scanned.filter(r => !written.has(id(r)));
};

export default {
  kind: 'session-cost',
  /** @param {{ bank?: string, now?: number, history?: Array<{ kind?: string, platform?: string, session?: string, agent?: string }> }} [opts] */
  async collect({ bank, now, history = [] } = {}) {
    const { sessionCostRows } = await import('../audit-session-cost.mjs');
    return freshRows((await sessionCostRows({ bank, now, skipSession: claudeSessionRecorded(history, 'session-cost') })).rows, history);
  },
};
