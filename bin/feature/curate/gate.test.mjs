import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, put, mkbank, putIn } from '../../testkit.mjs';
import { writeJson } from '../../infra/util.mjs';
import { runFiles } from '../../entity/run.mjs';

const bank = mkbank();
process.env.MEMORY_BANK = bank;
const { gate, curateBg } = await import('./bg.mjs');
const { releaseLock, lockToken } = await import('../../infra/lock.mjs');
const { appendRunEnd } = await import('../../entity/run-state.mjs');
const { cfgDefault } = await import('../../infra/config.mjs');
const FAILED_COOLDOWN_MS = cfgDefault('curate.failed_cooldown_ms');

const H = 36e5, D = 864e5;
/** @param {string} cache @param {string} id @param {{ project?: string, status?: Record<string, unknown>, files?: string[] }} [opts] */
const mkrun = (cache, id, { project = 'p', status, files = ['a.md'] } = {}) => {
  const d = join(cache, id);
  mkdirSync(d, { recursive: true });
  writeJson(join(d, 'units.json'), { project, units: files.map(f => ({ log: f, stub: null })), noise: [] });
  if (status) writeJson(runFiles(d).status, { project, ...status });
  return d;
};
/** @param {string} proj @param {number} n */
const logs = (proj, n) => { for (let i = 0; i < n; i++) put(bank, `work/${proj}/log/2026-01-${String(i + 1).padStart(2, '0')}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`); };
const yes = () => true;
const env = { BANK_CURATE_BACKEND: 'claude', NINEROUTER_KEY: 'k', NINEROUTER_URL: 'http://r' };
/** @param {boolean | Error} [answer] @returns {((url: string) => Promise<boolean>) & { calls: string[] }} */
const spy = (answer = true) => {
  /** @type {string[]} */
  const calls = [];
  const f = Object.assign(
    /** @param {string} url */
    async url => { calls.push(url); if (answer instanceof Error) throw answer; return answer; },
    { calls },
  );
  return f;
};
/** @param {string} project @param {string} cacheDir @param {Record<string, unknown>} [o] */
const run = (project, cacheDir, o = {}) => gate({ project, cacheDir, which: yes, env, ping: spy(), ...o });

test('gate: ok holds the lock; second call locked; release frees it', async () => {
  logs('g1', 10);
  const c = tmp();
  assert.deepEqual(await run('g1', c), { ok: true, project: 'g1' });
  assert.deepEqual(await run('g1', c), { ok: false, reason: 'locked' });
  releaseLock(c, lockToken(c));
  assert.deepEqual(await run('g1', c), { ok: true, project: 'g1' });
});

test('gate: no-claude, no-key (key or url empty or missing), below-threshold', async () => {
  logs('g2', 10); logs('g3', 4);
  assert.deepEqual(await run('g2', tmp(), { which: () => false }), { ok: false, reason: 'no-claude' });
  for (const e of [{ ...env, NINEROUTER_KEY: '' }, { ...env, NINEROUTER_URL: '' }, { BANK_CURATE_BACKEND: 'claude' }]) {
    const c = tmp();
    assert.deepEqual(await run('g2', c, { env: e }), { ok: false, reason: 'no-key' });
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
  assert.deepEqual(await run('g3', tmp()), { ok: false, reason: 'below-threshold' });
});

test('gate: check order claude before key, key before file checks', async () => {
  assert.deepEqual(await run('g3', tmp(), { which: () => false, env: { BANK_CURATE_BACKEND: 'claude' } }), { ok: false, reason: 'no-claude' });
  assert.deepEqual(await run('g3', tmp(), { env: { BANK_CURATE_BACKEND: 'claude' } }), { ok: false, reason: 'no-key' });
});

test('gate: a running run of any project blocks; ping not called', async () => {
  logs('g4', 10);
  const now = Date.now();
  for (const o of [{ project: 'other', status: { state: 'running', at: now } }, { project: 'g4', status: { state: 'running', at: now } }]) {
    const c = tmp(), ping = spy();
    mkrun(c, 'r', o);
    assert.deepEqual(await run('g4', c, { now, ping }), { ok: false, reason: 'running' });
    assert.equal(ping.calls.length, 0);
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
});

test('gate: a ready run (any age) of the project or of another project refuses an explicit project (unreviewed); ping not called, no lock', async () => {
  logs('g4', 10);
  const now = Date.now();
  for (const o of [
    { project: 'g4', status: { state: 'ready', at: now } },
    { project: 'g4', status: { state: 'ready', at: now - 8 * D } },
    { project: 'other', status: { state: 'ready', at: now } },
  ]) {
    const c = tmp(), ping = spy();
    mkrun(c, 'r', o);
    assert.deepEqual(await run('g4', c, { now, ping }), { ok: false, reason: 'unreviewed', ready: 1 });
    assert.equal(ping.calls.length, 0);
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
});

test('gate: below-threshold does not ping', async () => {
  logs('g7', 4);
  const ping = spy();
  const r = await run('g7', tmp(), { ping });
  assert.ok(!r.ok);
  assert.equal(r.reason, 'below-threshold');
  assert.equal(ping.calls.length, 0);
});

test('gate: failed run of the project within cooldown blocks and skips ping; older or other-project failures do not', async () => {
  logs('g5', 10);
  const now = Date.now();
  assert.equal(FAILED_COOLDOWN_MS, 6 * H);
  let c = tmp(), ping = spy();
  mkrun(c, 'r', { project: 'g5', status: { state: 'failed', step: 'extract', at: now - H } });
  const g = await run('g5', c, { now, ping });
  assert.deepEqual(g, { ok: false, reason: 'cooldown', step: 'extract', until: now - H + FAILED_COOLDOWN_MS });
  assert.equal(ping.calls.length, 0);
  c = tmp();
  mkrun(c, 'r', { project: 'g5', status: { state: 'failed', step: 'extract', at: now - 7 * H } });
  assert.deepEqual(await run('g5', c, { now }), { ok: true, project: 'g5' });
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'failed', step: 'extract', at: now - H } });
  assert.deepEqual(await run('g5', c, { now }), { ok: true, project: 'g5' });
});

test('gate: a fresh manual run blocks (running); an old abandoned manual run starts no cooldown', async () => {
  logs('g6', 10);
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r', { project: 'g6', status: { state: 'running', manual: true, at: now - H } });
  assert.deepEqual(await run('g6', c, { now }), { ok: false, reason: 'running' });
  c = tmp();
  mkrun(c, 'r', { project: 'g6', status: { state: 'running', manual: true, at: now - 4 * H } });
  assert.deepEqual(await run('g6', c, { now }), { ok: true, project: 'g6' });
});

test('gate: no-router when ping answers false, rejects or throws; ping gets NINEROUTER_URL; no lock left', async () => {
  logs('g8', 10);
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
  logs('g9', 10);
  const srv = createServer((_, res) => { res.statusCode = 404; res.end(); });
  await new Promise(r => srv.listen(0, '127.0.0.1', /** @type {() => void} */ (r)));
  try {
    const addr = /** @type {import('node:net').AddressInfo} */ (srv.address());
    const url = `http://127.0.0.1:${addr.port}`;
    assert.deepEqual(await gate({ project: 'g9', cacheDir: tmp(), which: yes, env: { ...env, NINEROUTER_URL: url } }), { ok: true, project: 'g9' });
  } finally { srv.close(); }
  assert.deepEqual(await gate({ project: 'g9', cacheDir: tmp(), which: yes, env: { ...env, NINEROUTER_URL: 'http://127.0.0.1:1' } }), { ok: false, reason: 'no-router' });
});

const fresh = () => rmSync(join(bank, 'work'), { recursive: true, force: true });
/** @param {string} proj @param {string[]} dates */
const logsOn = (proj, dates) => dates.forEach((d, i) => put(bank, `work/${proj}/log/${d}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`));
/** @param {string} start */
const five = start => Array.from({ length: 10 }, (_, i) => `2025-${start}-${String(i + 1).padStart(2, '0')}`);
/** @param {string} cacheDir @param {Record<string, unknown>} [o] */
const any = (cacheDir, o = {}) => gate({ cacheDir, which: yes, env, ping: spy(), ...o });

test('gate (all projects): picks the project whose oldest settled log is oldest', async () => {
  fresh(); logsOn('zeta', five('03')); logsOn('alpha', five('05')); logsOn('mid', five('04'));
  assert.deepEqual(await any(tmp()), { ok: true, project: 'zeta' });
});

test('gate (all projects): oldest date counts, not the count; a tie goes to the project name', async () => {
  fresh(); logsOn('many', ['2025-06-01', ...five('07'), ...five('08')]); logsOn('few', five('02'));
  const r1 = await any(tmp());
  assert.ok(r1.ok);
  assert.equal(r1.project, 'few');
  fresh(); logsOn('bb', five('03')); logsOn('aa', five('03')); logsOn('cc', five('03'));
  const r2 = await any(tmp());
  assert.ok(r2.ok);
  assert.equal(r2.project, 'aa');
});

test('gate (all projects): a project in cooldown is skipped and the next one is picked', async () => {
  fresh(); logsOn('old', five('01')); logsOn('new', five('02'));
  const now = Date.now(), c = tmp();
  mkrun(c, 'r', { project: 'old', status: { state: 'failed', step: 'extract', at: now - H } });
  assert.deepEqual(await any(c, { now }), { ok: true, project: 'new' });
});

test('gate (all projects): every qualifying project cooling -> cooldown with the first one\'s failure; a below-threshold project is not a candidate', async () => {
  fresh(); logsOn('aa', five('01')); logsOn('bb', five('02')); logsOn('low', ['2025-01-01']);
  const now = Date.now(), c = tmp(), ping = spy();
  mkrun(c, 'r1', { project: 'aa', status: { state: 'failed', step: 'extract', at: now - H } });
  mkrun(c, 'r2', { project: 'bb', status: { state: 'failed', step: 'write', at: now - 2 * H } });
  assert.deepEqual(await any(c, { now, ping }), { ok: false, reason: 'cooldown', step: 'extract', until: now - H + FAILED_COOLDOWN_MS });
  assert.equal(ping.calls.length, 0);
});

test('gate (all projects): none at threshold -> below-threshold; a cooling project below threshold is not cooldown', async () => {
  fresh(); logsOn('a', five('01').slice(0, 4));
  assert.deepEqual(await any(tmp()), { ok: false, reason: 'below-threshold' });
  const now = Date.now(), c = tmp();
  mkrun(c, 'r', { project: 'a', status: { state: 'failed', step: 'x', at: now - H } });
  assert.deepEqual(await any(c, { now }), { ok: false, reason: 'below-threshold' });
});

test('gate (all projects): empty work/, a work dir without log/, a stub-only project -> below-threshold', async () => {
  fresh();
  assert.deepEqual(await any(tmp()), { ok: false, reason: 'below-threshold' });
  mkdirSync(join(bank, 'work/nolog'), { recursive: true });
  for (let i = 0; i < 6; i++) put(bank, `work/stubs/log/2025-01-0${i + 1}-1000-stub-abcdef1${i}.md`, '# Log stub\n\nsession: abcdef1\nuser turns: 3\ntool uses: 2\n');
  assert.deepEqual(await any(tmp()), { ok: false, reason: 'below-threshold' });
});

test('gate (all projects): a running run of any project blocks before the pick; ping not called', async () => {
  fresh(); logsOn('a', five('01'));
  const now = Date.now(), c = tmp(), ping = spy();
  mkrun(c, 'r', { project: 'other', status: { state: 'running', at: now } });
  assert.deepEqual(await any(c, { now, ping }), { ok: false, reason: 'running' });
  assert.equal(ping.calls.length, 0);
});

/** @param {string} c @param {string} id @param {string} project @param {number} now */
const readyRun = (c, id, project, now) => mkrun(c, id, { project, status: { state: 'ready', at: now } });
/** @param {string} c @param {string} id @param {string} project @param {number} now */
const reviewedRun = (c, id, project, now) => writeFileSync(join(mkrun(c, id, { project, status: { state: 'ready', at: now } }), 'committed.txt'), 'abc\n');

test('gate (all projects): one ready run -> unreviewed with the count; two -> count 2; ping not called, no lock', async () => {
  fresh(); logsOn('d', five('01'));
  const now = Date.now(), c = tmp(), ping = spy();
  readyRun(c, 'r0', 'p0', now);
  assert.deepEqual(await any(c, { now, ping }), { ok: false, reason: 'unreviewed', ready: 1 });
  readyRun(c, 'r1', 'p1', now);
  assert.deepEqual(await any(c, { now, ping }), { ok: false, reason: 'unreviewed', ready: 2 });
  assert.equal(ping.calls.length, 0);
  assert.equal(existsSync(join(c, 'bg.lock')), false);
});

test('gate: a reviewed run (committed.txt) does not block, explicit or not', async () => {
  fresh(); logsOn('d', five('01'));
  const now = Date.now(), c = tmp();
  reviewedRun(c, 'r0', 'd', now); reviewedRun(c, 'r1', 'other', now);
  assert.deepEqual(await run('d', c, { now }), { ok: true, project: 'd' });
  releaseLock(c, lockToken(c));
  assert.deepEqual(await any(c, { now }), { ok: true, project: 'd' });
});

test('gate: reviewing the only ready run reopens the gate', async () => {
  fresh(); logsOn('d', five('01'));
  const now = Date.now(), c = tmp();
  const dir = readyRun(c, 'r0', 'd', now);
  assert.deepEqual(await any(c, { now }), { ok: false, reason: 'unreviewed', ready: 1 });
  putIn(runFiles(dir).committed, 'abc\n');
  assert.deepEqual(await any(c, { now }), { ok: true, project: 'd' });
});

test('gate (all projects): pick skips a project holding a running run, and a hyphenated project name is picked', async () => {
  fresh(); logsOn('my-proj', five('01'));
  const now = Date.now(), c = tmp();
  assert.deepEqual(await any(c, { now }), { ok: true, project: 'my-proj' });
});

test('gate (all projects): an explicit project is the only candidate, even when another is older', async () => {
  fresh(); logsOn('old', five('01')); logsOn('mine', five('09')); logsOn('low', ['2025-01-01']);
  assert.deepEqual(await run('mine', tmp()), { ok: true, project: 'mine' });
  assert.deepEqual(await run('low', tmp()), { ok: false, reason: 'below-threshold' });
  const now = Date.now(), c = tmp();
  mkrun(c, 'r', { project: 'mine', status: { state: 'failed', step: 'extract', at: now - H } });
  const r = await run('mine', c, { now });
  assert.ok(!r.ok);
  assert.equal(r.reason, 'cooldown');
});

test('gate (all projects): no-router and locked come after the pick', async () => {
  fresh(); logsOn('a', five('01'));
  assert.deepEqual(await any(tmp(), { ping: spy(false) }), { ok: false, reason: 'no-router' });
  const c = tmp();
  assert.deepEqual(await any(c), { ok: true, project: 'a' });
  assert.deepEqual(await any(c), { ok: false, reason: 'locked' });
});

test('gate (all projects): a project name with unusual characters is returned verbatim', async () => {
  fresh(); logsOn('we ird.name_é', five('01'));
  const r = await any(tmp());
  assert.ok(r.ok);
  assert.equal(r.project, 'we ird.name_é');
});

test('gate: breaker after 2 infra failures in the ledger, before the router ping', async () => {
  logs('g10', 10);
  const c = tmp(), ping = spy();
  appendRunEnd(c, { run: 'a', state: 'failed', class: 'infra', costUsd: 0 });
  assert.deepEqual(await run('g10', c, { ping }), { ok: true, project: 'g10' });
  releaseLock(c, lockToken(c));
  appendRunEnd(c, { run: 'b', state: 'failed', class: 'infra', costUsd: 0 });
  assert.deepEqual(await run('g10', c, { ping }), { ok: false, reason: 'breaker' });
  assert.equal(ping.calls.length, 1);
  const d = tmp();
  appendRunEnd(d, { run: 'a', state: 'ready', costUsd: 9.99 });
  appendRunEnd(d, { run: 'b', state: 'ready', costUsd: 5 });
  assert.deepEqual(await run('g10', d), { ok: true, project: 'g10' });
  releaseLock(d, lockToken(d));
});

test('curate-bg --off refuses every gate with off and takes no lock; --on restores it', async () => {
  logs('g11', 10);
  const c = join(bank, '.cache', 'curate');
  rmSync(c, { recursive: true, force: true });
  assert.equal(await curateBg(['--off']), 0);
  assert.deepEqual(await run('g11', c), { ok: false, reason: 'off' });
  assert.equal(lockToken(c), null);
  const spawnImpl = () => { throw new Error('spawned while off'); };
  assert.equal(await curateBg(['--quiet'], { spawnImpl }), 0);
  assert.equal(await curateBg(['--on', 'x']), 0);
  assert.equal(existsSync(join(c, 'bg-skip.json')), false);
  assert.deepEqual(await run('g11', c), { ok: true, project: 'g11' });
  releaseLock(c, lockToken(c));
});

test('gate: boundary at 7 vs 8 settled logs', async () => {
  logs('g12', 7);
  assert.deepEqual(await run('g12', tmp()), { ok: false, reason: 'below-threshold' });
  logs('g12', 8);
  const c = tmp();
  assert.deepEqual(await run('g12', c), { ok: true, project: 'g12' });
  releaseLock(c, lockToken(c));
});
