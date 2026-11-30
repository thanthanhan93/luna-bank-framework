// Collector for kind `curate-end` (row shape: bin/entity/audit-kinds.mjs): one row per line of the curate run ledger runs.jsonl.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import { readRunEnds } from '../../../entity/run-state.mjs';

const FIELDS = ['project', 'state', 'step', 'class', 'costUsd', 'costUnknown', 'durationMs', 'manual'];

/** @param {string} bank */
const endRows = bank => readRunEnds(curateDir(bank))
  .filter(e => typeof e?.run === 'string' && typeof e.state === 'string' && Number.isFinite(e.at))
  .map(e => ({ kind: 'curate-end', week: isoWeek(new Date(e.at)), run: e.run, endedAt: e.at, ...Object.fromEntries(FIELDS.filter(f => e[f] !== undefined).map(f => [f, e[f]])) }));

export default {
  kind: 'curate-end',
  /** @param {{ bank: string }} ctx */
  collect({ bank }) { return endRows(bank); },
};
