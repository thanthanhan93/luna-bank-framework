// `bank curate --bg` entry: gate, then a detached self-spawn that runs the driver. Domain module; imports node: builtins, paths.mjs, util.mjs, curate-runs.mjs, curate-bg-run.mjs.
import { spawn } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { CURATE_CACHE, ROOT, project as cwdProject } from './paths.mjs';
import { isBg, BG_ENV } from './util.mjs';
import { gate, releaseLock, lockToken } from './curate-runs.mjs';
import { runBg } from './curate-bg-run.mjs';

const LOCK_ENV = 'BANK_BG_LOCK';
const hhmm = ms => new Date(ms).toTimeString().slice(0, 5);
const REASON = {
  unreviewed: () => 'a run is waiting for review; run /curate review',
  cooldown: g => `a recent run failed (${g.step || 'unknown step'}); retry after ${hhmm(g.until)}`,
};

export async function curateBg(args) {
  const quiet = args.includes('--quiet'), pi = args.indexOf('--project');
  const project = (pi >= 0 && args[pi + 1]) || cwdProject();
  if (!project) {
    if (!quiet) console.error('bank: curate --bg: no project (use --project <p> or run inside a repo)');
    return quiet ? 0 : 2;
  }
  // before the nested guard: the detached child runs with BANK_BG=1. It runs only when it proves it owns bg.lock
  // (token the gating parent passed); any other --bg-run must never run nor release another driver's lock.
  if (args.includes('--bg-run')) {
    return process.env[LOCK_ENV] && process.env[LOCK_ENV] === lockToken(CURATE_CACHE) ? await runBg({ project }) : 0;
  }
  if (isBg()) return 0;
  const cacheDir = CURATE_CACHE;
  const g = gate({ project, cacheDir });
  if (!g.ok) {
    if (quiet) return 0;
    console.error(`bank: curate --bg: ${REASON[g.reason]?.(g) || g.reason}`);
    return 1;
  }
  let err = '', logFd = null;
  try {
    logFd = openSync(join(cacheDir, 'bg.log'), 'a'); // the child's stderr: a failed run leaves a trace
    const c = spawn(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate', '--bg', '--bg-run', '--project', project], { detached: true, stdio: ['ignore', 'ignore', logFd], env: { ...process.env, [BG_ENV]: '1', [LOCK_ENV]: lockToken(cacheDir) || '' } });
    c.on('error', e => { err = e.message; releaseLock(cacheDir); });
    c.unref();
  } catch (e) { err = e.message; } finally { if (logFd !== null) closeSync(logFd); }
  await new Promise(r => setTimeout(r, 50));
  if (err) {
    releaseLock(cacheDir);
    if (!quiet) console.error(`bank: curate --bg: ${err}`);
    return quiet ? 0 : 1;
  }
  return 0;
}
