import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preflight } from './preflight.mjs';

const env = { NINEROUTER_URL: 'http://r', NINEROUTER_KEY: 'k' };
const res = (status, body = '') => ({ ok: status >= 200 && status < 300, status, text: async () => body, body: { cancel: async () => {} } });

test('preflight: every role model answers 2xx -> null, one call per distinct model alias', async () => {
  const bodies = [];
  assert.equal(await preflight({ env, fetchImpl: async (u, o) => { bodies.push(JSON.parse(o.body).model); return res(200); } }), null);
  assert.equal(bodies.length, new Set(bodies).size);
  assert.ok(bodies.length >= 2);
});

test('preflight: unknown model -> reason names alias, model and status', async () => {
  const r = await preflight({ env, fetchImpl: async () => res(404, '{"error":"no such model"}') });
  assert.match(r, /^preflight: \w+ \(.+\) HTTP 404 /);
});

test('preflight: bad key -> HTTP 401 reason', async () => {
  assert.match(await preflight({ env, fetchImpl: async () => res(401, 'Invalid API key') }), /HTTP 401 Invalid API key/);
});

test('preflight: network error and timeout -> reason', async () => {
  assert.match(await preflight({ env, fetchImpl: async () => { throw new Error('fetch failed'); } }), /fetch failed/);
  const t = Object.assign(new Error('x'), { name: 'TimeoutError' });
  assert.match(await preflight({ env, fetchImpl: async () => { throw t; } }), /timeout/);
});

test('preflight: no router url or key -> null (the gate owns that refusal)', async () => {
  assert.equal(await preflight({ env: {}, fetchImpl: async () => { throw new Error('must not call'); } }), null);
});
