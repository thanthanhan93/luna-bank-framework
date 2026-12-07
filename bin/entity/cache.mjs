// Cache entity: the one owner of the bank's `.cache` root (rebuildable, self-gitignored) and what lives directly under it.
import { mkdirSync, writeFileSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/** @param {string} bank */
export const cacheRoot = bank => join(bank, '.cache');
/** @param {string} bank */
export const dbPath = bank => join(cacheRoot(bank), 'bank.db');
/** @param {string} bank */
export const curateDir = bank => join(cacheRoot(bank), 'curate');
/** @param {string} bank */
export const auditDir = bank => join(cacheRoot(bank), 'audit');
/** @param {string} bank */
export const opencodeSessionsDir = bank => join(cacheRoot(bank), 'opencode-sessions');
/** @param {string} bank */
export const agySessionsDir = bank => join(cacheRoot(bank), 'agy-sessions');
/** @param {string} bank */
export const toolEventsDir = bank => join(cacheRoot(bank), 'tool-events');
/** @param {string} bank */
export const toolEventsStateDir = bank => join(cacheRoot(bank), 'tool-events-state');
export const BG_LOG_FILE = 'bg.log';
export const RUNS_LOG_FILE = 'runs.jsonl';
export const BG_OFF_FILE = 'bg-off';
export const BG_SKIP_FILE = 'bg-skip.json';

/** @param {string} bank @param {{ ignoreGitignoreError?: boolean }} [opts] */
export function initCacheDir(bank, { ignoreGitignoreError = false } = {}) {
  const root = cacheRoot(bank), ignore = join(root, '.gitignore');
  mkdirSync(root, { recursive: true });
  if (ignoreGitignoreError) { try { writeFileSync(ignore, '*\n'); } catch { } }
  else if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}

/** @param {string} proj @param {string} id */
export const syncKey = (proj, id) => `${proj}/${id}`;
/** @param {string} bank */
export const syncCachePath = bank => join(cacheRoot(bank), 'backlog-sync.json');

/** @param {string} bank */
export function readSyncCache(bank) {
  let out = {};
  const f = syncCachePath(bank);
  try {
    const v = JSON.parse(readFileSync(f, 'utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) out = v;
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`);
  }
  return out;
}

/** @param {string} bank @param {Record<string, any>} obj */
export function writeSyncCache(bank, obj) {
  initCacheDir(bank);
  const path = syncCachePath(bank), tmpPath = `${path}.tmp-${process.pid}`;
  writeFileSync(tmpPath, JSON.stringify(obj, null, 1) + '\n');
  renameSync(tmpPath, path);
}
