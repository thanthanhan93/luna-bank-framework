// Infra: the one owner of spawning `orca`. Used by: bin/feature/worker-state.mjs, bin/feature/agent.mjs, bin/feature/ledger-hook.mjs, bin/source/quota.mjs. Imports only node builtins and infra.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { cfg } from './config.mjs';

/** @param {string[]} args @param {{ env?: NodeJS.ProcessEnv, timeout?: number }} [opts] @returns {any} */
export function orcaCapture(args, { env = process.env, timeout = cfg('timeouts.orca_ms') } = {}) {
  let raw = '';
  try {
    raw = execFileSync('orca', args, {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout,
      maxBuffer: 1 << 28,
    });
  } catch {
    return null;
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return parsed && typeof parsed === 'object' ? parsed.result ?? null : null;
}

/** @param {string[]} args @param {{ timeout?: number }} [opts] @returns {any} */
export function orcaJson(args, { timeout = cfg('timeouts.orca_ms') } = {}) {
  return orcaCapture([...args, '--json'], { timeout });
}

/** @param {string[]} args @param {{ env?: NodeJS.ProcessEnv, timeout?: number }} [opts] @returns {number} */
export function orcaRun(args, { env = process.env, timeout } = {}) {
  const spawnOpts = timeout === undefined ? { env, stdio: 'inherit' } : { env, stdio: 'inherit', timeout };
  const res = spawnSync('orca', args, /** @type {import('node:child_process').SpawnSyncOptions} */ (spawnOpts));
  if (typeof res.status === 'number') return res.status;
  return /** @type {NodeJS.ErrnoException | undefined} */ (res.error)?.code === 'ENOENT' ? 127 : 1;
}

/** @param {string[]} args @param {{ timeout?: number }} [opts] @returns {Promise<string>} */
export function orcaExec(args, { timeout = cfg('timeouts.quota_ms') } = {}) {
  return new Promise((ok, no) => {
    execFile('orca', args, { timeout }, (err, stdout) => (err ? no(err) : ok(String(stdout))));
  });
}
