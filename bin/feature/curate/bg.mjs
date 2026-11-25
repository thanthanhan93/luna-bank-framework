// `bank curate-bg` entry (hooks and adapters spawn it): start gate, then a detached self-spawn that runs the driver (--bg-run). Hot path: static imports are entity/infra only; the driver loads lazily.
import { spawn } from 'node:child_process';
import { openSync, closeSync, existsSync, rmSync, mkdirSync, accessSync, constants } from 'node:fs';
import { join, delimiter } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { dirs } from '../../infra/fs.mjs';
import { releaseLock, lockToken, takeLock } from '../../infra/lock.mjs';
import { isBg, bgEnv, writeJson } from '../../infra/util.mjs';
import { curateDir, BG_SKIP_FILE, BG_LOG_FILE, BG_OFF_FILE } from '../../entity/cache.mjs';
import { CURATE_AT, settledLogDates } from '../../entity/log-list.mjs';
import { STATES, openRuns, readyRuns, recentFailure, pruneRuns, infraBreaker } from '../../entity/run-state.mjs';
import { orcaTerminalHandle, resolveHandleRole } from '../../entity/role-map.mjs';


export const GATE_SKIP_NOTICE = ['off', 'no-claude', 'no-key', 'no-router', 'breaker']; // reasons the user must see

const onPath = name => (process.env.PATH || '').split(delimiter).some(d => { try { accessSync(join(d, name), constants.X_OK); return true; } catch { return false; } });
// Any HTTP response counts as answering; a network error or the cap counts as no router.
const httpPing = async url => {
  try { await fetch(url, { signal: AbortSignal.timeout(cfg('timeouts.router_ping_ms')) }); return true; } catch { return false; }
};

// Project the gate runs: the explicit one, else among every work/ project at CURATE_AT settled logs with no cooldown of its own, the one whose oldest settled log is oldest (ties by name). Logs held by an open run or by a live session (R1) do not count. Returns {project} or the refusal.
async function pick(project, cacheDir, now, open = openRuns(cacheDir, now)) {
  const names = project ? [project] : dirs(join(BANK, 'work')).sort();
  let cooling = null, best = null;
  let live = null; // scanning transcripts is the costly part: only when a project reaches the threshold
  for (const p of names) {
    const held = new Set(open.filter(r => r.project === p).flatMap(r => r.files));
    if (settledLogDates(p, now, held).length < CURATE_AT) continue;
    const dates = settledLogDates(p, now, held, live ??= (await import('./live.mjs')).liveTranscripts(now));
    if (dates.length < CURATE_AT) continue;
    const failed = recentFailure(cacheDir, p, now);
    if (failed) { cooling ||= failed; continue; }
    if (!best || dates[0] < best.oldest) best = { project: p, oldest: dates[0] };
  }
  if (best) return { project: best.project };
  return cooling ? { reason: 'cooldown', ...cooling } : { reason: 'below-threshold' };
}

// {ok:true, project} = lock held, the caller releases it. Order: off switch, claude, key, running run of any project, breaker, any ready run, project pick (counts only logs outside the project's open runs), router, lock. The lock is taken last and pruneRuns runs after it, so a refused gate leaves no lock.
export async function gate({ project, cacheDir, now = Date.now(), which = onPath, env = process.env, ping = httpPing }) {
  if (existsSync(join(cacheDir, BG_OFF_FILE))) return { ok: false, reason: 'off' };
  if (!which('claude')) return { ok: false, reason: 'no-claude' };
  if (!env.NINEROUTER_KEY || !env.NINEROUTER_URL) return { ok: false, reason: 'no-key' };
  const open = openRuns(cacheDir, now);
  if (open.some(r => r.state === STATES.running)) return { ok: false, reason: 'running' };
  if (infraBreaker(cacheDir)) return { ok: false, reason: 'breaker' };
  const ready = readyRuns(cacheDir, now);
  if (ready.length > 0) return { ok: false, reason: 'unreviewed', ready: ready.length };
  const picked = await pick(project, cacheDir, now, open);
  if (picked.reason) return { ok: false, ...picked };
  let up = false;
  try { up = !!(await ping(env.NINEROUTER_URL)); } catch {}
  if (!up) return { ok: false, reason: 'no-router' };
  if (!takeLock(cacheDir, now)) return { ok: false, reason: 'locked' };
  pruneRuns(cacheDir, now);
  return { ok: true, project: picked.project };
}

// A refusal the user must see leaves bg-skip.json for the skip notice; any other refusal is a normal end that clears it.
// The notice always shows the latest refusal: a refusal the user need not see, or a failed write, removes the earlier one.
function noteSkip(cacheDir, project, reason) {
  const file = join(cacheDir, BG_SKIP_FILE);
  try {
    if (GATE_SKIP_NOTICE.includes(reason)) writeJson(file, { project: project ?? null, reason, at: Date.now() });
    else rmSync(file, { force: true });
  } catch { try { rmSync(file, { force: true }); } catch {} }
}

// The detached child's loop: run the driver for `project` (it releases the lock when done); when it left a new ready run, gate again (the gate takes the lock fresh, so its age restarts) and run the project it picks. `once` (explicit --project) stops after the first run. Stops when nothing qualifies, a ready run waits for review (the gate refuses `unreviewed`), or a run fails or makes no ready run; a machine-wide refusal leaves the skip notice. Returns the last driver exit code.
export async function runChain({ project, cacheDir, run, gateImpl = gate, once = false }) {
  for (;;) {
    const before = new Set(readyRuns(cacheDir).map(r => r.run));
    const code = await run({ project, mode: 'bg', cacheDir });
    if (code !== 0 || !readyRuns(cacheDir).some(r => !before.has(r.run) && r.project === project) || once) return code;
    const g = await gateImpl({ cacheDir });
    if (!g.ok) { noteSkip(cacheDir, null, g.reason); return 0; }
    project = g.project;
  }
}

const LOCK_ENV = 'BANK_BG_LOCK';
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
const args2 = a => {
  const o = {};
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) o[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
  return o;
};

// Resolves null once the child has spawned or after the cap (a slow spawn is not an error); resolves the error on a spawn error.
const spawned = (c, capMs = cfg('timeouts.bg_spawn_ms')) => new Promise(resolve => {
  const t = setTimeout(() => resolve(null), capMs);
  c.once('spawn', () => { clearTimeout(t); resolve(null); });
  c.once('error', e => { clearTimeout(t); resolve(e); });
});

export async function curateBg(args, { driver, spawnImpl = spawn, gateImpl } = {}) {
  const o = args2(args), quiet = o.quiet === true;
  if (!existsSync(BANK)) return 0; // no bank: nothing to curate, never create one
  if (o.project === true) { console.error('bank: curate-bg: --project: missing value'); return 2; }
  const cacheDir = curateDir(BANK);
  if ('off' in o || 'on' in o) {
    const f = join(cacheDir, BG_OFF_FILE), off = 'off' in o;
    if (off) { mkdirSync(cacheDir, { recursive: true }); writeJson(f, { at: Date.now() }); } else { rmSync(f, { force: true }); rmSync(join(cacheDir, BG_SKIP_FILE), { force: true }); }
    console.log(`bank: curate-bg: background curate ${off ? 'off' : 'on'}`);
    return 0;
  }
  // The detached child runs with BANK_BG=1; it runs the driver only when it proves it owns the lock (token from the gating parent).
  if (o['bg-run'] === true) {
    const project = o.project;
    if (!project) { console.error('bg-run: no --project'); return 1; }
    if (!process.env[LOCK_ENV] || process.env[LOCK_ENV] !== lockToken(cacheDir)) return 0;
    const run = driver || (await import('./driver.mjs')).runDriver;
    return await runChain({ project, cacheDir, run, once: o.once === true });
  }
  if (isBg()) return 0;
  if ((await resolveHandleRole(orcaTerminalHandle(), { bank: BANK, logMiss: false, source: 'curate-bg' })).mode === 'worker') return 0;
  const gateFn = gateImpl || gate;
  const skipFile = join(cacheDir, BG_SKIP_FILE);
  const g = await gateFn({ project: o.project || undefined, cacheDir });
  if (!g.ok) {
    noteSkip(cacheDir, o.project, g.reason);
    if (quiet) return 0;
    console.error(`bank: curate-bg: ${g.reason}: ${TEXT[g.reason] || g.reason}`);
    return 1;
  }
  rmSync(skipFile, { force: true });
  let err = '', logFd = null;
  const lock = lockToken(cacheDir); // taken by gate()
  try {
    mkdirSync(cacheDir, { recursive: true });
    logFd = openSync(join(cacheDir, BG_LOG_FILE), 'a'); // the child's stderr: a failed run leaves a trace
    const c = spawnImpl(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate-bg', '--bg-run', '--project', g.project, ...(o.project ? ['--once'] : [])], { detached: true, stdio: ['ignore', logFd, logFd], env: { ...bgEnv(), [LOCK_ENV]: lock || '' } });
    const e = await spawned(c);
    if (e) err = e.message;
    c.unref();
  } catch (e) { err = e.message; } finally { if (logFd !== null) closeSync(logFd); }
  if (err) {
    releaseLock(cacheDir, lock);
    if (!quiet) console.error(`bank: curate-bg: ${err}`);
    return quiet ? 0 : 1;
  }
  return 0;
}
