import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp } from '../../../bin/testkit.mjs';
import { runFixtures } from '../../../bin/feature/guard-check.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ENV = 'BANK_TOOL_CAP_TABLE';

// Calls check.mjs directly; env is set and restored around the call (the import is cached).
const run = async (event, dir, table) => {
  const old = process.env[ENV];
  if (table === undefined) delete process.env[ENV]; else process.env[ENV] = table;
  try {
    return (await import('./check.mjs')).default(event, { state: { dir } });
  } finally {
    if (old === undefined) delete process.env[ENV]; else process.env[ENV] = old;
  }
};
const ev = (agent_id, agent_type, tool_name = 'Bash') => ({
  hook_event_name: 'PreToolUse', session_id: 's1', ...(agent_id ? { agent_id } : {}),
  ...(agent_type ? { agent_type } : {}), tool_name, tool_input: { command: 'ls' },
});

test('fixtures pass', async () => {
  const r = await runFixtures({ id: 'tool-cap-block', scope: 'global', dir: HERE, fm: { event: 'before-tool', effect: 'block' } });
  assert.deepEqual(r, { pass: true, failed: [] });
});

test('sequence: every attempt counted, block holds after the cap, agents are separate', async () => {
  const dir = tmp();
  const fires = [];
  for (let i = 0; i < 4; i++) fires.push((await run(ev('a1', 'probe'), dir, '{"probe":3}')).fire);
  assert.deepEqual(fires, [false, false, true, true]);
  assert.equal((await run(ev('a2', 'probe'), dir, '{"probe":3}')).fire, false);
  assert.equal((await run(ev('a1', 'probe'), dir, '{"probe":3}')).detail, 'attempt 5 of 3');
});

test('main session never fires and leaves no state', async () => {
  const dir = tmp();
  assert.equal((await run(ev('', 'probe'), dir, '{"probe":1}')).fire, false);
  assert.deepEqual(readdirSync(dir), []);
});

test('SubagentHandback is not counted', async () => {
  const dir = tmp();
  for (let i = 0; i < 5; i++) assert.equal((await run(ev('h1', 'probe', 'SubagentHandback'), dir, '{"probe":2}')).fire, false);
  assert.deepEqual(readdirSync(dir), []);
  assert.equal((await run(ev('h1', 'probe'), dir, '{"probe":2}')).fire, false);
});

test('cap table by type, no env', async () => {
  const types = [['critic', 50], ['luna-bank:critic', 50], ['researcher', 50], ['Explore', 50], ['implementer', 60],
    ['general-purpose', 60], ['curate-drafter', 60], ['curate-writer', 100], ['zzz-unknown', 60], [undefined, 60]];
  for (const [type, cap] of types) {
    const dir = tmp(), id = 'cap-' + String(type).replace(/\W/g, '');
    for (let i = 1; i < cap; i++) assert.equal((await run(ev(id, type), dir)).fire, false, `${type} attempt ${i}`);
    assert.equal((await run(ev(id, type), dir)).fire, true, `${type} attempt ${cap}`);
  }
});

test('env override: normalised lookup; invalid value or JSON falls back to default', async () => {
  const dir = tmp();
  assert.equal((await run(ev('o1', 'luna-bank:critic'), dir, '{"critic":2}')).fire, false);
  assert.equal((await run(ev('o1', 'luna-bank:critic'), dir, '{"critic":2}')).fire, true);
  for (const [id, t] of [['o2', '{"probe":"x"}'], ['o3', 'not json']]) {
    await run(ev(id, 'probe'), dir, t);
    assert.equal((await run(ev(id, 'probe'), dir, t)).fire, false, t);
  }
});

test('fail open: no state dir', async () => {
  assert.equal((await run(ev('f1', 'probe'), '', '{"probe":1}')).fire, false);
});

test('GUARD.md body is the block reason', () => {
  const body = readFileSync(join(HERE, 'GUARD.md'), 'utf8').split(/^---\n/m)[2];
  assert.equal(body.trim(), 'budget spent: report now, what is done and what remains');
});
