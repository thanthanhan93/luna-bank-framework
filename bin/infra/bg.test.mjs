import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { allowedEnv } from './detach.mjs';
import { spawnBankBg } from './bg.mjs';

const BANK_MJS = fileURLToPath(new URL('../bank.mjs', import.meta.url));
const fake = () => {
  /** @type {{ cmd: string, args: string[], opts: unknown, c: EventEmitter & { unref?: () => void, unrefd?: boolean } }[]} */
  const calls = [];
  /** @param {string} cmd @param {string[]} args @param {unknown} opts @returns {EventEmitter & { unref?: () => void, unrefd?: boolean }} */
  const spawnImpl = (cmd, args, opts) => {
    const c = /** @type {EventEmitter & { unref?: () => void, unrefd?: boolean }} */ (new EventEmitter());
    c.unref = () => { c.unrefd = true; };
    calls.push({ cmd, args, opts, c });
    return c;
  };
  const spawnFn = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (spawnImpl));
  return { calls, spawnFn };
};

test('spawnBankBg: detached bank.mjs child, ignored stdio, inherited env, unref', async () => {
  const { calls, spawnFn } = fake();
  await spawnBankBg(['sync'], { label: 'bank sync --bg', spawnFn });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args, [BANK_MJS, 'sync']);
  assert.deepEqual(calls[0].opts, { detached: true, stdio: 'ignore', env: allowedEnv(process.env) });
  assert.equal(calls[0].c.unrefd, true);
});

test('spawnBankBg: waits bg_settle_ms only when wait is set', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { spawnFn } = fake();
  const prev = process.env.BANK_BG_SETTLE_MS;
  process.env.BANK_BG_SETTLE_MS = '120';
  try {
    await spawnBankBg(['x'], { label: 'l', spawnFn });
    let settled = false;
    const p = spawnBankBg(['x'], { label: 'l', wait: true, spawnFn }).then(() => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false, 'waits when asked');
    t.mock.timers.tick(119);
    await Promise.resolve();
    assert.equal(settled, false, 'does not settle before bg_settle_ms');
    t.mock.timers.tick(1);
    await p;
    assert.equal(settled, true, 'settles at bg_settle_ms');
  } finally {
    t.mock.timers.reset();
    if (prev === undefined) delete process.env.BANK_BG_SETTLE_MS; else process.env.BANK_BG_SETTLE_MS = prev;
  }
});

test('spawnBankBg: spawn error event and sync throw print "<label>: <message>"', async () => {
  /** @type {string[]} */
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
