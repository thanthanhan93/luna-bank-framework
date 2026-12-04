// Infra: the one owner of spawning `orca`. Used by: bin/feature/worker-state.mjs, bin/feature/ledger-hook.mjs. Imports only node builtins and infra.
import { execFileSync } from 'node:child_process';
import { cfg } from './config.mjs';

/** @param {string[]} args @param {{ timeout?: number, env?: NodeJS.ProcessEnv }} [opts] @returns {any} */
export function orcaJson(args, { timeout = cfg('timeouts.orca_ms'), env } = {}) {
  let raw = '';
  try {
    raw = execFileSync('orca', [...args, '--json'], {
      ...(env !== undefined ? { env } : {}),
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
  return parsed && typeof parsed === 'object' && 'result' in parsed ? parsed.result : null;
}
