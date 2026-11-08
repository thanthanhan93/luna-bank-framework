// `bank curate-bg` entry (hooks and adapters spawn it): start gate, then a detached self-spawn that runs the driver (--bg-run). Hot path: static imports are entity/infra only; the driver loads lazily.
import { spawn } from 'node:child_process';
import { openSync, closeSync, existsSync, rmSync, mkdirSync, accessSync, constants } from 'node:fs';
import { join, delimiter } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { project as cwdProject } from '../../infra/git.mjs';
import { envMs } from '../../infra/env.mjs';
import { releaseLock, lockToken, takeLock } from '../../infra/lock.mjs';
import { isBg, bgEnv, writeJson } from '../../infra/util.mjs';
import { curateDir, BG_SKIP_FILE, BG_LOG_FILE } from '../../entity/cache.mjs';
import { CURATE_AT, settledLogCount } from '../../entity/log-list.mjs';
import { STATES, openRuns, recentFailure, pruneRuns } from '../../entity/run-state.mjs';


export const GATE_SKIP_NOTICE = ['no-claude', 'no-key', 'no-router']; // reasons the user must see

const onPath = name => (process.env.PATH || '').split(delimiter).some(d => { try { accessSync(join(d, name), constants.X_OK); return true; } catch { return false; } });
// Any HTTP response counts as answering; a network error or the cap counts as no router.
const httpPing = async url => {
  try { await fetch(url, { signal: AbortSignal.timeout(envMs('BANK_ROUTER_PING_MS', 2000)) }); return true; } catch { return false; }
};

// {ok:true} = lock held, the caller releases it. The lock is taken last and pruneRuns runs after it, so a refused gate leaves no lock.
export async function gate({ project, cacheDir, now = Date.now(), which = onPath, env = process.env, ping = httpPing }) {
  if (!which('claude')) return { ok: false, reason: 'no-claude' };
  if (!env.NINEROUTER_KEY || !env.NINEROUTER_URL) return { ok: false, reason: 'no-key' };
  if (settledLogCount(project, now) < CURATE_AT) return { ok: false, reason: 'below-threshold' };
  const open = openRuns(cacheDir, now);
  if (open.some(r => r.state === STATES.running)) return { ok: false, reason: 'running' };
  if (open.some(r => r.state === STATES.ready)) return { ok: false, reason: 'unreviewed' };
  const failed = recentFailure(cacheDir, project, now);
  if (failed) return { ok: false, reason: 'cooldown', ...failed };
  let up = false;
  try { up = !!(await ping(env.NINEROUTER_URL)); } catch {}
  if (!up) return { ok: false, reason: 'no-router' };
  if (!takeLock(cacheDir, now)) return { ok: false, reason: 'locked' };
  pruneRuns(cacheDir, now);
  return { ok: true };
}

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
  if (o.project === true) { console.error('bank: curate-bg: --project: missing value'); return 2; }
  const project = o.project || cwdProject();
  const cacheDir = curateDir(BANK);
  if (!project) {
    if (!quiet) console.error('bank: curate-bg: no project (use --project <p> or run inside a repo)');
    return quiet ? 0 : 2;
  }
  // The detached child runs with BANK_BG=1; it runs the driver only when it proves it owns the lock (token from the gating parent).
  if (o['bg-run'] === true) {
    if (!process.env[LOCK_ENV] || process.env[LOCK_ENV] !== lockToken(cacheDir)) return 0;
    const run = driver || (await import('./driver.mjs')).runDriver;
    return await run({ project, mode: 'bg', cacheDir });
  }
  if (isBg()) return 0;
  const gateFn = gateImpl || gate;
  const skipFile = join(cacheDir, BG_SKIP_FILE);
  const g = await gateFn({ project, cacheDir });
  if (!g.ok) {
    if (GATE_SKIP_NOTICE.includes(g.reason)) { try { writeJson(skipFile, { project, reason: g.reason, at: Date.now() }); } catch {} }
    else if (g.reason === 'unreviewed') rmSync(skipFile, { force: true });
    if (quiet) return 0;
    console.error(`bank: curate-bg: ${g.reason}: ${TEXT[g.reason] || g.reason}`);
    return 1;
  }
  rmSync(skipFile, { force: true });
  let err = '', logFd = null;
  try {
    mkdirSync(cacheDir, { recursive: true });
    logFd = openSync(join(cacheDir, BG_LOG_FILE), 'a'); // the child's stderr: a failed run leaves a trace
    const c = spawnImpl(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate-bg', '--bg-run', '--project', project], { detached: true, stdio: ['ignore', logFd, logFd], env: { ...bgEnv(), [LOCK_ENV]: lockToken(cacheDir) || '' } });
    const e = await spawned(c);
    if (e) err = e.message;
    c.unref();
  } catch (e) { err = e.message; } finally { if (logFd !== null) closeSync(logFd); }
  if (err) {
    releaseLock(cacheDir);
    if (!quiet) console.error(`bank: curate-bg: ${err}`);
    return quiet ? 0 : 1;
  }
  return 0;
}
