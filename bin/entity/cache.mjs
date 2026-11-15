// Cache entity: the one owner of the bank's `.cache` root (rebuildable, self-gitignored) and what lives directly under it.
import { mkdirSync, writeFileSync, existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const cacheRoot = bank => join(bank, '.cache');
export const dbPath = bank => join(cacheRoot(bank), 'bank.db');
export const curateDir = bank => join(cacheRoot(bank), 'curate');
export const auditDir = bank => join(cacheRoot(bank), 'audit'); // the audit snapshot lock (bg.lock) lives here
export const BG_LOG_FILE = 'bg.log'; // in curateDir: the bg driver child's stderr
export const RUNS_LOG_FILE = 'runs.jsonl'; // in curateDir: one line per run end (the ledger), appended by the driver, read by the gate's spend cap and `curate runs`
export const BG_OFF_FILE = 'bg-off'; // in curateDir: present = background curate is switched off (`bank curate-bg --off`); `--on` removes it
export const BG_SKIP_FILE = 'bg-skip.json'; // in curateDir: {project, reason, at}; written by curate/bg.mjs, read by context works

// mkdir the cache and self-ignore it ('*\n'). mkdir errors always throw.
// Default: write the .gitignore only when missing; its errors throw (curate prep).
// swallow: overwrite the .gitignore and ignore a write failure (search opens the db next and reports an unwritable cache itself).
export function ensureCache(bank, { swallow = false } = {}) {
  const root = cacheRoot(bank), ignore = join(root, '.gitignore');
  mkdirSync(root, { recursive: true });
  if (swallow) { try { writeFileSync(ignore, '*\n'); } catch { /* checked by the caller */ } }
  else if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}

export const syncFailPath = bank => join(cacheRoot(bank), 'sync-fail'); // one line: why the last sync did not reach the remote; absent after a sync that did
export const readSyncFail = bank => { try { return readFileSync(syncFailPath(bank), 'utf8').split('\n')[0].trim(); } catch { return ''; } };
export function writeSyncFail(bank, reason) {
  ensureCache(bank);
  const path = syncFailPath(bank), tmpPath = `${path}.tmp-${process.pid}`;
  writeFileSync(tmpPath, `${reason.replace(/\s+/g, ' ').trim()}\n`);
  renameSync(tmpPath, path);
}
export const clearSyncFail = bank => rmSync(syncFailPath(bank), { force: true });

export const syncKey = (proj, id) => `${proj}/${id}`; // the one owner of the sync cache key
// Backlog sync cache: `{ "<proj>/<id>": { pr, prState, base, at, ghOk } }`, written by `backlog sync` only.
export const syncCachePath = bank => join(cacheRoot(bank), 'backlog-sync.json');

// {} for a missing, unreadable, corrupt or non-object file: the cache is rebuildable, a reader never fails on it.
export function readSyncCache(bank) {
  let out = {};
  try {
    const v = JSON.parse(readFileSync(syncCachePath(bank), 'utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) out = v;
  } catch { /* fall back to {} */ }
  return out;
}

// Atomic: write a temp file, rename over the target. Write errors throw.
export function writeSyncCache(bank, obj) {
  ensureCache(bank);
  const path = syncCachePath(bank), tmpPath = `${path}.tmp-${process.pid}`;
  writeFileSync(tmpPath, JSON.stringify(obj, null, 1) + '\n');
  renameSync(tmpPath, path);
}
