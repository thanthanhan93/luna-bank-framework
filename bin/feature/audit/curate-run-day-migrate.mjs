// Curate-run day migration: files every stored curate-run and curate-end row under the day its run ended, from the run ledger; a run the ledger lacks keeps the row's day, else the day its id says it started, else the day of the row's write. A run resumed on a later day moves its earlier rows with it. Used by: bin/feature/audit/audit-snapshot.mjs.
import { curateDir } from '../../entity/cache.mjs';
import { rewriteRows } from '../../entity/audit-history.mjs';
import { dayOf, weekOfDay } from '../../entity/period.mjs';
import { readRunEnds, runEndDay } from '../../entity/run-state.mjs';
import { runDate } from '../../entity/run.mjs';

const KINDS = new Set(['curate-run', 'curate-end']);

/** @param {string} bank @returns {number} rows moved to another day or given one */
export function migrateCurateRunDays(bank) {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const endsByRun = new Map();
  for (const e of readRunEnds(curateDir(bank))) if (typeof e?.run === 'string') endsByRun.set(e.run, [...(endsByRun.get(e.run) ?? []), e]);
  return rewriteRows(bank, r => {
    if (!KINDS.has(r.kind) || typeof r.run !== 'string') return null;
    const start = runDate(r.run), written = Date.parse(r.at);
    const day = runEndDay(endsByRun.get(r.run) ?? []) ?? r.day ?? (start ? dayOf(start.getTime()) : null) ?? (Number.isFinite(written) ? dayOf(written) : null);
    if (!day || (day === r.day && weekOfDay(day) === r.week)) return null;
    return { ...r, week: weekOfDay(day), day };
  });
}
