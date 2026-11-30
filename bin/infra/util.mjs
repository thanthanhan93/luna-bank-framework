// Neutral helpers: JSON file IO and text normalisation. Leaf module (node: builtins only). Used by: bin/entity/{ledger,rule,run,skill}.mjs, bin/feature/curate/ (all but prep.mjs), bin/map.test.mjs, eval/ab/curate-roles/cases.mjs.
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** @param {unknown} s */
export const one = s => String(s).replace(/\s+/g, ' ').trim();
/** @param {unknown} s */
export const isUrlSource = s => /^(\w+:\/\/|www\.)/i.test(String(s).trim());
/** @param {string | URL} f */
export const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
/** @param {string | URL} f */
export const tryJson = f => {
  try { return readJson(f); }
  catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') console.error(`bank: ${f}: ${err?.message}`);
    return null;
  }
};
/** @param {string} text @param {string} label @param {(m: string) => void} [warn] */
export function parseJsonLines(text, label, warn = m => console.error(`bank: ${m}`)) {
  const out = [];
  let bad = 0;
  for (const l of text.split('\n')) {
    const s = l.trim();
    if (!s) continue;
    try { out.push(JSON.parse(s)); } catch { bad++; }
  }
  if (bad) warn(`${label}: ${bad} malformed line(s) skipped`);
  return out;
}
/** @param {string} f @param {unknown} o */
export const writeJson = (f, o) => {
  mkdirSync(join(f, '..'), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(o, null, 1) + '\n');
    renameSync(tmp, f);
  } catch (e) { rmSync(tmp, { force: true }); throw e; }
};

export const BG_ENV = 'BANK_BG';
export const isBg = (env = process.env) => env[BG_ENV] === '1';
export const bgEnv = (env = process.env) => ({ ...env, [BG_ENV]: '1' });
