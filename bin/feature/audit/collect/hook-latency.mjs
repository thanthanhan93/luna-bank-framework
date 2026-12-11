// Collector for kind `hook-latency`: one row per platform, session and hookEvent in an ended week: Claude transcripts and opencode/agy latency signals (scan: bin/feature/audit/audit-session-telemetry.mjs).
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { claudeSessionRecorded } from '../../../entity/audit-history.mjs';

/** @param {Array<Record<string, any>>} scanned @param {Array<Record<string, any>>} history */
export const freshRows = (scanned, history) => {
  const written = new Set(history.filter(r => r.kind === 'hook-latency').map(r => r.key ?? KIND_TABLE['hook-latency'].key(r)));
  return scanned.filter(r => !written.has(KIND_TABLE['hook-latency'].key(r)));
};

export default {
  kind: 'hook-latency',
  /** @param {{ bank?: string, now?: number, history?: Array<Record<string, any>> }} [opts] */
  async collect({ bank, now, history = [] } = {}) {
    const { scanTelemetry } = await import('../audit-session-telemetry.mjs');
    return freshRows(scanTelemetry({ bank, now, skipSession: claudeSessionRecorded(history, 'hook-latency') }).hookRows, history);
  },
};
