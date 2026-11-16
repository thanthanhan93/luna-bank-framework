// `bank audit snapshot [--due] [--bg]`: weekly snapshot of per-machine data into the audit history file (audit spec R6). Row shapes: bin/entity/audit-history.mjs.
// Hot path (SessionStart runs `--due --bg`): static imports are entity/infra only; check.mjs loads lazily inside the snapshot.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, ROOT } from '../infra/roots.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { takeLock, lockToken, releaseLock } from '../infra/lock.mjs';
import { appendRows, readHistory, lastSnapshotAt, migrateAudit, HISTORY_REL } from '../entity/audit-history.mjs';
import { auditDir, ensureCache } from '../entity/cache.mjs';
import { mergedPrs } from '../infra/gh.mjs';

const isDue = (bank, now = Date.now()) => { const at = lastSnapshotAt(bank); return at === null || now - at >= cfg('audit.snapshot_days') * DAY_MS; };

export async function snapshot(bank = BANK, now = Date.now()) {
  ensureCache(bank);
  const dir = auditDir(bank);
  if (!takeLock(dir, now)) return { locked: true };
  const token = lockToken(dir);
  try {
    migrateAudit(bank);
    const history = readHistory(bank);
    const { collectRows } = await import('./audit/collect-run.mjs');
    const collected = await collectRows({ bank, now, history });
    let prs;
    const loadPrs = fields => { if (prs === undefined) prs = mergedPrs(ROOT, fields); if (!prs) throw new Error('gh pr list failed'); return prs; };
    const context = collected.rows.filter(r => r.kind === 'context-size');
    const { measureRows } = await import('./audit-measures.mjs');
    const measures = measureRows({ bank, repo: ROOT, now, prs: loadPrs, contextRows: context });
    measures.failed.push(...collected.failed);
    const rows = [...collected.rows, ...measures.rows];
    const written = appendRows(bank, rows, new Date(now));
    written.push(...appendRows(bank, [{ kind: 'snapshot', ...(measures.failed.length && { partial: true }) }], new Date(now)));
    const counts = {};
    for (const r of written) counts[r.kind] = (counts[r.kind] || 0) + 1;
    return { counts, failed: measures.failed.map(f => `${f.id}: ${f.error}`) };
  } finally { releaseLock(dir, token); }
}

export async function auditMain([sub, ...args]) {
  if (sub !== 'snapshot') { console.error('usage: bank.mjs audit snapshot [--due] [--bg] | audit report [--id x] [--all] [--json] [--offline]'); return 2; }
  const due = args.includes('--due'), bg = args.includes('--bg');
  if (!existsSync(BANK)) { if (!bg) console.error(`bank: audit: no bank at ${BANK}`); return bg ? 0 : 1; }
  if (bg) { // hook path: cheap due check here, the snapshot in a detached child; always exit 0
    try {
      if (!due || isDue(BANK)) {
        const c = spawn(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'audit', 'snapshot', ...(due ? ['--due'] : [])], { detached: true, stdio: 'ignore', env: process.env });
        c.on('error', () => {});
        c.unref();
      }
    } catch {}
    return 0;
  }
  if (due && !isDue(BANK)) { console.log(`audit snapshot: not due (last ${new Date(lastSnapshotAt(BANK)).toISOString()})`); return 0; }
  try {
    const r = await snapshot(BANK);
    if (r.locked) { console.error('bank: audit snapshot: another snapshot holds the lock'); return 1; }
    const total = readHistory(BANK).length;
    for (const f of r.failed) console.error(`bank: audit snapshot: measure skipped: ${f}`);
    console.log(`audit snapshot: ${Object.entries(r.counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'no new rows'} -> ${HISTORY_REL} (${total} rows)`);
    return 0;
  } catch (e) { console.error(`bank: audit snapshot: ${e.message}`); return 1; }
}
