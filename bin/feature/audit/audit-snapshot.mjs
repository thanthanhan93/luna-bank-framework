// `bank audit snapshot [--due] [--bg]`: snapshot of per-machine data into the audit history file, cadence `audit.snapshot_hours` (default 16h; audit spec R6). Row shapes: bin/entity/audit-history.mjs.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { cfg, HOUR_MS } from '../../infra/config.mjs';
import { isBg } from '../../infra/util.mjs';
import { detachBg } from '../../infra/detach.mjs';
import { takeLock, lockToken, releaseLock } from '../../infra/lock.mjs';
import { appendRows, readHistory, lastSnapshotAt, migrateAudit, migrateRoleInvariantKeys, HISTORY_REL } from '../../entity/audit-history.mjs';
import { auditDir, initCacheDir } from '../../entity/cache.mjs';
import { resolveSessionRole } from '../../entity/role-map.mjs';

const isDue = (/** @type {string} */ bank, now = Date.now()) => { const at = lastSnapshotAt(bank); return at === null || now - at >= cfg('audit.snapshot_hours') * HOUR_MS; };

export function removeMeasureRows(/** @type {string} */ bank) {
  const file = join(bank, HISTORY_REL);
  if (!existsSync(file)) return 0;
  const raw = readFileSync(file, 'utf8');
  if (!raw.includes('"measure"')) return 0;
  let removed = 0;
  const keep = [];
  for (const l of raw.split('\n')) {
    if (!l.trim()) continue;
    try {
      const o = JSON.parse(l);
      if (o?.kind === 'measure') { removed++; continue; }
    } catch {}
    keep.push(l);
  }
  if (removed > 0) writeFileSync(file, keep.join('\n') + (keep.length ? '\n' : ''));
  return removed;
}

export async function snapshot(bank = BANK, now = Date.now()) {
  initCacheDir(bank);
  const dir = auditDir(bank);
  if (!takeLock(dir, now)) return { locked: true };
  const token = lockToken(dir);
  try {
    migrateAudit(bank);
    removeMeasureRows(bank);
    migrateRoleInvariantKeys(bank);
    const { migrateCurateRunDays } = await import('./curate-run-day-migrate.mjs');
    migrateCurateRunDays(bank);
    const { migrateCurateRunV4 } = await import('./curate-run-v4-migrate.mjs');
    migrateCurateRunV4(bank);
    const { migrateGrain } = await import('./grain-migrate.mjs');
    const grain = await migrateGrain({ bank, now, history: readHistory(bank) });
    const history = readHistory(bank);
    const { collectRows } = await import('./collect-run.mjs');
    const collected = await collectRows({ bank, now, history });
    const written = appendRows(bank, collected.rows, new Date(now));
    written.push(...appendRows(bank, [{ kind: 'snapshot', ...((grain.failed.length || collected.failed.length) && { partial: true }) }], new Date(now)));
    /** @type {Record<string, number>} */
    const counts = {};
    for (const r of written) counts[r.kind] = (counts[r.kind] || 0) + 1;
    return { counts, failed: [...grain.failed, ...collected.failed.map(f => `${f.id}: ${f.error}`)], regrained: grain.replaced, kept: grain.kept };
  } finally { releaseLock(dir, token); }
}

/** @param {string[]} argv @param {{ bank?: string, spawnFn?: typeof spawn }} [opts] */
export async function auditMain([sub, ...args], { bank = BANK, spawnFn = spawn } = {}) {
  if (sub !== 'snapshot') { console.error('usage: bank.mjs audit snapshot [--due] [--bg] | audit report [--id x] [--all] [--json] [--offline] | audit report --pr <n> [--json]'); return 2; }
  if (isBg()) return 0;
  const due = args.includes('--due'), bg = args.includes('--bg');
  if (!existsSync(bank)) { if (!bg) console.error(`bank: audit: no bank at ${bank}`); return bg ? 0 : 1; }
  if (bg) {
    if (cfg('audit.bg_snapshot') !== 'on') return 0;
    try {
      if ((await resolveSessionRole({ bank, logMiss: false, source: 'audit' })).mode === 'worker') return 0;
      if (!due || isDue(bank)) {
        detachBg(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'audit', 'snapshot', ...(due ? ['--due'] : [])], { spawnFn });
      }
    } catch {}
    return 0;
  }
  if (due && !isDue(bank)) { console.log(`audit snapshot: not due (last ${new Date(/** @type {number} */ (lastSnapshotAt(bank))).toISOString()})`); return 0; }
  try {
    const r = await snapshot(bank);
    if (r.locked) { console.error('bank: audit snapshot: another snapshot holds the lock'); return 1; }
    const total = readHistory(bank).length;
    for (const f of /** @type {string[]} */ (r.failed)) console.error(`bank: audit snapshot: measure skipped: ${f}`);
    for (const [kind, g] of Object.entries(/** @type {Record<string, { weeks: number, removed: number, added: number }>} */ (r.regrained))) console.log(`audit snapshot: regrained ${kind}: ${g.weeks} weeks, ${g.removed} week rows -> ${g.added} day rows`);
    for (const k of /** @type {Array<{ kind: string, week: string, why: string }>} */ (r.kept)) console.error(`bank: audit snapshot: ${k.kind} ${k.week} kept as week rows: ${k.why}`);
    console.log(`audit snapshot: ${Object.entries(/** @type {Record<string, number>} */ (r.counts)).map(([k, n]) => `${k} ${n}`).join(', ') || 'no new rows'} -> ${HISTORY_REL} (${total} rows)`);
    return 0;
  } catch (e) { const err = /** @type {Error} */ (e); console.error(`bank: audit snapshot: ${err.message}`); return 1; }
}
