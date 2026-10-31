// Cache entity: the one owner of the bank's `.cache` root (rebuildable, self-gitignored) and what lives directly under it.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const cacheRoot = bank => join(bank, '.cache');
export const dbPath = bank => join(cacheRoot(bank), 'bank.db');
export const curateDir = bank => join(cacheRoot(bank), 'curate');

// mkdir the cache and self-ignore it ('*\n'). mkdir errors always throw.
// Default: write the .gitignore only when missing; its errors throw (curate prep).
// swallow: overwrite the .gitignore and ignore a write failure (search opens the db next and reports an unwritable cache itself).
export function ensureCache(bank, { swallow = false } = {}) {
  const root = cacheRoot(bank), ignore = join(root, '.gitignore');
  mkdirSync(root, { recursive: true });
  if (swallow) { try { writeFileSync(ignore, '*\n'); } catch { /* checked by the caller */ } }
  else if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}
