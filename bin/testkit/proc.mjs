// Test process spawns: the one way a *.test.mjs starts a real child (`spawnProc`); guarded by bin/testkit/proc.test.mjs. Used by: every test file that runs a real process.
// The child is tagged with BANK_TEST_RUN_ID (the runner kills tagged leftovers), leads its own process group, and is killed as a group when its test (or the file) ends. Callers wait on `done` or `waitFor`, never on a deadline.
import { spawn } from 'node:child_process';
import { realpathSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { spawnDetached, RUN_ID_ENV } from '../infra/detach.mjs';

const live = new Set();

/** @param {import('node:child_process').ChildProcess} child @param {NodeJS.Signals} [sig] */
export function killTree(child, sig = 'SIGKILL') {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch {} }
}

process.on('exit', () => { for (const c of live) killTree(c); });
after(() => { for (const c of live) killTree(c); });

/** @type {typeof spawn} */
export const trackedSpawn = /** @type {any} */ (/** @param {string} cmd @param {string[]} args @param {import('node:child_process').SpawnOptions} opts */ (cmd, args, opts) => {
  const child = spawn(cmd, args, opts);
  live.add(child);
  child.once('close', () => live.delete(child));
  return child;
});

/** @param {string} prefix */
/** @type {string[]} */
const dirs = [];
after(() => { for (const d of dirs) try { rmSync(d, { recursive: true, force: true }); } catch {} });
const mkdir = prefix => { const d = realpathSync(mkdtempSync(join(tmpdir(), prefix))); dirs.push(d); return d; };

/**
 * @typedef {{ cwd?: string, env?: NodeJS.ProcessEnv, stdio?: import('node:child_process').StdioOptions, untagged?: boolean, t?: { after: (fn: () => void) => void } }} ProcOpts
 * @typedef {{ code: number | null, signal: NodeJS.Signals | null, out: string, err: string }} ProcResult
 * @typedef {Omit<import('node:child_process').ChildProcess, 'stdout' | 'stderr'> & { stdout: import('node:stream').Readable, stderr: import('node:stream').Readable, done: Promise<ProcResult>, out: () => string, err: () => string, waitFor: (re: RegExp) => Promise<RegExpMatchArray> }} Proc
 * `env` omitted: the parent env with a temp HOME and MEMORY_BANK. `env` given: used as is (its MEMORY_BANK too, even when absent), except a HOME equal to the parent's becomes a temp HOME.
 * `untagged` drops BANK_TEST_RUN_ID, for a test that proves the runner's own kill of an untagged process.
 * @param {string} cmd @param {string[]} args @param {ProcOpts} [opts] @returns {Proc}
 */
export function spawnProc(cmd, args, { cwd, env, stdio = ['ignore', 'pipe', 'pipe'], untagged = false, t } = {}) {
  const full = { ...(env ?? process.env) };
  if (full.HOME === process.env.HOME) full.HOME = mkdir('proc-home-');
  if (env === undefined) full.MEMORY_BANK = mkdir('proc-bank-');
  const child = /** @type {Proc} */ (spawnDetached(cmd, args, { cwd, env: {}, extraEnv: untagged ? { ...full, [RUN_ID_ENV]: undefined } : full, stdio, spawnFn: trackedSpawn }));
  let out = '', err = '';
  child.stdout?.on('data', d => { out += d; });
  child.stderr?.on('data', d => { err += d; });
  const waiters = new Set();
  child.stdout?.on('data', () => { for (const w of waiters) w(); });
  child.done = new Promise((res, rej) => {
    child.once('error', rej);
    child.once('close', (code, signal) => res({ code, signal, out, err }));
  });
  child.done.catch(() => {});
  child.out = () => out;
  child.err = () => err;
  child.waitFor = re => new Promise((res, rej) => {
    const check = () => { const m = out.match(re); if (m) { waiters.delete(check); res(m); } };
    waiters.add(check);
    const onClose = () => { waiters.delete(check); const m = out.match(re); if (m) res(m); else rej(new Error(`exited before output matched ${re}: ${out}${err}`)); };
    if (child.exitCode !== null || child.signalCode !== null) onClose(); else child.once('close', onClose);
    check();
  });
  t?.after(() => killTree(child));
  return child;
}
