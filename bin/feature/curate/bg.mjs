// `bank curate-bg` entry (hooks and adapters spawn it): start gate, then a detached self-spawn that runs the driver (--bg-run). Hot path: static imports are entity/infra only; the driver loads lazily.
import { spawn } from 'node:child_process';
import { openSync, closeSync, existsSync, rmSync, mkdirSync, accessSync, constants } from 'node:fs';
import { join, delimiter } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { dirs } from '../../infra/fs.mjs';
import { releaseLock, lockToken, takeLock, refreshLock } from '../../infra/lock.mjs';
import { isBg, bgEnv, writeJson } from '../../infra/util.mjs';
import { spawnDetached } from '../../infra/detach.mjs';
import { curateDir, BG_SKIP_FILE, BG_LOG_FILE, BG_OFF_FILE } from '../../entity/cache.mjs';
import { settledLogDates, readSessionPids } from '../../entity/log-list.mjs';
import { STATES, openRuns, readyRuns, recentFailure, pruneRuns, infraBreaker } from '../../entity/run-state.mjs';
import { resolveSessionRole } from '../../entity/role-map.mjs';


export const GATE_SKIP_NOTICE = ['off', 'no-claude', 'no-key', 'no-router', 'breaker'];

/** @param {string} name */
const onPath = name => (process.env.PATH || '').split(delimiter).some(d => { try { accessSync(join(d, name), constants.X_OK); return true; } catch { return false; } });
/** @param {string} url */
const httpPing = async url => {
  try { await fetch(url, { signal: AbortSignal.timeout(cfg('timeouts.router_ping_ms')) }); return true; } catch { return false; }
};

/**
 * @param {string | undefined} project
 * @param {string} cacheDir
 * @param {number} now
 * @param {ReturnType<typeof openRuns>} [open]
 * @returns {Promise<{ project: string, reason?: undefined } | { reason: string, project?: undefined, [k: string]: unknown }>}
 */
async function pick(project, cacheDir, now, open = openRuns(cacheDir, now)) {
  const names = project ? [project] : dirs(join(BANK, 'work')).sort();
  const curateAt = cfg('curate.trigger_logs_count');
  let cooling = null, best = null, pids = null;
  for (const p of names) {
    const held = new Set(open.filter(r => r.project === p).flatMap(r => r.files));
    const dates = settledLogDates(p, now, held, pids ??= readSessionPids());
    if (dates.length < curateAt) continue;
    const failed = recentFailure(cacheDir, p, now);
    if (failed) { cooling ||= failed; continue; }
    if (!best || dates[0] < best.oldest) best = { project: p, oldest: dates[0] };
  }
  if (best) return { project: best.project };
  return cooling ? { reason: 'cooldown', ...cooling } : { reason: 'below-threshold' };
}

/**
 * @param {{ project?: string, cacheDir: string, now?: number, which?: typeof onPath, env?: NodeJS.ProcessEnv, ping?: typeof httpPing }} opts
 * @returns {Promise<{ ok: boolean, project?: string, reason?: string, ready?: number, [k: string]: unknown }>}
 */
export async function gate({ project, cacheDir, now = Date.now(), which = onPath, env = process.env, ping = httpPing }) {
  if (existsSync(join(cacheDir, BG_OFF_FILE))) return { ok: false, reason: 'off' };
  const isAgy = cfg('curate.backend', env) === 'agy';
  if (!isAgy && !which('claude')) return { ok: false, reason: 'no-claude' };
  if (!isAgy && (!env.NINEROUTER_KEY || !env.NINEROUTER_URL)) return { ok: false, reason: 'no-key' };
  const open = openRuns(cacheDir, now);
  if (open.some(r => r.state === STATES.running)) return { ok: false, reason: 'running' };
  if (infraBreaker(cacheDir)) return { ok: false, reason: 'breaker' };
  const ready = readyRuns(cacheDir, now);
  if (ready.length > 0) return { ok: false, reason: 'unreviewed', ready: ready.length };
  const picked = await pick(project, cacheDir, now, open);
  if (picked.reason) return { ok: false, ...picked };
  if (!isAgy) {
    let up = false;
    try { up = !!(await ping(/** @type {string} */ (env.NINEROUTER_URL))); } catch {}
    if (!up) return { ok: false, reason: 'no-router' };
  }
  if (!takeLock(cacheDir, now)) return { ok: false, reason: 'locked' };
  pruneRuns(cacheDir, now);
  return { ok: true, project: /** @type {string} */ (picked.project) };
}

/**
 * @param {string} cacheDir
 * @param {string | null | undefined} project
 * @param {string} reason
 */
function noteSkip(cacheDir, project, reason) {
  const file = join(cacheDir, BG_SKIP_FILE);
  try {
    if (GATE_SKIP_NOTICE.includes(reason)) writeJson(file, { project: project ?? null, reason, at: Date.now() });
    else rmSync(file, { force: true });
  } catch (e) {
    console.error(`bank: noteSkip: ${/** @type {Error} */ (e).message}`);
    try { rmSync(file, { force: true }); } catch {}
  }
}

/** @param {{ project: string, cacheDir: string, run: (opts: { project: string, mode: string, cacheDir: string }) => Promise<number>, gateImpl?: typeof gate, once?: boolean }} opts */
export async function runChain({ project, cacheDir, run, gateImpl = gate, once = false }) {
  for (;;) {
    const before = new Set(readyRuns(cacheDir).map(r => r.run));
    const code = await run({ project, mode: 'bg', cacheDir });
    if (code !== 0 || !readyRuns(cacheDir).some(r => !before.has(r.run) && r.project === project) || once) return code;
    const g = await gateImpl({ cacheDir });
    if (!g.ok) { noteSkip(cacheDir, null, /** @type {string} */ (g.reason)); return 0; }
    project = /** @type {string} */ (g.project);
  }
}

const LOCK_ENV = 'BANK_BG_LOCK';
/** @type {Record<string, string>} */
const TEXT = {
  off: 'background curate is switched off; `bank curate-bg --on` turns it back on',
  'no-claude': 'the claude CLI is not on PATH',
  'no-key': 'NINEROUTER_KEY or NINEROUTER_URL is not set',
  'no-router': 'the 9router does not answer at NINEROUTER_URL',
  'below-threshold': 'too few settled logs to curate',
  running: 'a background run is in progress',
  unreviewed: 'runs are waiting for review; run /curate review',
  cooldown: 'a recent run failed; retry later',
  breaker: 'the last runs failed on infra (model, auth, budget); a successful `bank curate drive` clears it',
  locked: 'another background run holds the lock',
};
/** @param {string[]} a @returns {Record<string, string | boolean>} */
const args2 = a => {
  /** @type {Record<string, string | boolean>} */
  const o = {};
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) o[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
  return o;
};

/** @param {import('node:child_process').ChildProcess} c @param {number} [capMs] @returns {Promise<Error | null>} */
const spawned = (c, capMs = cfg('timeouts.bg_spawn_ms')) => new Promise(resolve => {
  const t = setTimeout(() => resolve(null), capMs);
  c.once('spawn', () => { clearTimeout(t); resolve(null); });
  c.once('error', e => { clearTimeout(t); resolve(e); });
});

/** @param {string[]} args @param {{ driver?: (opts: { project: string, mode: string, cacheDir: string }) => Promise<number>, spawnImpl?: typeof spawn, gateImpl?: typeof gate }} [opts] */
export async function curateBg(args, { driver, spawnImpl = spawn, gateImpl } = {}) {
  const o = args2(args), quiet = o.quiet === true;
  if (!existsSync(BANK)) return 0;
  if (o.project === true) { console.error('bank: curate-bg: --project: missing value'); return 2; }
  const cacheDir = curateDir(BANK);
  if ('off' in o || 'on' in o) {
    const f = join(cacheDir, BG_OFF_FILE), off = 'off' in o;
    if (off) { mkdirSync(cacheDir, { recursive: true }); writeJson(f, { at: Date.now() }); } else { rmSync(f, { force: true }); rmSync(join(cacheDir, BG_SKIP_FILE), { force: true }); }
    console.log(`bank: curate-bg: background curate ${off ? 'off' : 'on'}`);
    return 0;
  }
  if (o['bg-run'] === true) {
    const project = /** @type {string | undefined} */ (o.project);
    if (!project) { console.error('bg-run: no --project'); return 1; }
    if (!process.env[LOCK_ENV] || process.env[LOCK_ENV] !== lockToken(cacheDir)) return 0;
    refreshLock(cacheDir, process.env[LOCK_ENV]);
    const run = driver || /** @type {(opts: { project: string, mode: string, cacheDir: string }) => Promise<number>} */ (/** @type {unknown} */ ((await import('./driver.mjs')).runDriver));
    return await runChain({ project, cacheDir, run, once: o.once === true });
  }
  if (isBg()) return 0;
  if ((await resolveSessionRole({ bank: BANK, logMiss: false, source: 'curate-bg' })).mode === 'worker') return 0;
  const gateFn = gateImpl || gate;
  const skipFile = join(cacheDir, BG_SKIP_FILE);
  const g = await gateFn({ project: /** @type {string | undefined} */ (o.project) || undefined, cacheDir });
  if (!g.ok) {
    const reason = /** @type {string} */ (g.reason);
    noteSkip(cacheDir, /** @type {string | undefined} */ (o.project), reason);
    if (quiet) return 0;
    console.error(`bank: curate-bg: ${reason}: ${TEXT[reason] || reason}`);
    return 1;
  }
  rmSync(skipFile, { force: true });
  let err = '', logFd = null;
  const lock = lockToken(cacheDir);
  try {
    mkdirSync(cacheDir, { recursive: true });
    logFd = openSync(join(cacheDir, BG_LOG_FILE), 'a');
    const c = spawnDetached(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate-bg', '--bg-run', '--project', /** @type {string} */ (g.project), ...(o.project ? ['--once'] : [])], { stdio: ['ignore', logFd, logFd], env: bgEnv(), extraEnv: { [LOCK_ENV]: lock || '' }, spawnFn: spawnImpl });
    let started = false;
    c.once('spawn', () => { started = true; });
    c.on('error', () => { if (!started) releaseLock(cacheDir, lock); });
    const e = await spawned(c);
    if (e) err = e.message;
    c.unref();
  } catch (e) { err = /** @type {Error} */ (e).message; } finally { if (logFd !== null) closeSync(logFd); }
  if (err) {
    releaseLock(cacheDir, lock);
    if (!quiet) console.error(`bank: curate-bg: ${err}`);
    return quiet ? 0 : 1;
  }
  return 0;
}
