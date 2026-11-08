import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, put, mkbank } from '../../testkit.mjs';
import { writeJson } from '../../infra/util.mjs';

// One fixture bank per file: the bank root is pinned from MEMORY_BANK at first import (gate counts the bank's logs).
const bank = mkbank();
process.env.MEMORY_BANK = bank;
const { gate, GATE_SKIP_NOTICE } = await import('./gate.mjs');
const { releaseLock, LOCK_STALE_MS } = await import('../../infra/lock.mjs');
const { FAILED_COOLDOWN_MS, RUN_STALE_MS } = await import('../../entity/run-state.mjs');

const H = 36e5, D = 864e5;
const mkrun = (cache, id, { project = 'p', status } = {}) => {
  const d = join(cache, id);
  mkdirSync(d, { recursive: true });
  writeJson(join(d, 'units.json'), { project, files: { 'a.md': 'h' } });
  if (status) writeJson(join(d, 'status.json'), { project, ...status });
  return d;
};
const logs = (proj, n) => { for (let i = 0; i < n; i++) put(bank, `work/${proj}/log/2026-01-0${i + 1}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`); };
const yes = () => true;
const env = { NINEROUTER_KEY: 'k', NINEROUTER_URL: 'http://r' };
const spy = (answer = true) => { const f = async url => { f.calls.push(url); if (answer instanceof Error) throw answer; return answer; }; f.calls = []; return f; };
const run = (project, cacheDir, o = {}) => gate({ project, cacheDir, which: yes, env, ping: spy(), ...o });

test('LOCK_STALE_MS === RUN_STALE_MS', () => {
  assert.equal(LOCK_STALE_MS, RUN_STALE_MS);
});

test('GATE_SKIP_NOTICE lists the reasons the user must see', () => {
  assert.deepEqual(GATE_SKIP_NOTICE, ['no-claude', 'no-key', 'no-router']);
});

test('gate: ok holds the lock; second call locked; release frees it', async () => {
  logs('g1', 5);
  const c = tmp();
  assert.deepEqual(await run('g1', c), { ok: true });
  assert.deepEqual(await run('g1', c), { ok: false, reason: 'locked' });
  releaseLock(c);
  assert.deepEqual(await run('g1', c), { ok: true });
});

test('gate: no-claude, no-key (key or url empty or missing), below-threshold', async () => {
  logs('g2', 5); logs('g3', 4);
  assert.deepEqual(await run('g2', tmp(), { which: () => false }), { ok: false, reason: 'no-claude' });
  for (const e of [{ ...env, NINEROUTER_KEY: '' }, { ...env, NINEROUTER_URL: '' }, {}]) {
    const c = tmp();
    assert.deepEqual(await run('g2', c, { env: e }), { ok: false, reason: 'no-key' });
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
  assert.deepEqual(await run('g3', tmp()), { ok: false, reason: 'below-threshold' });
});

test('gate: check order claude before key, key before file checks', async () => {
  assert.deepEqual(await run('g3', tmp(), { which: () => false, env: {} }), { ok: false, reason: 'no-claude' });
  assert.deepEqual(await run('g3', tmp(), { env: {} }), { ok: false, reason: 'no-key' });
});

test('gate: running run of another project, any unreviewed ready run (any age); ping not called', async () => {
  logs('g4', 5);
  const now = Date.now();
  for (const [o, reason] of [
    [{ project: 'other', status: { state: 'running', at: now } }, 'running'],
    [{ project: 'g4', status: { state: 'ready', at: now } }, 'unreviewed'],
    [{ project: 'other', status: { state: 'ready', at: now } }, 'unreviewed'],
    [{ project: 'other', status: { state: 'ready', at: now - 8 * D } }, 'unreviewed'],
  ]) {
    const c = tmp(), ping = spy();
    mkrun(c, 'r', o);
    assert.deepEqual(await run('g4', c, { now, ping }), { ok: false, reason });
    assert.equal(ping.calls.length, 0);
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
});

test('gate: below-threshold does not ping', async () => {
  logs('g7', 4);
  const ping = spy();
  assert.equal((await run('g7', tmp(), { ping })).reason, 'below-threshold');
  assert.equal(ping.calls.length, 0);
});

test('gate: failed run of the project within cooldown blocks and skips ping; older or other-project failures do not', async () => {
  logs('g5', 5);
  const now = Date.now();
  assert.equal(FAILED_COOLDOWN_MS, 6 * H);
  let c = tmp(), ping = spy();
  mkrun(c, 'r', { project: 'g5', status: { state: 'failed', step: 'extract', at: now - H } });
  const g = await run('g5', c, { now, ping });
  assert.deepEqual(g, { ok: false, reason: 'cooldown', step: 'extract', until: now - H + FAILED_COOLDOWN_MS });
  assert.equal(ping.calls.length, 0);
  c = tmp();
  mkrun(c, 'r', { project: 'g5', status: { state: 'failed', step: 'extract', at: now - 7 * H } });
  assert.deepEqual(await run('g5', c, { now }), { ok: true });
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'failed', step: 'extract', at: now - H } });
  assert.deepEqual(await run('g5', c, { now }), { ok: true });
});

test('gate: a fresh manual run blocks (running); an old abandoned manual run starts no cooldown', async () => {
  logs('g6', 5);
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r', { project: 'g6', status: { state: 'running', manual: true, at: now - H } });
  assert.deepEqual(await run('g6', c, { now }), { ok: false, reason: 'running' });
  c = tmp();
  mkrun(c, 'r', { project: 'g6', status: { state: 'running', manual: true, at: now - 3 * H } });
  assert.deepEqual(await run('g6', c, { now }), { ok: true });
});

test('gate: no-router when ping answers false, rejects or throws; ping gets NINEROUTER_URL; no lock left', async () => {
  logs('g8', 5);
  for (const answer of [false, new Error('boom')]) {
    const c = tmp(), ping = spy(answer);
    assert.deepEqual(await run('g8', c, { ping }), { ok: false, reason: 'no-router' });
    assert.deepEqual(ping.calls, ['http://r']);
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
  const c = tmp();
  assert.deepEqual(await run('g8', c, { ping: () => { throw new Error('sync'); } }), { ok: false, reason: 'no-router' });
  assert.deepEqual(await run('g8', c, { ping: () => Promise.reject(new Error('rej')) }), { ok: false, reason: 'no-router' });
});

test('gate: default ping treats any HTTP response as answering and a dead port as no-router', async () => {
  const { createServer } = await import('node:http');
  logs('g9', 5);
  const srv = createServer((_, res) => { res.statusCode = 404; res.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${srv.address().port}`;
    assert.deepEqual(await gate({ project: 'g9', cacheDir: tmp(), which: yes, env: { ...env, NINEROUTER_URL: url } }), { ok: true });
  } finally { srv.close(); }
  assert.deepEqual(await gate({ project: 'g9', cacheDir: tmp(), which: yes, env: { ...env, NINEROUTER_URL: 'http://127.0.0.1:1' } }), { ok: false, reason: 'no-router' });
});
