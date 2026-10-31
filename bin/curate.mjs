// Curate dispatcher; commands live in curate-<cmd>.mjs (grep in curate-repo-grep.mjs, inputs in curate-inputs.mjs). Spec: docs/proposals/2026-10-24-curate-role-split.md (decisions 3, 6, 8, 9, 10).
// Loaded from bank.mjs by dynamic import (lazy: hook startup cost). May import leaf modules, never bank.mjs.
// The LLM roles (extractor, writer) only write JSON/notes into the run dir and
// knowledge/; this file is the only writer of backlog, markers and the commit.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { unitHash } from './infra/frontmatter.mjs';
import { BANK } from './infra/roots.mjs';
import { gitBank } from './infra/git.mjs';
import { curateDir } from './entity/cache.mjs';
import { one, readJson } from './infra/util.mjs';
import { prep } from './curate-prep.mjs';
import { validate } from './curate-validate.mjs';
import { verify } from './curate-verify.mjs';
import { apply } from './curate-apply.mjs';
import { commit } from './curate-commit.mjs';
import { repoGrep } from './curate-repo-grep.mjs';
import { curateInputs } from './curate-inputs.mjs';

export {
  pairUnits, unitText, validateBatch,
  reportSlug, reportPath, reportSrc, summaryLines, validateReport,
  appendTodo, outcomeLines,
} from './curate-lib.mjs';
export { unitHash }; // re-exported from infra/frontmatter.mjs for tests

const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/;

// ---- command ----

const parseArgs = a => {
  const o = { _: [] };
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2);
      o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
    } else o._.push(a[i]);
  }
  return o;
};

export async function curateCmd(sub, args) {
  const o = parseArgs(args);
  const git = (...a) => {
    try {
      return gitBank(...a);
    } catch (e) {
      throw new Error(`git ${a.find(x => !x.startsWith('--'))}: ${one(e.stderr || e.message)}`);
    }
  };
  const cacheDir = curateDir(BANK), has = rel => existsSync(join(BANK, rel));
  const ctx = { o, git, has, cacheDir };
  try {
    if (sub === 'prep') return prep(ctx);
    const run = typeof o.run === 'string' ? o.run : '';
    if (!RUN_RE.test(run) || !existsSync(join(cacheDir, run, 'units.json'))) {
      console.error(`bank: curate ${sub}: need --run <id> of an existing run (curate prep)`);
      return 2;
    }
    const R = { run, dir: join(cacheDir, run), ...readJson(join(cacheDir, run, 'units.json')) };
    return await { validate, verify, apply, commit, grep: repoGrep, inputs: curateInputs }[sub](R, ctx);
  } catch (e) {
    console.error(`bank: curate ${sub}: ${e.message}`);
    return 1;
  }
}
