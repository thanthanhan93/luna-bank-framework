import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { spawnBankBg } from './bg.mjs';

const BANK_MJS = fileURLToPath(new URL('../bank.mjs', import.meta.url));
const fake = () => {
  const calls = [];
  const spawnFn = (cmd, args, opts) => { const c = new EventEmitter(); c.unref = () => { c.unrefd = true; }; calls.push({ cmd, args, opts, c }); return c; };
  return { calls, spawnFn };
};

test('spawnBankBg: detached bank.mjs child, ignored stdio, inherited env, unref', async () => {
  const { calls, spawnFn } = fake();
  await spawnBankBg(['sync'], { label: 'bank sync --bg', spawnFn });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args, [BANK_MJS, 'sync']);
  assert.deepEqual(calls[0].opts, { detached: true, stdio: 'ignore', env: process.env });
  assert.equal(calls[0].c.unrefd, true);
});

test('spawnBankBg: waits bg_settle_ms only when wait is set', async () => {
  const { spawnFn } = fake();
  const prev = process.env.BANK_BG_SETTLE_MS;
  process.env.BANK_BG_SETTLE_MS = '120';
  try {
    let t = Date.now();
    await spawnBankBg(['x'], { label: 'l', spawnFn });
    assert.ok(Date.now() - t < 100, 'no wait by default');
    t = Date.now();
    await spawnBankBg(['x'], { label: 'l', wait: true, spawnFn });
    assert.ok(Date.now() - t >= 110, 'waits when asked');
  } finally { if (prev === undefined) delete process.env.BANK_BG_SETTLE_MS; else process.env.BANK_BG_SETTLE_MS = prev; }
});

test('spawnBankBg: spawn error event and sync throw print "<label>: <message>"', async () => {
  const errs = [];
  const orig = console.error;
  console.error = m => errs.push(m);
  try {
    const { calls, spawnFn } = fake();
    await spawnBankBg(['x'], { label: 'bank: foo', spawnFn });
    calls[0].c.emit('error', new Error('boom'));
    await spawnBankBg(['x'], { label: 'bank: foo', spawnFn: () => { throw new Error('thrown'); } });
  } finally { console.error = orig; }
  assert.deepEqual(errs, ['bank: foo: boom', 'bank: foo: thrown']);
});
