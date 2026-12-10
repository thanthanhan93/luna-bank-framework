// Infra: stat stamp, one string that changes when a file under the given roots is added, removed, resized or rewritten. Used by: audit forever cache.
import { lstatSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

/** @param {string[]} roots */
export function statStamp(roots) {
  const h = createHash('sha1');
  /** @param {string} p */
  const visit = p => {
    let st;
    try { st = lstatSync(p); } catch (e) { h.update(`${p}\0${/** @type {NodeJS.ErrnoException} */ (e).code}\n`); return; }
    h.update(`${p}\0${st.mtimeMs}\0${st.size}\0${st.ino}\n`);
    if (!st.isDirectory()) return;
    for (const n of readdirSync(p).sort()) visit(join(p, n));
  };
  for (const r of roots) visit(r);
  return h.digest('hex');
}
