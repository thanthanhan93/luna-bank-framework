// `bank curate drive|status|--drive-run`: start the driver detached and poll its run state, so one Bash call never passes the 600000 ms cap. Cold module: loaded lazily from index.mjs.
import { spawn } from 'node:child_process';
import { spawnDetached } from '../../infra/detach.mjs';
import { openSync, closeSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { project as cwdProject } from '../../infra/git.mjs';
import { dirs } from '../../infra/fs.mjs';
import { cfg } from '../../infra/config.mjs';
import { takeLock, releaseLock, lockPid, lockToken } from '../../infra/lock.mjs';
import { curateDir, BG_LOG_FILE } from '../../entity/cache.mjs';
import { runFiles, roleSaveFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { logs } from '../../entity/log-list.mjs';
import { STATES, openRuns, readyRuns, readStatus, runState, readRunEnds, costText } from '../../entity/run-state.mjs';
import { takeReady } from './driver.mjs';
import { skipSessionError } from './prep.mjs';
import { preflightWorstMs } from './preflight.mjs';
import { omittedLines } from './reports.mjs';

const EXIT_UNKNOWN_RUN = 3;
const POLL_MS = 5000;
const SPIN_MS = 25;
const KILL_GRACE_MS = 2000;
/** @param {number} ms */
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** @param {{ run: string, state: string, project: string }} r */
const line = r => `run ${r.run} ${r.state} ${r.project}`;

/**
 * @param {string} cacheDir
 * @param {{ project: string }[]} open
 */
const needWork = (cacheDir, open) => dirs(join(BANK, 'work')).sort().filter(p => {
  const l = logs(p);
  return (l.real.length || l.stubs) && !open.some(r => r.project === p);
});

/**
 * @param {string} cacheDir
 * @param {string[]} argv
 * @param {typeof spawn} spawnImpl
 */
function startChild(cacheDir, argv, spawnImpl) {
  mkdirSync(cacheDir, { recursive: true });
  const fd = openSync(join(cacheDir, BG_LOG_FILE), 'a');
  /** @type {{ exit: number | null, err: string | null, pid: number | null }} */
  const st = { exit: null, err: null, pid: null };
  try {
    const c = spawnDetached(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'curate', '--drive-run', ...argv], { stdio: ['ignore', fd, fd], spawnFn: spawnImpl });
    st.pid = c.pid ?? null;
    c.once('exit', code => { st.exit = code ?? 1; });
    c.once('error', e => { st.err = e.message; st.exit = 1; });
    c.unref?.();
  } finally { closeSync(fd); }
  return st;
}

/**
 * @template T
 * @param {() => T} found
 * @param {{ exit: number | null, err: string | null, pid: number | null }} st
 * @param {number} capMs
 * @param {number} pollMs
 */
async function waitFor(found, st, capMs, pollMs) {
  const end = Date.now() + capMs;
  for (;;) {
    const f = found();
    if (f) return f;
    if (st.exit !== null) return found();
    if (Date.now() >= end) return null;
    await sleep(Math.min(pollMs, SPIN_MS));
  }
}

export const startWindowMs = (env = process.env) => preflightWorstMs(env) + cfg('curate.start_wait_ms', env);

// True once the child's process group is gone (signal 0 probes without signalling), polled up to graceMs. The group, not the child: role CLIs it spawned share it.
/**
 * @param {{ pid: number | null }} st
 * @param {typeof process.kill} killImpl
 * @param {number} graceMs
 */
async function goneWithin(st, killImpl, graceMs) {
  const end = Date.now() + graceMs;
  for (;;) {
    try { killImpl(-(/** @type {number} */ (st.pid)), 0); } catch (e) { if (/** @type {NodeJS.ErrnoException} */ (e)?.code === 'ESRCH') return true; }
    if (Date.now() >= end) return false;
    await sleep(Math.min(SPIN_MS, graceMs));
  }
}

/**
 * @param {{ pid: number | null }} st
 * @param {typeof process.kill} killImpl
 * @param {number} graceMs
 */
async function stopChild(st, killImpl, graceMs) {
  for (const sig of /** @type {const} */ (['SIGTERM', 'SIGKILL'])) {
    try { killImpl(-(/** @type {number} */ (st.pid)), sig); } catch {}
    if (await goneWithin(st, killImpl, graceMs)) return true;
  }
  return false;
}

/**
 * @param {Record<string, unknown>} o
 * @param {{ spawnImpl?: typeof spawn, killImpl?: typeof process.kill, cacheDir?: string, startMs?: number, pollMs?: number, killGraceMs?: number }} [opts]
 */
export async function drive(o, { spawnImpl = spawn, killImpl = process.kill, cacheDir = curateDir(BANK), startMs = startWindowMs(), pollMs = POLL_MS, killGraceMs = KILL_GRACE_MS } = {}) {
  const all = o.all === true;
  const explicit = typeof o.project === 'string';
  const resumeId = typeof o.resume === 'string' && /^[\w.-]+$/.test(o.resume) ? o.resume : null;
  const project = explicit ? /** @type {string} */ (o.project) : (resumeId && readStatus(join(cacheDir, resumeId))?.project) || cwdProject();
  const skipErr = skipSessionError(o['skip-session']);
  if (skipErr) { console.error(`bank: curate drive: ${skipErr}`); return 2; }
  const skip = o['skip-session'] === undefined ? [] : ['--skip-session', /** @type {string} */ (o['skip-session'])];
  const open = openRuns(cacheDir);
  /** @param {{ project: string }} r */
  const mine = r => all || r.project === project;
  const resume = resumeId;
  if (o.resume !== undefined && !resume) { console.error('bank: curate drive: --resume needs a run id'); return 2; }
  if (resume && all) { console.error('bank: curate drive: --resume and --all do not combine'); return 2; }
  if (!all && !resume) {
    const ready = (project && takeReady(cacheDir, project)) || (explicit ? null : takeReady(cacheDir));
    if (ready) { console.log(`run ${ready.run} ready`); return 0; }
    if (!project) { console.error('bank: curate drive: need --project <p>, --all or a git repo'); return 2; }
    const running = open.find(r => mine(r) && r.state === STATES.running);
    if (running) { console.log(`run ${running.run} running`); return 0; }
  }
  const todo = all ? needWork(cacheDir, open) : [project];
  const show = () => openRuns(cacheDir).filter(mine);
  if (all && (!todo.length || open.some(r => r.state === STATES.running))) {
    if (!open.length) console.log('nothing to curate');
    else for (const r of show()) console.log(line(r));
    return 0;
  }
  if (!takeLock(cacheDir)) {
    if (all && open.length) { for (const r of show()) console.log(line(r)); return 0; }
    console.error('bank: curate drive: locked (another run holds the lock)');
    console.log('locked');
    return 1;
  }
  releaseLock(cacheDir, lockToken(cacheDir));
  const before = new Set(open.map(r => r.run));
  let st;
  const t0 = Date.now();
  try { st = startChild(cacheDir, [...(all ? ['--all'] : ['--project', /** @type {string} */ (project)]), ...skip, ...(resume ? ['--resume', resume] : [])], spawnImpl); } catch (e) { console.error(`bank: curate drive: ${/** @type {Error} */ (e).message}`); return 1; }
  const fresh = () => openRuns(cacheDir).filter(r => mine(r) && !before.has(r.run));
  const got = await waitFor(() => fresh().length > 0, st, startMs, pollMs);
  if (got) {
    if (all) for (const r of show()) console.log(line(r));
    else console.log(`run ${fresh()[0].run} started`);
    return 0;
  }
  if (st.err) { console.error(`bank: curate drive: ${st.err}`); return 1; }
  if (st.exit === 0 && !resume) { console.log('nothing to curate'); return 0; }
  if (st.exit !== null && !takeLock(cacheDir)) {
    console.error('bank: curate drive: locked (another run holds the lock)');
    console.log('locked');
    return 1;
  }
  if (st.exit === null) {
    const log = join(cacheDir, BG_LOG_FILE);
    if (!(/** @type {number} */ (st.pid) > 0)) { console.error(`bank: curate drive: no run created within ${startMs} ms; driver pid unknown, not stopped; see ${log}`); return 1; }
    if (!(await stopChild(st, killImpl, killGraceMs))) { console.error(`bank: curate drive: no run created within ${startMs} ms; driver pid ${st.pid} still running after SIGKILL; see ${log}`); return 1; }
    if (lockPid(cacheDir) === st.pid) releaseLock(cacheDir, lockToken(cacheDir));
    console.error(`bank: curate drive: no run created within ${startMs} ms; driver stopped; see ${log}`);
    return 1;
  }
  releaseLock(cacheDir, lockToken(cacheDir));
  if (resume && (readStatus(join(cacheDir, resume))?.at ?? 0) >= t0) return await status(resume, false, { cacheDir });
  const why = `driver exited ${st.exit} before creating a run`;
  const fail = prepFailure(cacheDir, all ? null : project, t0);
  if (fail) { console.error(`bank: curate drive: ${why}; step ${fail.step}: ${fail.error}; see ${fail.dir}`); return 1; }
  console.error(`bank: curate drive: ${why}; see ${join(cacheDir, BG_LOG_FILE)}`);
  return 1;
}

/**
 * @param {string} cacheDir
 * @param {string | null | undefined} project
 * @param {number} t0
 */
function prepFailure(cacheDir, project, t0) {
  /** @type {{ at: number, dir: string, step: string, error: string } | null} */
  let best = null;
  for (const name of dirs(cacheDir)) {
    if (!name.endsWith('-prepfail')) continue;
    const dir = join(cacheDir, name), s = readStatus(dir);
    if (!s || s.state !== STATES.failed || (s.at ?? 0) < t0 || (project && s.project !== project)) continue;
    if (!best || s.at > best.at) best = { at: s.at, dir, step: s.step ?? 'unknown', error: s.error ?? 'unknown' };
  }
  return best;
}

/** @param {Record<string, unknown>} o @param {{ driver?: (opts: Record<string, unknown>) => Promise<number>, cacheDir?: string }} [opts] */
export async function driveRun(o, { driver, cacheDir = curateDir(BANK) } = {}) {
  const run = driver || /** @type {(opts: Record<string, unknown>) => Promise<number>} */ (/** @type {unknown} */ ((await import('./driver.mjs')).runDriver));
  const skipSession = typeof o['skip-session'] === 'string' ? o['skip-session'] : undefined;
  if (o.all !== true) {
    const resume = typeof o.resume === 'string' ? o.resume : undefined;
    const project = typeof o.project === 'string' ? o.project : (resume && readStatus(join(cacheDir, resume))?.project) || cwdProject();
    if (!project) { console.error('bank: curate --drive-run: need --project <p> or --all'); return 2; }
    return await run({ project, mode: 'fg', manual: true, skipSession, cacheDir, resume });
  }
  let code = 0;
  for (const project of needWork(cacheDir, openRuns(cacheDir))) {
    if ((await run({ project, mode: 'fg', manual: true, skipSession, cacheDir })) !== 0) code = 1;
  }
  return code;
}

/** @param {string} dir */
function printWhy(dir) {
  /** @type {string[]} */
  let lines = [];
  try { lines = readFileSync(runFiles(dir).roles, 'utf8').split('\n').filter(Boolean); } catch {}
  if (!lines.length) console.log('roles.jsonl: none');
  for (const raw of lines) {
    let l;
    try { l = JSON.parse(raw); } catch { continue; }
    const cost = typeof l.costUsd === 'number' ? ` $${l.costUsd.toFixed(2)}` : l.costUnknown ? ' cost unknown' : '';
    const secs = typeof l.durationMs === 'number' ? ` ${Math.round(l.durationMs / 1000)}s` : '';
    console.log(`${l.role}#${l.attempt} step=${l.step} model=${l.model} effort=${l.effort ?? 'default'} ${l.ok ? 'ok' : `failed code=${l.code}`}${cost}${secs}${l.ok ? '' : ` error: ${l.error}`}`);
  }
  const findings = readFindings(dir);
  const verifyErrs = findings.filter(f => f.step === 'verify' && f.severity === 'error');
  if (verifyErrs.length) console.log('verify errors');
  for (const f of verifyErrs) console.log(`  ${f.role}: ${f.message}`);
  const dropped = findings.filter(f => f.severity === 'dropped');
  if (dropped.length) console.log('drops');
  for (const f of dropped) console.log(`  ${f.step}: ${f.message}`);
  const omitted = omittedLines(dir);
  if (omitted.length) console.log('omitted claims');
  for (const l of omitted) console.log(`  verify: ${l}`);
  for (const f of roleSaveFiles(dir)) console.log(`stdout ${f}`);
}

/**
 * @param {string} run
 * @param {boolean} [wait]
 * @param {{ why?: boolean, cacheDir?: string, pollMs?: number, maxMs?: number }} [opts]
 */
export async function status(run, wait, { why = false, cacheDir = curateDir(BANK), pollMs = POLL_MS, maxMs = cfg('curate.status_wait_ms') } = {}) {
  const dir = typeof run === 'string' && run ? join(cacheDir, run) : null;
  if (!dir || !/^[\w.-]+$/.test(run) || !readStatus(dir)) {
    console.error(`bank: curate status: unknown run ${run || '(none)'}; usage: bank curate status <run> [--wait] [--why]`);
    return EXIT_UNKNOWN_RUN;
  }
  if (runState(dir) === null) {
    console.error(`bank: curate status: run ${run} has an unreadable state`);
    return EXIT_UNKNOWN_RUN;
  }
  const end = Date.now() + maxMs;
  let state = runState(dir);
  while (wait && state === STATES.running && Date.now() < end) {
    await sleep(Math.min(pollMs, Math.max(0, end - Date.now())));
    state = runState(dir);
  }
  console.log(`run ${run} ${state}`);
  if (state === STATES.failed) {
    const s = /** @type {NonNullable<ReturnType<typeof readStatus>>} */ (readStatus(dir));
    console.log(`step ${s.step ?? 'unknown'}`);
    console.log(`error ${s.error ?? 'unknown'}`);
    if (why) printWhy(dir);
    return 1;
  }
  if (why) printWhy(dir);
  return state === STATES.running ? 2 : 0;
}

export function runs(n = cfg('curate.runs_default_count'), cacheDir = curateDir(BANK)) {
  for (const e of readRunEnds(cacheDir).slice(-n)) {
    console.log([new Date(e.at).toISOString(), e.run, e.state, e.step ?? '-', e.class ?? '-', costText(e.costUsd, e.costUnknown), `${Math.round((e.durationMs ?? 0) / 1000)}s`].join(' '));
  }
  return 0;
}

export function ready(cacheDir = curateDir(BANK)) {
  for (const r of readyRuns(cacheDir)) console.log(`${r.run} ${r.project}`);
  return 0;
}
