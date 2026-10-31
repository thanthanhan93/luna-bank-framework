// `bank curate --bg` entry: gate, then a detached self-spawn that runs the driver. Domain module; imports node: builtins, paths.mjs, util.mjs, curate-runs.mjs, curate-bg-run.mjs, curate-lib.mjs.
import { spawn } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { CURATE_CACHE, ROOT, project as cwdProject } from './paths.mjs';
import { isBg, BG_ENV } from './util.mjs';
import { CURATE_AT } from './logs.mjs';
import { gate, releaseLock, lockToken } from './curate-runs.mjs';
import { runBg } from './curate-bg-run.mjs';
import { parseArgs } from './curate-lib.mjs';

const LOCK_ENV = 'BANK_BG_LOCK';
const hhmm = ms => new Date(ms).toTimeString().slice(0, 5);
// One line per gate reason (every reason the gate returns); the reason name leads so callers and tests can match it.
const REASON = {
  'no-claude': () => 'no-claude: the claude CLI is not on PATH',
  'below-threshold': () => `below-threshold: fewer than ${CURATE_AT} settled logs to curate`,
  running: () => 'running: a background run is in progress',
  unreviewed: () => 'unreviewed: a run is waiting for review; run /curate review',
  cooldown: g => `cooldown: a recent run failed (${g.step || 'unknown step'}); retry after ${hhmm(g.until)}`,
  locked: () => 'locked: another background run holds the lock',
};

// Resolves once the child has spawned, or with its spawn error, or after capMs (a slow spawn is not an error).
const spawned = (c, capMs = 200) => new Promise(resolve => {
  const t = setTimeout(() => resolve(null), capMs);
  c.once('spawn', () => { clearTimeout(t); resolve(null); });
  c.once('error', e => { clearTimeout(t); resolve(e); });
});

export async function curateBg(args) {
  const o = parseArgs(args), quiet = o.quiet === true;
  if (o.project === true) {
    console.error('bank: curate --bg: --project: missing value');
    return 2;
  }
  const project = o.project || cwdProject();
  if (!project) {
    if (!quiet) console.error('bank: curate --bg: no project (use --project <p> or run inside a repo)');
    return quiet ? 0 : 2;
  }
  // before the nested guard: the detached child runs with BANK_BG=1. It runs only when it proves it owns bg.lock
  // (token the gating parent passed); any other --bg-run must never run nor release another driver's lock.
  if (o['bg-run'] === true) {
    return process.env[LOCK_ENV] && process.env[LOCK_ENV] === lockToken(CURATE_CACHE) ? await runBg({ project }) : 0;
  }
  if (isBg()) return 0;
  const cacheDir = CURATE_CACHE;
  const g = gate({ project, cacheDir });
  if (!g.ok) {
    if (quiet) return 0;
    console.error(`bank: curate --bg: ${REASON[g.reason](g)}`);
    return 1;
  }
  let err = '', logFd = null;
  try {
    logFd = openSync(join(cacheDir, 'bg.log'), 'a'); // the child's stderr: a failed run leaves a trace
    const c = spawn(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate', '--bg', '--bg-run', '--project', project], { detached: true, stdio: ['ignore', 'ignore', logFd], env: { ...process.env, [BG_ENV]: '1', [LOCK_ENV]: lockToken(cacheDir) || '' } });
    const e = await spawned(c);
    if (e) err = e.message;
    c.unref();
  } catch (e) { err = e.message; } finally { if (logFd !== null) closeSync(logFd); }
  if (err) {
    releaseLock(cacheDir);
    if (!quiet) console.error(`bank: curate --bg: ${err}`);
    return quiet ? 0 : 1;
  }
  return 0;
}
