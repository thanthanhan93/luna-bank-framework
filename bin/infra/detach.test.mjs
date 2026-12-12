import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { trackedSpawn } from '../testkit/proc.mjs';
import { readFileSync } from 'node:fs';
import { allowedEnv, spawnDetached, detachBg, RUN_ID_ENV } from './detach.mjs';

const fakeChild = () => {
  /** @type {string[]} */
  const written = [];
  const stdin = Object.assign(new EventEmitter(), { end(/** @type {string} */ s) { written.push(s); } });
  const c = Object.assign(new EventEmitter(), { unrefs: 0, written, stdin, unref() { this.unrefs++; } });
  return c;
};
/** @param {ReturnType<typeof fakeChild>} child */
const recorder = child => {
  /** @type {Array<{ cmd: string, args: string[], opts: any }>} */
  const calls = [];
  const fn = Object.assign(/** @type {any} */ ((/** @type {string} */ cmd, /** @type {string[]} */ args, /** @type {any} */ opts) => { calls.push({ cmd, args, opts }); return child; }), { calls });
  return fn;
};

test('allowedEnv drops an unlisted var and keeps PATH, BANK_* and MEMORY_BANK', () => {
  const env = allowedEnv({ PATH: '/bin', BANK_X: '1', MEMORY_BANK: '/b', SECRET_TOKEN: 'x', LC_ALL: 'C' });
  assert.deepEqual(env, { PATH: '/bin', BANK_X: '1', MEMORY_BANK: '/b', LC_ALL: 'C', ...(process.env[RUN_ID_ENV] ? { [RUN_ID_ENV]: process.env[RUN_ID_ENV] } : {}) });
});

test('allowedEnv keeps every env override named in config/defaults.json', () => {
  const names = [...readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8').matchAll(/"env":\s*"([A-Z0-9_]+)"/g)].map(m => m[1]);
  assert.ok(names.length > 0);
  const dropped = names.filter(n => allowedEnv({ [n]: 'v' })[n] !== 'v');
  assert.deepEqual(dropped, []);
});

test('allowedEnv keeps the variables detectCli and detectSession read', () => {
  const names = ['ANTIGRAVITY_AGENT', 'ANTIGRAVITY_CONVERSATION_ID', 'AGY', 'OPENCODE', 'OPENCODE_CLIENT', 'OPENCODE_PID', 'OPENCODE_SESSION_ID', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID'];
  assert.deepEqual(names.filter(n => allowedEnv({ [n]: 'v' })[n] !== 'v'), []);
});

test('detach.mjs imports node: builtins only', () => {
  const src = readFileSync(new URL('./detach.mjs', import.meta.url), 'utf8');
  const specs = [...src.matchAll(/^import\s.*?from\s+'([^']+)'/gm)].map(m => m[1]);
  assert.ok(specs.length > 0);
  assert.deepEqual(specs.filter(sp => !sp.startsWith('node:')), []);
});

test('allowedEnv extra adds unfiltered and undefined deletes', () => {
  const env = allowedEnv({ PATH: '/bin', BANK_X: '1' }, { CUSTOM: 'y', BANK_X: undefined });
  assert.equal(env.CUSTOM, 'y');
  assert.equal('BANK_X' in env, false);
  assert.equal(env.PATH, '/bin');
});

test('allowedEnv carries the run tag from process.env when source lacks it', () => {
  const prev = process.env[RUN_ID_ENV];
  process.env[RUN_ID_ENV] = '12-34';
  try {
    assert.equal(allowedEnv({ PATH: '/bin' })[RUN_ID_ENV], '12-34');
    assert.equal(allowedEnv({ [RUN_ID_ENV]: '5-6' })[RUN_ID_ENV], '5-6');
  } finally { if (prev === undefined) delete process.env[RUN_ID_ENV]; else process.env[RUN_ID_ENV] = prev; }
});

test('spawnDetached forces detached and passes cwd, stdio and the filtered env to the injected spawn', () => {
  const fn = recorder(fakeChild());
  spawnDetached('x', ['a'], { cwd: '/w', env: { PATH: '/bin', NOPE: '1' }, extraEnv: { BANK_Y: '2' }, stdio: ['ignore', 'pipe', 'pipe'], spawnFn: fn });
  const { cmd, args, opts } = fn.calls[0];
  assert.equal(cmd, 'x');
  assert.deepEqual(args, ['a']);
  assert.equal(opts.detached, true);
  assert.equal(opts.cwd, '/w');
  assert.deepEqual(opts.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(opts.env.NOPE, undefined);
  assert.equal(opts.env.BANK_Y, '2');
  assert.equal(opts.env.PATH, '/bin');
});

test('detachBg writes input, ends stdin, unrefs and returns the child', () => {
  const child = fakeChild();
  const fn = recorder(child);
  const r = detachBg('x', [], { input: '{"a":1}', spawnFn: fn });
  assert.equal(r, child);
  assert.deepEqual(child.written, ['{"a":1}']);
  assert.equal(child.unrefs, 1);
  assert.deepEqual(fn.calls[0].opts.stdio, ['pipe', 'ignore', 'ignore']);
  assert.equal(fn.calls[0].opts.detached, true);
});

test('detachBg without input uses ignored stdio', () => {
  const fn = recorder(fakeChild());
  detachBg('x', [], { spawnFn: fn });
  assert.equal(fn.calls[0].opts.stdio, 'ignore');
});

test('detachBg reports an emitted error and a spawn throw to onError', () => {
  const child = fakeChild();
  /** @type {string[]} */
  const errs = [];
  detachBg('x', [], { spawnFn: recorder(child), onError: e => errs.push(e.message) });
  child.emit('error', new Error('emitted'));
  const r = detachBg('x', [], { spawnFn: /** @type {any} */ (() => { throw new Error('thrown'); }), onError: e => errs.push(e.message) });
  assert.equal(r, null);
  assert.deepEqual(errs, ['emitted', 'thrown']);
  child.emit('error', new Error('again'));
});

test('a real detached child receives the run tag through the allowlist', async () => {
  const c = spawnDetached(process.execPath, ['-e', 'console.log(process.env.BANK_TEST_RUN_ID)'], { env: { PATH: process.env.PATH, [RUN_ID_ENV]: '77-88' }, stdio: ['ignore', 'pipe', 'ignore'], spawnFn: trackedSpawn });
  let out = '';
  /** @type {import('node:stream').Readable} */ (c.stdout).on('data', d => { out += d; });
  await new Promise(r => c.on('close', r));
  assert.equal(out.trim(), '77-88');
});
