// Cost ledger, one owner: bank:.cache/cost/ (ledger.jsonl, seen.json, ingest.lock, dashboard.html), row generations, compaction.
// Domain module; imports node: builtins, paths.mjs, util.mjs. Importers: bin/cost-ingest.mjs, bin/cost-report.mjs, bin/cmd/cost.mjs.
// Every row carries `src` (its source: a transcript path, `run:<id>`, `9router:<day>`) and `gen` (ingest time, ms).
// A re-parsed source appends a new generation; readers keep only the latest generation per src, so rows whose key moved or vanished drop out.
import { existsSync, readFileSync, appendFileSync, writeFileSync, renameSync, statSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, ensureCacheIgnored } from './paths.mjs';
import { readJson, writeJson, dirLock, dirUnlock } from './util.mjs';

export const COMPACT_AT = 20 * 1024 * 1024, LOCK_STALE_MS = 10 * 60e3;
export const costDir = (bank = BANK) => join(bank, '.cache', 'cost');
export const ledgerFile = (bank = BANK) => join(costDir(bank), 'ledger.jsonl');
export const dashboardFile = (bank = BANK) => join(costDir(bank), 'dashboard.html');
const seenFile = bank => join(costDir(bank), 'seen.json');
const lockDir = bank => join(costDir(bank), 'ingest.lock');
export const ensureCostDir = bank => { ensureCacheIgnored(bank); mkdirSync(costDir(bank), { recursive: true }); };

const parse = t => t.split('\n').flatMap(l => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
const latest = rows => {
  const top = new Map();
  for (const r of rows) if (!(top.get(r.src) >= r.gen)) top.set(r.src, r.gen);
  return rows.filter(r => r.gen === top.get(r.src));
};

export function readLedger(bank = BANK) {
  let t; try { t = readFileSync(ledgerFile(bank), 'utf8'); } catch { return []; }
  return latest(parse(t));
}

// Appends one generation of rows per source: {src: [row, ...]}; a source with [] appends a tombstone so its old rows drop out.
export function appendGen(bank, bySrc, gen = Date.now()) {
  ensureCostDir(bank);
  const out = [];
  for (const [src, rows] of Object.entries(bySrc)) {
    if (!rows.length) out.push({ k: 'none', src, gen });
    for (const r of rows) out.push({ ...r, src, gen });
  }
  if (out.length) appendFileSync(ledgerFile(bank), out.map(r => JSON.stringify(r)).join('\n') + '\n');
}

// Rewrites the ledger with the latest generation per source only, when it passed `at` bytes. Caller holds the ingest lock.
export function compact(bank = BANK, at = COMPACT_AT) {
  const f = ledgerFile(bank);
  if (!existsSync(f) || statSync(f).size < at) return false;
  const rows = readLedger(bank), tmp = f + '.tmp';
  writeFileSync(tmp, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  renameSync(tmp, f);
  return true;
}

export function readSeen(bank = BANK) {
  try { const s = readJson(seenFile(bank)); return { v: s.v ?? 0, files: s.files || {}, runs: s.runs || {}, routerDay: s.routerDay || '' }; } catch { return { v: 0, files: {}, runs: {}, routerDay: '' }; }
}
export const writeSeen = (bank, s) => writeJson(seenFile(bank), s);

// Runs fn under the ingest lock; returns {skipped: true} when another ingest holds it.
export async function withIngestLock(bank, fn) {
  ensureCostDir(bank);
  if (!dirLock(lockDir(bank), LOCK_STALE_MS)) return { skipped: true };
  try { return await fn(); } finally { dirUnlock(lockDir(bank)); }
}
