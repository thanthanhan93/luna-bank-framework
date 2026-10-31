// Neutral helpers: JSON file IO and text normalisation. Leaf module (node: builtins only). Used by: bin/curate-lib.mjs, bin/curate-{prep,validate,verify,todos,apply,commit}.mjs, bin/curate.mjs, bin/testkit.mjs, bin/map.test.mjs, bin/curate-*.test.mjs, eval/curate-pilot/{run,report}.mjs, eval/curate-roles/cases.mjs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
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
