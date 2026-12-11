// Collector for kind `curate-end` (row shape: bin/entity/audit-kinds.mjs): one row per line of the curate run ledger runs.jsonl, filed under the day its run's newest line ended.
import { weekOfDay } from '../../../entity/period.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import { readRunEnds, runEndDay } from '../../../entity/run-state.mjs';

const FIELDS = ['project', 'state', 'step', 'class', 'costUsd', 'costUnknown', 'durationMs', 'manual'];

/** @param {string} bank */
function endRows(bank) {
  const ends = readRunEnds(curateDir(bank)).filter(e => typeof e?.run === 'string' && typeof e.state === 'string' && Number.isFinite(e.at));
  /** @type {Map<string, typeof ends>} */
  const byRun = new Map();
  for (const e of ends) byRun.set(e.run, [...(byRun.get(e.run) ?? []), e]);
  return ends.map(e => {
    const day = /** @type {string} */ (runEndDay(byRun.get(e.run) ?? []));
    return { kind: 'curate-end', week: weekOfDay(day), day, run: e.run, endedAt: e.at, ...Object.fromEntries(FIELDS.filter(f => e[f] !== undefined).map(f => [f, e[f]])) };
  });
}

export default {
  kind: 'curate-end',
  /** @param {{ bank: string }} ctx */
  collect({ bank }) { return endRows(bank); },
};
