import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, put, mkbank } from '../../testkit.mjs';
import { writeJson } from '../../infra/util.mjs';

// One fixture bank per file: the bank root is pinned from MEMORY_BANK at first import (gate counts the bank's logs).
const bank = mkbank();
process.env.MEMORY_BANK = bank;
const { gate, GATE_SKIP_NOTICE } = await import('./bg.mjs');
const { releaseLock, LOCK_STALE_MS } = await import('../../infra/lock.mjs');
const { FAILED_COOLDOWN_MS, RUN_STALE_MS, READY_CAP, appendRunEnd } = await import('../../entity/run-state.mjs');

const H = 36e5, D = 864e5;
const mkrun = (cache, id, { project = 'p', status, files = ['a.md'] } = {}) => {
  const d = join(cache, id);
  mkdirSync(d, { recursive: true });
  writeJson(join(d, 'units.json'), { project, files: Object.fromEntries(files.map(f => [f, 'h'])) });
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
  assert.deepEqual(GATE_SKIP_NOTICE, ['no-claude', 'no-key', 'no-router', 'budget', 'breaker']);
});

test('gate: ok holds the lock; second call locked; release frees it', async () => {
  logs('g1', 5);
  const c = tmp();
  assert.deepEqual(await run('g1', c), { ok: true, project: 'g1' });
  assert.deepEqual(await run('g1', c), { ok: false, reason: 'locked' });
  releaseLock(c);
  assert.deepEqual(await run('g1', c), { ok: true, project: 'g1' });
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

test('gate: a running run of any project blocks; ping not called', async () => {
  logs('g4', 5);
  const now = Date.now();
  for (const o of [{ project: 'other', status: { state: 'running', at: now } }, { project: 'g4', status: { state: 'running', at: now } }]) {
    const c = tmp(), ping = spy();
    mkrun(c, 'r', o);
    assert.deepEqual(await run('g4', c, { now, ping }), { ok: false, reason: 'running' });
    assert.equal(ping.calls.length, 0);
    assert.equal(existsSync(join(c, 'bg.lock')), false);
  }
});

test('gate: a ready run (any age) of the project or of another project does not block an explicit project with enough logs outside the run', async () => {
  logs('g4', 5);
  const now = Date.now();
  for (const o of [
    { project: 'g4', status: { state: 'ready', at: now } },
    { project: 'g4', status: { state: 'ready', at: now - 8 * D } },
    { project: 'other', status: { state: 'ready', at: now } },
  ]) {
    const c = tmp();
    mkrun(c, 'r', o);
    assert.deepEqual(await run('g4', c, { now }), { ok: true, project: 'g4' });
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
  assert.deepEqual(await run('g5', c, { now }), { ok: true, project: 'g5' });
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'failed', step: 'extract', at: now - H } });
  assert.deepEqual(await run('g5', c, { now }), { ok: true, project: 'g5' });
});

test('gate: a fresh manual run blocks (running); an old abandoned manual run starts no cooldown', async () => {
  logs('g6', 5);
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r', { project: 'g6', status: { state: 'running', manual: true, at: now - H } });
  assert.deepEqual(await run('g6', c, { now }), { ok: false, reason: 'running' });
  c = tmp();
  mkrun(c, 'r', { project: 'g6', status: { state: 'running', manual: true, at: now - 3 * H } });
  assert.deepEqual(await run('g6', c, { now }), { ok: true, project: 'g6' });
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
    assert.deepEqual(await gate({ project: 'g9', cacheDir: tmp(), which: yes, env: { ...env, NINEROUTER_URL: url } }), { ok: true, project: 'g9' });
  } finally { srv.close(); }
  assert.deepEqual(await gate({ project: 'g9', cacheDir: tmp(), which: yes, env: { ...env, NINEROUTER_URL: 'http://127.0.0.1:1' } }), { ok: false, reason: 'no-router' });
});

// All-project pick: no `project` -> candidates are every dir under work/. The bank is shared in this file, so each test starts from an empty work/.
const fresh = () => rmSync(join(bank, 'work'), { recursive: true, force: true });
const logsOn = (proj, dates) => dates.forEach((d, i) => put(bank, `work/${proj}/log/${d}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`));
const five = start => Array.from({ length: 5 }, (_, i) => `2025-${start}-0${i + 1}`);
const any = (cacheDir, o = {}) => gate({ cacheDir, which: yes, env, ping: spy(), ...o });

test('gate (all projects): picks the project whose oldest settled log is oldest', async () => {
  fresh(); logsOn('zeta', five('03')); logsOn('alpha', five('05')); logsOn('mid', five('04'));
  assert.deepEqual(await any(tmp()), { ok: true, project: 'zeta' });
});

test('gate (all projects): oldest date counts, not the count; a tie goes to the project name', async () => {
  fresh(); logsOn('many', ['2025-06-01', ...five('07'), ...five('08')]); logsOn('few', five('02'));
  assert.equal((await any(tmp())).project, 'few');
  fresh(); logsOn('bb', five('03')); logsOn('aa', five('03')); logsOn('cc', five('03'));
  assert.equal((await any(tmp())).project, 'aa');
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

const readyRun = (c, id, project, now) => mkrun(c, id, { project, status: { state: 'ready', at: now } });

test('gate (all projects): ready runs of A and B hold all their logs, C qualifies -> picks C; a ready run holding all of its project\'s logs does not re-pick it', async () => {
  fresh(); logsOn('a', five('01')); logsOn('b', five('02')); logsOn('c', five('03'));
  const now = Date.now(), c = tmp(), held = start => Array.from({ length: 5 }, (_, i) => `2025-${start}-0${i + 1}-1000-l${i}.md`);
  mkrun(c, 'r1', { project: 'a', files: held('01'), status: { state: 'ready', at: now } });
  mkrun(c, 'r2', { project: 'b', files: held('02'), status: { state: 'ready', at: now } });
  assert.deepEqual(await any(c, { now }), { ok: true, project: 'c' });
  fresh(); logsOn('a', five('01'));
  const c2 = tmp(); mkrun(c2, 'r1', { project: 'a', files: held('01'), status: { state: 'ready', at: now } });
  assert.deepEqual(await any(c2, { now }), { ok: false, reason: 'below-threshold' });
});

// 7 settled logs; the ready run holds the first `held` of them.
const heldRun = (c, project, held, now) => {
  const dates = Array.from({ length: 7 }, (_, i) => `2025-01-0${i + 1}`);
  logsOn(project, dates);
  mkrun(c, 'r', { project, files: dates.slice(0, held).map((d, i) => `${d}-1000-l${i}.md`), status: { state: 'ready', at: now } });
};

test('gate: a project with a ready run and CURATE_AT settled logs outside it is picked, explicit or not', async () => {
  fresh();
  const now = Date.now(), c = tmp();
  heldRun(c, 'again', 2, now);
  assert.deepEqual(await run('again', c, { now }), { ok: true, project: 'again' });
  const c2 = tmp(); mkrun(c2, 'r', { project: 'again', files: ['2025-01-01-1000-l0.md', '2025-01-02-1000-l1.md'], status: { state: 'ready', at: now } });
  assert.deepEqual(await any(c2, { now }), { ok: true, project: 'again' });
});

test('gate: logs held by the ready run do not count toward CURATE_AT -> below-threshold', async () => {
  fresh();
  const now = Date.now(), c = tmp(), ping = spy();
  heldRun(c, 'again', 3, now);
  assert.deepEqual(await run('again', c, { now, ping }), { ok: false, reason: 'below-threshold' });
  assert.deepEqual(await any(c, { now, ping }), { ok: false, reason: 'below-threshold' });
  assert.equal(ping.calls.length, 0);
});

test('gate: READY_CAP ready runs refuse an explicit project that has enough logs outside them', async () => {
  fresh(); logsOn('d', five('01'));
  const now = Date.now(), c = tmp(), ping = spy();
  Array.from({ length: READY_CAP }, (_, i) => `p${i}`).forEach((p, i) => readyRun(c, `r${i}`, p, now));
  assert.deepEqual(await run('d', c, { now, ping }), { ok: false, reason: 'unreviewed', ready: READY_CAP });
  assert.equal(ping.calls.length, 0);
});

test('gate (all projects): READY_CAP ready runs -> unreviewed with the count, ping not called; one fewer picks the next', async () => {
  assert.equal(READY_CAP, 5);
  fresh(); logsOn('d', five('01'));
  const now = Date.now(), c = tmp(), ping = spy();
  Array.from({ length: READY_CAP }, (_, i) => `p${i}`).forEach((p, i) => readyRun(c, `r${i}`, p, now));
  assert.deepEqual(await any(c, { now, ping }), { ok: false, reason: 'unreviewed', ready: READY_CAP });
  assert.equal(ping.calls.length, 0);
  assert.equal(existsSync(join(c, 'bg.lock')), false);
  const c2 = tmp(); Array.from({ length: READY_CAP - 1 }, (_, i) => `p${i}`).forEach((p, i) => readyRun(c2, `r${i}`, p, now));
  assert.deepEqual(await any(c2, { now }), { ok: true, project: 'd' });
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
  assert.equal((await run('mine', c, { now })).reason, 'cooldown');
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
  assert.equal((await any(tmp())).project, 'we ird.name_é');
});

test('gate: breaker after 2 infra failures in the ledger; budget when the day spend reaches the cap; both before the router ping', async () => {
  logs('g10', 5);
  const c = tmp(), ping = spy();
  appendRunEnd(c, { run: 'a', state: 'failed', class: 'infra', costUsd: 0 });
  assert.deepEqual(await run('g10', c, { ping }), { ok: true, project: 'g10' });
  releaseLock(c);
  appendRunEnd(c, { run: 'b', state: 'failed', class: 'infra', costUsd: 0 });
  assert.deepEqual(await run('g10', c, { ping }), { ok: false, reason: 'breaker' });
  assert.equal(ping.calls.length, 1);
  const d = tmp();
  appendRunEnd(d, { run: 'a', state: 'ready', costUsd: 9.99 });
  assert.deepEqual(await run('g10', d), { ok: true, project: 'g10' });
  releaseLock(d);
  appendRunEnd(d, { run: 'b', state: 'ready', costUsd: 0.02 });
  assert.deepEqual(await run('g10', d), { ok: false, reason: 'budget' });
  assert.deepEqual(await run('g10', d, { env: { ...env, BANK_CURATE_DAILY_CENTS: '2000' } }), { ok: true, project: 'g10' });
  releaseLock(d);
});
