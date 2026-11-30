// Collector for kind `curate-role`: one row per roles.jsonl call of a run dir (role, attempt, model, effort, cost, duration).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJsonLines } from '../../../infra/util.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import { RUN_RE, runDate, runFiles } from '../../../entity/run.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';

/**
 * @param {string} bank
 * @param {number | Date} now
 */
function curateRoleRows(bank, now) {
  const week = new Date(now);
  const out = [];
  /** @type {string[]} */
  let names = [];
  try { names = readdirSync(curateDir(bank)).filter(n => RUN_RE.test(n)); } catch {}
  for (const run of names) {
    const f = runFiles(join(curateDir(bank), run)).roles;
    if (!existsSync(f)) continue;
    const w = isoWeek(runDate(run) ?? week);
    for (const r of parseJsonLines(readFileSync(f, 'utf8'), f)) {
      if (r?.role && Number.isFinite(r.attempt)) out.push({ kind: 'curate-role', week: w, run, role: r.role, attempt: r.attempt, step: r.step ?? null, model: r.model ?? null, effort: r.effort ?? null, ok: Boolean(r.ok), costUsd: Number.isFinite(r.costUsd) ? r.costUsd : null, durationMs: Number.isFinite(r.durationMs) ? r.durationMs : null });
    }
  }
  return out;
}

export default {
  kind: 'curate-role',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return curateRoleRows(bank, now); },
};
