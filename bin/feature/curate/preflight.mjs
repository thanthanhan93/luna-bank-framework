// Curate preflight: one short streamed call per router model a role uses, shaped like the roles' own calls (claude CLI streams; a 9router combo answers 502 to a non-streamed or 1-token call even when its first model works, live probe 2026-11-14), before prep, so a bad model name or key fails in seconds at no cost.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cfg } from '../../infra/config.mjs';
import { ROLES, runnerEnv } from './runner.mjs';

/** @type {Record<string, string>} */
const ALIAS = { haiku: 'ANTHROPIC_DEFAULT_HAIKU_MODEL', sonnet: 'ANTHROPIC_DEFAULT_SONNET_MODEL', opus: 'ANTHROPIC_DEFAULT_OPUS_MODEL' };

const ALIASES = [...new Set(Object.values(ROLES).map(r => r.model))];
/** @param {NodeJS.ProcessEnv} env */
const routed = env => cfg('curate.backend', env) !== 'agy' && Boolean(env.NINEROUTER_URL && env.NINEROUTER_KEY);

/** @param {NodeJS.ProcessEnv} env */
const isAgy = env => cfg('curate.backend', env) === 'agy';
const AGY_MODEL_KEYS = ['curate.agy_extractor_model', 'curate.agy_writer_model', 'curate.agy_drafter_model'];

/** @typedef {(bin: string, args: string[], timeoutMs: number) => Promise<{ stdout: string }>} AgyExec */
/** @type {AgyExec} */
const runAgy = (bin, args, timeoutMs) => promisify(execFile)(bin, args, { timeout: timeoutMs, encoding: 'utf8' });

export const preflightWorstMs = (env = process.env) => {
  const one = cfg('curate.agent_timeout_ms', env) / 40;
  return isAgy(env) ? one : routed(env) ? ALIASES.length * one : 0;
};

/** @param {NodeJS.ProcessEnv} env @param {AgyExec} execImpl */
async function preflightAgy(env, execImpl) {
  let stdout;
  try {
    ({ stdout } = await execImpl(cfg('paths.agy_bin', env), ['models'], cfg('curate.agent_timeout_ms', env) / 40));
  } catch (e) {
    const err = /** @type {Error & { killed?: boolean }} */ (e);
    return `preflight: agy models ${err?.name === 'TimeoutError' || err?.killed ? 'timeout' : err?.message || err}`;
  }
  const listed = new Set(stdout.split('\n').map(l => l.split('\t')[0].trim()));
  const missing = AGY_MODEL_KEYS.map(k => cfg(k, env)).find(m => !listed.has(m));
  return missing ? `preflight: agy model ${missing} not listed` : null;
}

/** @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, execImpl?: AgyExec }} [opts] */
export async function preflight({ env = process.env, fetchImpl = fetch, execImpl = runAgy } = {}) {
  if (isAgy(env)) return preflightAgy(env, execImpl);
  if (!routed(env)) return null;
  const renv = /** @type {Record<string, string | undefined>} */ (runnerEnv(env));
  for (const alias of ALIASES) {
    const model = renv[ALIAS[alias]] || alias;
    try {
      const res = await fetchImpl(`${env.NINEROUTER_URL}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': /** @type {string} */ (env.NINEROUTER_KEY), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 16, stream: true, messages: [{ role: 'user', content: 'say ok' }] }),
        signal: AbortSignal.timeout(cfg('curate.agent_timeout_ms', env) / 40),
      });
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120);
        return `preflight: ${alias} (${model}) HTTP ${res.status} ${text}`.trim();
      }
      await res.body?.cancel().catch(() => {});
    } catch (e) {
      const err = /** @type {Error} */ (e);
      return `preflight: ${alias} (${model}) ${err?.name === 'TimeoutError' ? 'timeout' : err?.message || err}`;
    }
  }
  return null;
}
