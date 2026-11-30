import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preflight, preflightWorstMs } from './preflight.mjs';
import { cfg } from '../../infra/config.mjs';

const env = { NINEROUTER_URL: 'http://r', NINEROUTER_KEY: 'k' };
/**
 * @param {number} status
 * @param {string} [body]
 */
const res = (status, body = '') => ({ ok: status >= 200 && status < 300, status, text: async () => body, body: { cancel: async () => {} } });
/** @param {(_: unknown, o?: { body?: string }) => Promise<ReturnType<typeof res>>} fn @returns {typeof fetch} */
const asFetch = fn => /** @type {typeof fetch} */ (/** @type {unknown} */ (fn));

test('preflight: every role model answers 2xx -> null, one call per distinct model alias', async () => {
  /** @type {string[]} */
  const bodies = [];
  assert.equal(await preflight({ env, fetchImpl: asFetch(async (_, o) => { assert.ok(o?.body); bodies.push(JSON.parse(o.body).model); return res(200); }) }), null);
  assert.equal(bodies.length, new Set(bodies).size);
  assert.ok(bodies.length >= 2);
});

test('preflight: each call streams with more than one token, as the claude CLI calls a role', async () => {
  /** @type {Array<{ stream: boolean, max_tokens: number }>} */
  const sent = [];
  await preflight({ env, fetchImpl: asFetch(async (_, o) => { assert.ok(o?.body); sent.push(JSON.parse(o.body)); return res(200); }) });
  for (const b of sent) assert.ok(b.stream === true && b.max_tokens > 1, JSON.stringify(b));
});

test('preflight: unknown model -> reason names alias, model and status', async () => {
  const r = await preflight({ env, fetchImpl: asFetch(async () => res(404, '{"error":"no such model"}')) });
  assert.ok(r !== null);
  assert.match(r, /^preflight: \w+ \(.+\) HTTP 404 /);
});

test('preflight: bad key -> HTTP 401 reason', async () => {
  const r = await preflight({ env, fetchImpl: asFetch(async () => res(401, 'Invalid API key')) });
  assert.ok(r !== null);
  assert.match(r, /HTTP 401 Invalid API key/);
});

test('preflight: network error and timeout -> reason', async () => {
  const r1 = await preflight({ env, fetchImpl: async () => { throw new Error('fetch failed'); } });
  assert.ok(r1 !== null);
  assert.match(r1, /fetch failed/);
  const t = Object.assign(new Error('x'), { name: 'TimeoutError' });
  const r2 = await preflight({ env, fetchImpl: async () => { throw t; } });
  assert.ok(r2 !== null);
  assert.match(r2, /timeout/);
});

test('preflightWorstMs: one timeout per distinct role model with a router; 0 without one', async () => {
  const calls = [];
  await preflight({ env, fetchImpl: asFetch(async (_, o) => { calls.push(o); return res(200); }) });
  assert.equal(preflightWorstMs(env), calls.length * (cfg('curate.agent_timeout_ms', env) / 40));
  assert.equal(preflightWorstMs({}), 0);
});

test('preflight: no router url or key -> null (the gate owns that refusal)', async () => {
  assert.equal(await preflight({ env: {}, fetchImpl: async () => { throw new Error('must not call'); } }), null);
});

test('preflight: backend=agy skips 9router check even with NINEROUTER_URL set and preflightWorstMs is 0', async () => {
  const agyEnv = { ...env, BANK_CURATE_BACKEND: 'agy' };
  assert.equal(preflightWorstMs(agyEnv), 0);
  assert.equal(await preflight({ env: agyEnv, fetchImpl: async () => { throw new Error('must not call'); } }), null);
});
