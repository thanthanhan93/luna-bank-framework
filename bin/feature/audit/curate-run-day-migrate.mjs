// Curate-run day migration: gives each stored curate-run row without a `day` the day its run ended, from the run ledger (a run the ledger lacks keeps the day its id says it started, an undated id the day of the row's write). Used by: bin/feature/audit/audit-snapshot.mjs.
import { curateDir } from '../../entity/cache.mjs';
import { rewriteRows } from '../../entity/audit-history.mjs';
import { dayOf, weekOfDay } from '../../entity/period.mjs';
import { readRunEnds, runDay } from '../../entity/run-state.mjs';

/** @param {string} bank @returns {number} rows given a day */
export function migrateCurateRunDays(bank) {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const endsByRun = new Map();
  for (const e of readRunEnds(curateDir(bank))) if (typeof e?.run === 'string') endsByRun.set(e.run, [...(endsByRun.get(e.run) ?? []), e]);
  return rewriteRows(bank, r => {
    if (r.kind !== 'curate-run' || r.day !== undefined || typeof r.run !== 'string') return null;
    const written = Date.parse(r.at);
    const day = runDay(r.run, endsByRun.get(r.run) ?? []) ?? (Number.isFinite(written) ? dayOf(written) : null);
    return day ? { ...r, week: weekOfDay(day), day } : null;
  });
}
