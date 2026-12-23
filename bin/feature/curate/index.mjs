// Curate dispatcher; commands live in <cmd>.mjs beside it (inputs in inputs.mjs). Spec: docs/proposals/2026-10-24-curate-role-split.md (decisions 3, 6, 8, 9, 10).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { gitBank } from '../../infra/git.mjs';
import { runDir, runExists, readUnits, runFiles } from '../../entity/run.mjs';
import { runState, statusUnreadable, STATES } from '../../entity/run-state.mjs';
import { one, readJson } from '../../infra/util.mjs';
import { prep } from './prep.mjs';
import { validate } from './validate.mjs';
import { verify } from './verify.mjs';
import { repair } from './repair.mjs';
import { apply, recoverApply } from './apply.mjs';
import { commit } from './commit.mjs';
import { curateInputs } from './inputs.mjs';
import { failedAtCommit } from './driver.mjs';

export { pairUnits, unitText } from '../../infra/sections.mjs';
export {
  appendTodo, outcomeLines,
} from './reports.mjs';


/** @param {string} dir */
function hasNonSkipDrafts(dir) {
  const f = runFiles(dir).drafts;
  if (!existsSync(f)) return false;
  try {
    const d = readJson(f);
    return !Array.isArray(d) || d.some(e => !e?.skip);
  } catch {
    return true;
  }
}

/** @param {string[]} a */
const parseArgs = a => {
  /** @type {{ _: string[], [k: string]: unknown }} */
  const o = { _: [] };
  /** @type {string[]} */
  const dup = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2);
      const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
      if (Object.hasOwn(o, k)) dup.push(k); else o[k] = v;
    } else o._.push(a[i]);
  }
  return { o, dup };
};

/**
 * @param {string} sub
 * @param {string[]} args
 */
export async function curateCmd(sub, args) {
  const { o, dup } = parseArgs(args);
  if (dup.length) { console.error(`bank: curate ${sub}: --${dup[0]} given more than once; pass it once`); return 2; }
  /** @param {string[]} a */
  const git = (...a) => {
    try {
      return gitBank(...a);
    } catch (e) {
      const err = /** @type {{ stderr?: string, message?: string }} */ (e);
      throw new Error(`git ${a.find(x => !x.startsWith('--'))}: ${one(err.stderr || err.message)}`);
    }
  };
  /** @param {string} rel */
  const has = rel => existsSync(join(BANK, rel));
  const ctx = { o, git, has };
  try {
    if (sub === 'prep') return prep(ctx);
    if (sub === 'drive') return await (await import('./drive.mjs')).drive(o);
    if (sub === 'ready') return (await import('./drive.mjs')).ready();
    if (sub === 'runs') return (await import('./drive.mjs')).runs(Number(o._[0]) > 0 ? Number(o._[0]) : undefined);
    if (sub === 'status') return await (await import('./drive.mjs')).status(o._[0], o.wait === true, { why: o.why === true });
    if (sub === '--drive-run') return await (await import('./drive.mjs')).driveRun(o);
    const run = typeof o.run === 'string' ? o.run : '';
    if (!runExists(BANK, run)) {
      console.error(`bank: curate ${sub}: need --run <id> of an existing run (curate prep)`);
      return 2;
    }
    const R = { run, dir: runDir(BANK, run), ...readUnits(BANK, run) };
    if (sub === 'apply' || sub === 'commit') {
      if (statusUnreadable(R.dir)) {
        console.error(`bank: curate ${sub}: run ${run} has an unreadable status.json, state unknown`);
        return 1;
      }
      const state = runState(R.dir);
      const emptyDrafts = !hasNonSkipDrafts(R.dir);
      const emptyRunning = state === STATES.running && existsSync(runFiles(R.dir).summary) && emptyDrafts;
      const failedCommit = failedAtCommit(R.dir);
      const allowed = sub === 'apply'
        ? state === STATES.ready || (emptyRunning && o.yes === 'none') || (failedCommit && o.yes === 'none' && emptyDrafts)
        : state === STATES.ready || state === STATES.reviewed || emptyRunning || (failedCommit && emptyDrafts);
      if (!allowed) {
        console.error(`bank: curate ${sub}: run ${run} is ${state ?? 'without status.json'}, not ready`);
        return 1;
      }
      recoverApply(R);
    }
    /** @type {Record<string, (R: any, ctx: any) => unknown>} */
    const handlers = { validate, verify, repair, apply, commit, inputs: curateInputs };
    return await handlers[sub](R, ctx);
  } catch (e) {
    const err = /** @type {Error} */ (e);
    console.error(`bank: curate ${sub}: ${err.message}`);
    return 1;
  }
}
