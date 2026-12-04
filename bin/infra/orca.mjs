// Infra: the one owner of spawning `orca`. Used by: bin/feature/worker-state.mjs. Imports only node builtins and infra.
import { execFileSync } from 'node:child_process';
import { cfg } from './config.mjs';

/** @param {string[]} args @param {{ timeout?: number }} [opts] @returns {any} */
export function orcaJson(args, { timeout = cfg('timeouts.orca_ms') } = {}) {
  let raw = '';
  try {
    raw = execFileSync('orca', [...args, '--json'], {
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
