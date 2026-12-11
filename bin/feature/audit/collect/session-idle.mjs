// Collector for kind `session-idle`: one row per session and agent in an ended week (scan: bin/feature/audit/audit-session-telemetry.mjs).
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { claudeSessionRecorded } from '../../../entity/audit-history.mjs';

/** @param {Array<Record<string, any>>} scanned @param {Array<Record<string, any>>} history */
export const freshRows = (scanned, history) => {
  const written = new Set(history.filter(r => r.kind === 'session-idle').map(r => r.key ?? KIND_TABLE['session-idle'].key(r)));
  return scanned.filter(r => !written.has(KIND_TABLE['session-idle'].key(r)));
};

export default {
  kind: 'session-idle',
  /** @param {{ bank?: string, now?: number, history?: Array<Record<string, any>> }} [opts] */
  async collect({ bank, now, history = [] } = {}) {
    const { scanTelemetry } = await import('../audit-session-telemetry.mjs');
    return freshRows(scanTelemetry({ bank, now, skipSession: claudeSessionRecorded(history, 'session-idle') }).idleRows, history);
  },
};
