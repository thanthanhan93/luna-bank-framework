import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { tmp } from '../testkit.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import enqueue, { drain, injectFile, INJECT_MESSAGE_MAX } from './guard-inject-queue.mjs';

const MOD = new URL('./guard-inject-queue.mjs', import.meta.url).href;
const withTmpdir = async (dir, fn) => {
  const old = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  try { return await fn(); } finally { if (old === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = old; }
};
const ctxOf = (bank, sid = 'sess1234-abcd') => ({ sid, bank, project: 'p', now: new Date(2026, 10, 2, 10, 0, 0) });
const fire = (id, message, version = '0a1b2c3d') => ({ id, message, version });
const queued = dir => readdirSync(dir).filter(f => f.startsWith('bank-guard-inject-'));
const run = (code, env) => new Promise((resolve, reject) => execFile(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...env } }, (err, stdout) => err ? reject(err) : resolve(stdout)));

test('injectFile: lives under $TMPDIR as bank-guard-inject-<sid>', async () => {
  const dir = tmp();
  await withTmpdir(dir, () => {
    assert.equal(dirname(injectFile('s1')), tmpdir());
    assert.equal(basename(injectFile('s1')), 'bank-guard-inject-s1');
    assert.equal(tmpdir(), dir);
  });
});

test('enqueue queues a message and returns pending; drain returns it as {id, message}', async () => {
  const dir = tmp(); const bank = tmp(); const sid = 'sess1234-abcd';
  await withTmpdir(dir, async () => {
    assert.deepEqual(await enqueue(fire('g-one', 'Run the tests first'), ctxOf(bank, sid)), { result: 'pending' });
    assert.deepEqual(drain(sid), [{ id: 'g-one', message: 'Run the tests first' }]);
  });
});

test('drain takes once: a second drain is empty and the queue file is gone', async () => {
  const dir = tmp(); const sid = 'sess1234-abcd';
  await withTmpdir(dir, async () => {
    await enqueue(fire('g-one', 'hello'), ctxOf(tmp(), sid));
    assert.equal(drain(sid).length, 1);
    assert.deepEqual(drain(sid), []);
    assert.deepEqual(queued(dir), []);
  });
});

test('drain: missing queue, empty sid, undefined sid -> []', async () => {
  await withTmpdir(tmp(), () => {
    assert.deepEqual(drain('nothing-queued'), []);
    assert.deepEqual(drain(''), []);
    assert.deepEqual(drain(undefined), []);
  });
});

test('enqueue: message with quotes, newlines, tabs and unicode round-trips', async () => {
  const msg = 'say "hi"\nline two\t  é 日本語 😀   end';
  await withTmpdir(tmp(), async () => {
    await enqueue(fire('g-one', msg), ctxOf(tmp()));
    assert.deepEqual(drain('sess1234-abcd'), [{ id: 'g-one', message: msg }]);
  });
});

test('enqueue: empty or blank message -> failed no-message; missing id -> failed no-id; non-object fire -> failed bad-fire', async () => {
  const dir = tmp(); const bank = tmp();
  const table = [
    [fire('g', ''), 'no-message'], [fire('g', '   '), 'no-message'],
    [{ message: 'x' }, 'no-id'],
    [null, 'bad-fire'], [undefined, 'bad-fire'], ['str', 'bad-fire'],
  ];
  await withTmpdir(dir, async () => {
    for (const [f, detail] of table) assert.deepEqual(await enqueue(f, ctxOf(bank)), { result: 'failed', detail });
    assert.deepEqual(queued(dir), []);
    assert.deepEqual(readSignals(bank), []);
  });
});

test('enqueue: empty, missing or all-unicode sid -> failed no-sid, nothing queued', async () => {
  const dir = tmp(); const bank = tmp();
  await withTmpdir(dir, async () => {
    for (const sid of ['', undefined, '日本']) {
      assert.deepEqual(await enqueue(fire('g', 'x'), { ...ctxOf(bank), sid }), { result: 'failed', detail: 'no-sid' });
    }
    assert.deepEqual(queued(dir), []);
  });
});

test('enqueue: sid with path characters stays inside TMPDIR', async () => {
  const root = tmp(); const bank = tmp(); const dir = join(root, 'inner'); mkdirSync(dir);
  await withTmpdir(dir, async () => {
    assert.deepEqual(await enqueue(fire('g', 'x'), ctxOf(bank, '../../x')), { result: 'pending' });
    assert.deepEqual(readdirSync(dir), ['bank-guard-inject-x']);
    assert.deepEqual(readdirSync(root), ['inner']);
  });
});

test('enqueue: unwritable queue (TMPDIR missing) -> failed write, no throw, no pending record', async () => {
  const bank = tmp();
  await withTmpdir(join(tmp(), 'absent'), async () => {
    assert.deepEqual(await enqueue(fire('g', 'x'), ctxOf(bank)), { result: 'failed', detail: 'write' });
  });
  assert.deepEqual(readSignals(bank), []);
});

test('enqueue: message is clipped to INJECT_MESSAGE_MAX without half a surrogate', async () => {
  await withTmpdir(tmp(), async () => {
    await enqueue(fire('g', 'x'.repeat(INJECT_MESSAGE_MAX - 1) + '😀'), ctxOf(tmp()));
    const [e] = drain('sess1234-abcd');
    assert.equal(e.message.length, INJECT_MESSAGE_MAX - 1);
  });
});

test('drain keeps the latest message per guard id in first-seen order', async () => {
  await withTmpdir(tmp(), async () => {
    const c = ctxOf(tmp());
    await enqueue(fire('a', '1'), c); await enqueue(fire('b', '1'), c); await enqueue(fire('a', '2'), c);
    assert.deepEqual(drain(c.sid), [{ id: 'a', message: '2' }, { id: 'b', message: '1' }]);
  });
});

test("sessions are isolated: drain(s1) does not return s2's message", async () => {
  await withTmpdir(tmp(), async () => {
    const bank = tmp();
    await enqueue(fire('a', 'for s1'), ctxOf(bank, 's1'));
    await enqueue(fire('b', 'for s2'), ctxOf(bank, 's2'));
    assert.deepEqual(drain('s1'), [{ id: 'a', message: 'for s1' }]);
    assert.deepEqual(drain('s2'), [{ id: 'b', message: 'for s2' }]);
  });
});

test('enqueue records one pending signal per fire, drain one delivered per entry', async () => {
  await withTmpdir(tmp(), async () => {
    const bank = tmp(); const c = ctxOf(bank);
    await enqueue(fire('a', 'secret text one'), c); await enqueue(fire('a', 'secret text two'), c); await enqueue(fire('b', 'secret text three'), c);
    const pending = readSignals(bank);
    assert.equal(pending.length, 3);
    for (const r of pending) { assert.equal(r.kind, 'pending'); assert.equal(r.effect, 'inject'); assert.equal(r.version, '0a1b2c3d'); assert.ok(r.guard); }
    drain(c.sid, c);
    const all = readSignals(bank);
    const delivered = all.filter(r => r.kind === 'delivered');
    assert.equal(delivered.length, 2);
    for (const r of delivered) { assert.equal(r.effect, 'inject'); assert.equal(r.version, '0a1b2c3d'); }
    assert.ok(!JSON.stringify(all).includes('secret text'));
  });
});

test('drain without a bank delivers and records nothing, and a missing bank does not fail enqueue', async () => {
  await withTmpdir(tmp(), async () => {
    const bank = join(tmp(), 'absent');
    assert.deepEqual(await enqueue(fire('a', 'x'), ctxOf(bank)), { result: 'pending' });
    assert.deepEqual(drain('sess1234-abcd'), [{ id: 'a', message: 'x' }]);
    assert.equal(existsSync(bank), false);
  });
});

test('drain skips a torn or non-object line', async () => {
  const dir = tmp();
  await withTmpdir(dir, () => {
    const sid = 'sess1234-abcd';
    const ok = (id, message) => JSON.stringify({ id, message, version: 'v' });
    writeFileSync(injectFile(sid), [ok('g1', 'one'), '{"id":"g","mess', '[1]', '', ok('g2', 'two')].join('\n') + '\n');
    assert.deepEqual(drain(sid), [{ id: 'g1', message: 'one' }, { id: 'g2', message: 'two' }]);
  });
});

test('drain: missing queue file is silent (no stderr diagnostic)', async () => {
  const err = [];
  const orig = console.error; console.error = (...a) => err.push(a.join(' '));
  try { assert.deepEqual(drain('nothing-queued'), []); } finally { console.error = orig; }
  assert.deepEqual(err, []);
});

test('drain: real I/O failure (queue path is a directory -> read fails) logs exactly one stderr line and still returns []', async () => {
  const dir = tmp(); const sid = 'sess1234-abcd';
  await withTmpdir(dir, () => {
    mkdirSync(injectFile(sid)); // rename succeeds (dir->dir name), readFileSync then fails with EISDIR
    const err = [];
    const orig = console.error; console.error = (...a) => err.push(a.join(' '));
    let out;
    try { assert.doesNotThrow(() => { out = drain(sid); }); } finally { console.error = orig; }
    assert.deepEqual(out, []);
    assert.equal(err.length, 1);
    assert.match(err[0], /^bank guard: inject-queue drain: /);
  });
});

test('concurrent enqueue from separate processes loses and tears nothing', async () => {
  const dir = tmp(); const sid = 'sess1234-abcd';
  const CODE = `const { default: enqueue } = await import(process.env.INJ_MOD);
for (let i = 0; i < 10; i++) { const r = await enqueue({ id: 'g-' + process.env.INJ_TAG + '-' + i, message: 'm'.repeat(300), version: 'v' }, { sid: ${JSON.stringify(sid)} }); if (r.result !== 'pending') process.exit(3); }`;
  await Promise.all(Array.from({ length: 8 }, (_, n) => run(CODE, { INJ_MOD: MOD, TMPDIR: dir, INJ_TAG: String(n) })));
  await withTmpdir(dir, () => {
    const got = drain(sid);
    assert.equal(got.length, 80);
    assert.equal(new Set(got.map(e => e.id)).size, 80);
  });
});

test('concurrent drains from separate processes deliver each message exactly once', async () => {
  const dir = tmp(); const sid = 'sess1234-abcd';
  await withTmpdir(dir, async () => {
    for (let i = 0; i < 50; i++) await enqueue(fire('g-' + i, 'msg ' + i), { sid });
  });
  const CODE = `const { drain } = await import(process.env.INJ_MOD);
process.stdout.write(JSON.stringify(drain(${JSON.stringify(sid)})));`;
  const outs = await Promise.all(Array.from({ length: 6 }, () => run(CODE, { INJ_MOD: MOD, TMPDIR: dir })));
  const all = outs.flatMap(o => JSON.parse(o));
  assert.equal(all.length, 50);
  assert.equal(new Set(all.map(e => e.id)).size, 50);
  assert.deepEqual(queued(dir), []);
});
