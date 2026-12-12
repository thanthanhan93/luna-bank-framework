// Curate-run v4 migration: re-files each stored curate-run row of version 3 as v4 when its run dir still exists, with the claims, drafts and accepted items the collector reads from that dir; every other field of the stored row is kept, and a ledger-only run keeps its v3 row. Used by: bin/feature/audit/audit-snapshot.mjs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { curateDir } from '../../entity/cache.mjs';
import { rewriteRows } from '../../entity/audit-history.mjs';
import { RUN_RE } from '../../entity/run.mjs';
import { artifactCounts } from './collect/curate-run.mjs';

/** @param {string} bank @returns {number} rows re-filed as v4 */
export function migrateCurateRunV4(bank) {
  const cache = curateDir(bank);
  return rewriteRows(bank, r => {
    if (r.kind !== 'curate-run' || r.v !== 3 || typeof r.run !== 'string' || !RUN_RE.test(r.run)) return null;
    const dir = join(cache, r.run);
    return existsSync(dir) ? { ...r, v: 4, ...artifactCounts(dir) } : null;
  });
}
