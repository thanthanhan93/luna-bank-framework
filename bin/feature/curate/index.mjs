// Curate dispatcher; commands live in <cmd>.mjs beside it (grep in repo-grep.mjs, inputs in inputs.mjs). Spec: docs/proposals/2026-10-24-curate-role-split.md (decisions 3, 6, 8, 9, 10).
// Loaded from bank.mjs by dynamic import (lazy: hook startup cost). May import leaf modules, never bank.mjs.
// The LLM roles (extractor, writer) only write JSON/notes into the run dir and
// knowledge/; this file is the only writer of backlog, markers and the commit.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { gitBank } from '../../infra/git.mjs';
import { runDir, runExists, readUnits } from '../../entity/run.mjs';
import { runState, statusUnreadable, STATES } from '../../entity/run-state.mjs';
import { one } from '../../infra/util.mjs';
import { prep } from './prep.mjs';
import { validate } from './validate.mjs';
import { verify } from './verify.mjs';
import { repair } from './repair.mjs';
import { apply, recoverApply } from './apply.mjs';
import { commit } from './commit.mjs';
import { repoGrep } from './repo-grep.mjs';
import { curateInputs } from './inputs.mjs';

export { pairUnits, unitText } from './sections.mjs';
export { validateBatch, validateReport } from './schema.mjs';
export {
  reportSlug, reportPath, reportSrc, summaryLines,
  appendTodo, outcomeLines,
} from './reports.mjs';

// ---- command ----

// Every curate option takes one value: a repeated option is reported in `dup`, never merged or last-wins.
const parseArgs = a => {
  const o = { _: [] }, dup = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2);
      const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
      if (Object.hasOwn(o, k)) dup.push(k); else o[k] = v;
    } else o._.push(a[i]);
  }
  return { o, dup };
};

export async function curateCmd(sub, args) {
  const { o, dup } = parseArgs(args);
  if (dup.length) { console.error(`bank: curate ${sub}: --${dup[0]} given more than once; pass it once`); return 2; }
  const git = (...a) => {
    try {
      return gitBank(...a);
    } catch (e) {
      throw new Error(`git ${a.find(x => !x.startsWith('--'))}: ${one(e.stderr || e.message)}`);
    }
  };
  const has = rel => existsSync(join(BANK, rel));
  const ctx = { o, git, has };
  try {
    if (sub === 'prep') return prep(ctx);
    if (sub === 'drive') return await (await import('./drive.mjs')).drive(o); // cold, lazy
    if (sub === 'ready') return (await import('./drive.mjs')).ready(); // cold, lazy
    if (sub === 'runs') return (await import('./drive.mjs')).runs(Number(o._[0]) > 0 ? Number(o._[0]) : 10); // cold, lazy
    if (sub === 'status') return await (await import('./drive.mjs')).status(o._[0], o.wait === true, { why: o.why === true });
    if (sub === '--drive-run') return await (await import('./drive.mjs')).driveRun(o);
    const run = typeof o.run === 'string' ? o.run : '';
    if (!runExists(BANK, run)) {
      console.error(`bank: curate ${sub}: need --run <id> of an existing run (curate prep)`);
      return 2;
    }
    const R = { run, dir: runDir(BANK, run), ...readUnits(BANK, run) };
    if (sub === 'apply' || sub === 'commit') {
      // a run the driver wrote a status for is promoted or committed only once ready (a manual run without status.json is the user's own)
      if (statusUnreadable(R.dir)) {
        console.error(`bank: curate ${sub}: run ${run} has an unreadable status.json, state unknown`);
        return 1;
      }
      const state = runState(R.dir);
      if (state && state !== STATES.ready && !(sub === 'commit' && state === STATES.reviewed)) {
        console.error(`bank: curate ${sub}: run ${run} is ${state}, not ready`);
        return 1;
      }
      recoverApply(R);
    }
    return await { validate, verify, repair, apply, commit, grep: repoGrep, inputs: curateInputs }[sub](R, ctx);
  } catch (e) {
    console.error(`bank: curate ${sub}: ${e.message}`);
    return 1;
  }
}
