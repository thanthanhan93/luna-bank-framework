// Neutral helpers: JSON file IO, text normalisation and the directory lock. Leaf module (node: builtins only). Used by: bin/curate-lib.mjs, bin/curate-{prep,validate,verify,todos,apply,commit}.mjs, bin/curate.mjs, bin/testkit.mjs, bin/map.test.mjs, bin/curate-*.test.mjs, eval/curate-pilot/{run,report}.mjs, eval/curate-roles/cases.mjs.
import { readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const one = s => String(s).replace(/\s+/g, ' ').trim();
export const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
export const writeJson = (f, o) => {
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, JSON.stringify(o, null, 1) + '\n');
};

// BANK_BG guard owner: background-curate child processes set this so hooks no-op.
export const BG_ENV = 'BANK_BG';
export const isBg = (env = process.env) => env[BG_ENV] === '1';

// Directory lock, one owner: non-recursive mkdir is atomic, the second taker gets EEXIST. A lock older than staleMs (crashed holder) is removed and retaken once.
// Two takers reclaiming one stale lock at the same moment can both win; callers keep their work safe to repeat.
export function dirLock(lock, staleMs, now = Date.now()) {
  mkdirSync(join(lock, '..'), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { mkdirSync(lock); return true; } catch (e) { if (e.code !== 'EEXIST') return false; }
    let age; try { age = now - statSync(lock).mtimeMs; } catch { continue; }
    if (age <= staleMs) return false;
    rmSync(lock, { recursive: true, force: true });
  }
  return false;
}
export const dirUnlock = lock => rmSync(lock, { recursive: true, force: true });
