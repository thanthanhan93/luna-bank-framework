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
// Env for a background-curate child: the parent env plus the guard flag.
export const bgEnv = (env = process.env) => ({ ...env, [BG_ENV]: '1' });
// Wraps a command's run so it exits 0 without running inside a background-curate child.
export const noopInBg = run => (...a) => isBg() ? 0 : run(...a);
