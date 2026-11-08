// `bank curate --bg` entry: gate, then a detached self-spawn that runs the driver (--bg-run). Hot path (named in hooks.json): cold modules (gate, driver) load lazily.
import { spawn } from 'node:child_process';
import { openSync, closeSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { project as cwdProject } from '../../infra/git.mjs';
import { envMs } from '../../infra/env.mjs';
import { releaseLock, lockToken } from '../../infra/lock.mjs';
import { isBg, bgEnv, writeJson } from '../../infra/util.mjs';
import { curateDir } from '../../entity/cache.mjs';

const LOCK_ENV = 'BANK_BG_LOCK';
const TEXT = {
  'no-claude': 'the claude CLI is not on PATH',
  'no-key': 'NINEROUTER_KEY or NINEROUTER_URL is not set',
  'no-router': 'the 9router does not answer at NINEROUTER_URL',
  'below-threshold': 'too few settled logs to curate',
  running: 'a background run is in progress',
  unreviewed: 'a run is waiting for review; run /curate',
  cooldown: 'a recent run failed; retry later',
  locked: 'another background run holds the lock',
};
const args2 = a => {
  const o = {};
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) o[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
  return o;
};

// Resolves null once the child has spawned or after the cap (a slow spawn is not an error); resolves the error on a spawn error.
const spawned = (c, capMs = envMs('BANK_BG_SPAWN_MS', 200)) => new Promise(resolve => {
  const t = setTimeout(() => resolve(null), capMs);
  c.once('spawn', () => { clearTimeout(t); resolve(null); });
  c.once('error', e => { clearTimeout(t); resolve(e); });
});

export async function curateBg(args, { driver, spawnImpl = spawn, gateImpl } = {}) {
  const o = args2(args), quiet = o.quiet === true;
  if (!existsSync(BANK)) return 0; // no bank: nothing to curate, never create one
  if (o.project === true) { console.error('bank: curate --bg: --project: missing value'); return 2; }
  const project = o.project || cwdProject();
  const cacheDir = curateDir(BANK);
  if (!project) {
    if (!quiet) console.error('bank: curate --bg: no project (use --project <p> or run inside a repo)');
    return quiet ? 0 : 2;
  }
  // The detached child runs with BANK_BG=1; it runs the driver only when it proves it owns the lock (token from the gating parent).
  if (o['bg-run'] === true) {
    if (!process.env[LOCK_ENV] || process.env[LOCK_ENV] !== lockToken(cacheDir)) return 0;
    const run = driver || (await import('./driver.mjs')).runDriver;
    return await run({ project, mode: 'bg', cacheDir });
  }
  if (isBg()) return 0;
  const gateFn = gateImpl || (await import('./gate.mjs')).gate;
  const skipFile = join(cacheDir, 'bg-skip.json');
  const g = await gateFn({ project, cacheDir });
  if (!g.ok) {
    const { GATE_SKIP_NOTICE } = await import('./gate.mjs');
    if (GATE_SKIP_NOTICE.includes(g.reason)) { try { writeJson(skipFile, { project, reason: g.reason, at: Date.now() }); } catch {} }
    else if (g.reason === 'unreviewed') rmSync(skipFile, { force: true });
    if (quiet) return 0;
    console.error(`bank: curate --bg: ${g.reason}: ${TEXT[g.reason] || g.reason}`);
    return 1;
  }
  rmSync(skipFile, { force: true });
  let err = '', logFd = null;
  try {
    mkdirSync(cacheDir, { recursive: true });
    logFd = openSync(join(cacheDir, 'bg.log'), 'a'); // the child's stderr: a failed run leaves a trace
    const c = spawnImpl(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate', '--bg-run', '--project', project], { detached: true, stdio: ['ignore', logFd, logFd], env: { ...bgEnv(), [LOCK_ENV]: lockToken(cacheDir) || '' } });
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
