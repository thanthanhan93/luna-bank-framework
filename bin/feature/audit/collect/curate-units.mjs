// Collector for kind `curate-units`: one row per run dir with units.json (units and budget per run).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tryJson } from '../../../infra/util.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import { RUN_RE, runDate, runFiles } from '../../../entity/run.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';

/**
 * @param {string} bank
 * @param {number | Date} now
 */
function curateUnitsRows(bank, now) {
  const out = [];
  /** @type {string[]} */
  let names = [];
  try { names = readdirSync(curateDir(bank)).filter(n => RUN_RE.test(n)); } catch {}
  for (const run of names) {
    const u = tryJson(runFiles(join(curateDir(bank), run)).units);
    if (!u || typeof u !== 'object') continue;
    out.push({
      kind: 'curate-units',
      week: isoWeek(runDate(run) ?? new Date(now)),
      run,
      project: u.project ?? null,
      budget: Number.isFinite(u.budget) ? u.budget : null,
      units: Array.isArray(u.units) ? u.units.length : null,
      batches: Array.isArray(u.batches) ? u.batches.length : null,
    });
  }
  return out;
}

export default {
  kind: 'curate-units',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return curateUnitsRows(bank, now); },
};
