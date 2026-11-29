// Cache entity: the one owner of the bank's `.cache` root (rebuildable, self-gitignored) and what lives directly under it.
import { mkdirSync, writeFileSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export const cacheRoot = bank => join(bank, '.cache');
export const dbPath = bank => join(cacheRoot(bank), 'bank.db');
export const curateDir = bank => join(cacheRoot(bank), 'curate');
export const auditDir = bank => join(cacheRoot(bank), 'audit');
export const opencodeSessionsDir = bank => join(cacheRoot(bank), 'opencode-sessions');
export const agySessionsDir = bank => join(cacheRoot(bank), 'agy-sessions');
export const BG_LOG_FILE = 'bg.log';
export const RUNS_LOG_FILE = 'runs.jsonl';
export const BG_OFF_FILE = 'bg-off';
export const BG_SKIP_FILE = 'bg-skip.json';

export function initCacheDir(bank, { ignoreGitignoreError = false } = {}) {
  const root = cacheRoot(bank), ignore = join(root, '.gitignore');
  mkdirSync(root, { recursive: true });
  if (ignoreGitignoreError) { try { writeFileSync(ignore, '*\n'); } catch { } }
  else if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}

export const syncKey = (proj, id) => `${proj}/${id}`;
export const syncCachePath = bank => join(cacheRoot(bank), 'backlog-sync.json');

export function readSyncCache(bank) {
  let out = {};
  const f = syncCachePath(bank);
  try {
    const v = JSON.parse(readFileSync(f, 'utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) out = v;
  } catch (e) {
    if (e?.code !== 'ENOENT') console.error(`bank: ${f}: ${e.message}`);
  }
  return out;
}

export function writeSyncCache(bank, obj) {
  initCacheDir(bank);
  const path = syncCachePath(bank), tmpPath = `${path}.tmp-${process.pid}`;
  writeFileSync(tmpPath, JSON.stringify(obj, null, 1) + '\n');
  renameSync(tmpPath, path);
}
