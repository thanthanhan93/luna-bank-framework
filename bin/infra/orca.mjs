// Infra: the one owner of spawning `orca`. Used by: bin/feature/work/worker-state.mjs, bin/feature/work/ledger-hook.mjs, bin/feature/session/project-cmd.mjs, bin/feature/work/question.mjs. Imports only node builtins and infra.
import { execFile, execFileSync } from 'node:child_process';
import { cfg } from './config.mjs';

/** @param {string} raw @returns {any} */
function parseResult(raw) {
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return parsed && typeof parsed === 'object' && 'result' in parsed ? parsed.result : null;
}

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
  return parseResult(raw);
}

/** @param {string[]} args @param {{ timeout?: number, env?: NodeJS.ProcessEnv }} [opts] @returns {Promise<any>} */
export function orcaJsonAsync(args, { timeout = cfg('timeouts.orca_ms'), env } = {}) {
  return new Promise(resolve => {
    const child = execFile('orca', [...args, '--json'], {
      ...(env !== undefined ? { env } : {}),
      encoding: 'utf8',
      timeout,
      maxBuffer: 1 << 28,
    }, (err, stdout) => resolve(err ? null : parseResult(stdout)));
    child.stdin?.end();
  });
}

/** @param {{ to: string, subject: string, body: string, type?: string, timeout?: number, env?: NodeJS.ProcessEnv }} opts @returns {{ ok: boolean, error?: string }} */
export function orcaSend({ to, subject, body, type = 'status', timeout = cfg('timeouts.orca_ms'), env }) {
  let res = /** @type {{ ok: boolean, error?: string }} */ ({ ok: false, error: 'orca orchestration send failed' });
  try {
    execFileSync('orca', ['orchestration', 'send', '--to', to, '--type', type, '--subject', subject, '--body', body], {
      ...(env !== undefined ? { env } : {}),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      maxBuffer: 1 << 28,
    });
    res = { ok: true };
  } catch (e) {
    const err = /** @type {{ stderr?: string, message?: string }} */ (e);
    const detail = String(err?.stderr || err?.message || '').trim();
    res = { ok: false, error: detail || 'orca orchestration send failed' };
  }
  return res;
}
