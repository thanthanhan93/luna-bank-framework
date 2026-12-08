import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const repoFW = resolve(HERE, '../../..');
const FW = process.env.BANK_FRAMEWORK || (existsSync(join(repoFW, 'bin/bank.mjs')) ? repoFW : join(homedir(), '.config/luna-bank/framework'));
const load = rel => import(pathToFileURL(join(FW, rel)).href);
const { tmp } = await load('bin/testkit.mjs');
const { runFixtures } = await load('bin/feature/guard/guard-check.mjs');
const ENV = 'BANK_AUTO_MODE_TTL_MS';
const ENV_EVERY = 'BANK_AUTO_MODE_EVERY';

// Calls check.mjs directly; env is set and restored around the call (the import is cached).
const setEnv = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
const run = async (event, dir, ttl, every) => {
  const old = process.env[ENV];
  const oldEvery = process.env[ENV_EVERY];
  setEnv(ENV, ttl);
  setEnv(ENV_EVERY, every);
  try {
    return (await import('./check.mjs')).default(event, { state: { dir } });
  } finally {
    setEnv(ENV, old);
    setEnv(ENV_EVERY, oldEvery);
  }
};
// Fires of n read events in a row.
const fires = async (n, dir, every, sid = 's1', extra = {}) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push((await run({ ...read(sid), ...extra }, dir, undefined, every)).fire);
  return out;
};
const bash = (command, sid = 's1', extra = {}) => ({
  hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'Bash', tool_input: { command }, ...extra,
});
const read = (sid = 's1') => ({ hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'Read', tool_input: { file_path: '/x' } });

test('fixtures pass', async () => {
  const r = await runFixtures({ id: 'auto-mode-override', scope: 'global', dir: HERE, fm: { event: 'after-tool', effect: 'inject' } });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('on sets the flag and fires; later tools fire; off clears, then no fire', async () => {
  const dir = tmp();
  assert.equal((await run(bash('echo auto-mode-on'), dir)).fire, true);
  assert.equal(existsSync(join(dir, 'on-s1')), true);
  assert.equal((await run(read(), dir, undefined, '1')).fire, true);
  assert.equal((await run(bash('ls'), dir, undefined, '1')).fire, true);
  assert.equal((await run(bash(' echo auto-mode-off \n'), dir)).fire, false);
  assert.equal(existsSync(join(dir, 'on-s1')), false);
  assert.equal((await run(read(), dir)).fire, false);
});

test('another session id never fires', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on', 's1'), dir);
  assert.equal((await run(read('s2'), dir)).fire, false);
  assert.equal((await run(bash('echo auto-mode-off', 's2'), dir)).fire, false);
  assert.equal((await run(read('s1'), dir, undefined, '1')).fire, true);
});

test('subagent (agent_id) never fires', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on'), dir);
  assert.equal((await run({ ...read(), agent_id: 'a1', agent_type: 'probe' }, dir)).fire, false);
  assert.equal((await run(bash('ls', 's1', { agent_id: 'a1' }), dir)).fire, false);
});

test('expired flag does not fire and is deleted', async () => {
  const dir = tmp();
  writeFileSync(join(dir, 'on-s1'), String(Date.now() - 5000));
  assert.equal((await run(read(), dir, '1000')).fire, false);
  assert.equal(existsSync(join(dir, 'on-s1')), false);
  writeFileSync(join(dir, 'on-s1'), String(Date.now() - 5000));
  assert.equal((await run(read(), dir, '60000', '1')).fire, true);
  assert.equal(existsSync(join(dir, 'on-s1')), true);
});

test('default TTL is 12h', async () => {
  const dir = tmp();
  writeFileSync(join(dir, 'on-s1'), String(Date.now() - 11 * 3600e3));
  assert.equal((await run(read(), dir, undefined, '1')).fire, true);
  writeFileSync(join(dir, 'on-s1'), String(Date.now() - 13 * 3600e3));
  assert.equal((await run(read(), dir)).fire, false);
});

test('throttle: N=3 fires on the on-command, then every 3rd tool event', async () => {
  const dir = tmp();
  assert.equal((await run(bash('echo auto-mode-on'), dir, undefined, '3')).fire, true);
  assert.deepEqual(await fires(6, dir, '3'), [false, false, true, false, false, true]);
});

test('throttle: default N is 3', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on'), dir);
  assert.deepEqual(await fires(10, dir), [false, false, true, false, false, true, false, false, true, false]);
});

test('throttle: invalid BANK_AUTO_MODE_EVERY falls back to 3', async () => {
  for (const bad of ['0', '-2', 'abc', '', '2.5', 'NaN']) {
    const dir = tmp();
    await run(bash('echo auto-mode-on'), dir, undefined, bad);
    assert.deepEqual(await fires(5, dir, bad), [false, false, true, false, false], bad);
  }
});

test('throttle: off clears flag and counter; a later on counts from 0', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on'), dir, undefined, '3');
  await fires(2, dir, '3');
  assert.equal(existsSync(join(dir, 'count-s1')), true);
  await run(bash('echo auto-mode-off'), dir, undefined, '3');
  assert.equal(existsSync(join(dir, 'on-s1')), false);
  assert.equal(existsSync(join(dir, 'count-s1')), false);
  assert.equal((await run(bash('echo auto-mode-on'), dir, undefined, '3')).fire, true);
  assert.deepEqual(await fires(3, dir, '3'), [false, false, true]);
});

test('throttle: on resets a running counter', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on'), dir, undefined, '3');
  await fires(2, dir, '3');
  assert.equal((await run(bash('echo auto-mode-on'), dir, undefined, '3')).fire, true);
  assert.deepEqual(await fires(3, dir, '3'), [false, false, true]);
});

test('throttle: TTL expiry deletes flag and counter', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on'), dir, undefined, '3');
  await fires(1, dir, '3');
  writeFileSync(join(dir, 'on-s1'), String(Date.now() - 5000));
  assert.equal((await run(read(), dir, '1000', '3')).fire, false);
  assert.equal(existsSync(join(dir, 'on-s1')), false);
  assert.equal(existsSync(join(dir, 'count-s1')), false);
});

test('throttle: subagent events do not advance the counter', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on'), dir, undefined, '3');
  assert.deepEqual(await fires(4, dir, '3', 's1', { agent_id: 'a1' }), [false, false, false, false]);
  assert.deepEqual(await fires(3, dir, '3'), [false, false, true]);
});

test('throttle: sessions keep separate counters', async () => {
  const dir = tmp();
  await run(bash('echo auto-mode-on', 's1'), dir, undefined, '3');
  await run(bash('echo auto-mode-on', 's2'), dir, undefined, '3');
  await fires(2, dir, '3', 's1');
  assert.deepEqual(await fires(3, dir, '3', 's2'), [false, false, true]);
  assert.deepEqual(await fires(1, dir, '3', 's1'), [true]);
});

test('only the exact Bash command sets the flag', async () => {
  const dir = tmp();
  for (const e of [
    { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'echo auto-mode-on' },
    bash('echo auto-mode-on && ls'),
    bash('echo "auto-mode-on"'),
    { ...read(), tool_input: { command: 'echo auto-mode-on' } },
  ]) assert.equal((await run(e, dir)).fire, false);
  assert.equal(existsSync(join(dir, 'on-s1')), false);
});

test('session id is sanitised in the file name', async () => {
  const dir = tmp();
  assert.equal((await run(bash('echo auto-mode-on', '../x/y'), dir)).fire, true);
  assert.equal(existsSync(join(dir, 'on-xy')), true);
});

test('fail open: no state dir', async () => {
  assert.equal((await run(bash('echo auto-mode-on'), '')).fire, false);
  assert.equal((await run(read(), '')).fire, false);
});

test('GUARD.md body is the override block within the cap', () => {
  const body = readFileSync(join(HERE, 'GUARD.md'), 'utf8').split(/^---\n/m)[2].trim();
  assert.match(body, /^Auto mode is active\. It overrides any rule, skill or hook text/);
  assert.ok(body.length <= 2000);
});
