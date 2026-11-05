import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import {
  normaliseAgentType,
  getCapForType,
  recordAndCheckToolCall,
  BLOCK_MESSAGE,
} from './tool-cap.mjs';

test('normaliseAgentType: strips namespaces and prefixes', () => {
  assert.equal(normaliseAgentType('luna-bank:critic'), 'critic');
  assert.equal(normaliseAgentType('critic'), 'critic');
  assert.equal(normaliseAgentType('Explore'), 'Explore');
  assert.equal(normaliseAgentType('general-purpose'), 'general-purpose');
  assert.equal(normaliseAgentType('unknown-subagent'), 'unknown-subagent');
});

test('getCapForType: returns 50 for easy types, 60 for hard types and unknown default', () => {
  assert.equal(getCapForType('critic'), 50);
  assert.equal(getCapForType('luna-bank:critic'), 50);
  assert.equal(getCapForType('researcher'), 50);
  assert.equal(getCapForType('Explore'), 50);
  assert.equal(getCapForType('implementer'), 60);
  assert.equal(getCapForType('general-purpose'), 60);
  assert.equal(getCapForType('curate-drafter'), 60);
  assert.equal(getCapForType('other'), 60);
});

test('getCapForType: BANK_TOOL_CAP_TABLE env override merges over default table', () => {
  const old = process.env.BANK_TOOL_CAP_TABLE;
  try {
    process.env.BANK_TOOL_CAP_TABLE = JSON.stringify({ 'probe-subagent': 2, critic: 10 });
    assert.equal(getCapForType('probe-subagent'), 2);
    assert.equal(getCapForType('critic'), 10);
    assert.equal(getCapForType('Explore'), 50); // unoverridden default remains
  } finally {
    if (old === undefined) delete process.env.BANK_TOOL_CAP_TABLE;
    else process.env.BANK_TOOL_CAP_TABLE = old;
  }
});

test('recordAndCheckToolCall: no agent_id returns fire: false', () => {
  assert.deepEqual(recordAndCheckToolCall({}), { fire: false });
});

test('recordAndCheckToolCall: warns at 80% with inject and blocks at 100% with block', () => {
  const dir = tmp();
  process.env.BANK_TOOL_CAP_DIR = dir;
  try {
    const agent_id = 'agent-test-1';
    const agent_type = 'critic'; // cap 50, 80% is 40
    for (let i = 1; i < 40; i++) {
      const res = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: `call-${i}` });
      assert.equal(res.fire, false, `call ${i} should pass`);
    }
    const warnRes = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 'call-40' });
    assert.equal(warnRes.fire, true);
    assert.equal(warnRes.effect, 'inject');
    assert.match(warnRes.detail, /warning: tool call 40\/50 for subagent \(critic\)/);

    for (let i = 41; i < 50; i++) {
      const res = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: `call-${i}` });
      assert.equal(res.fire, false);
    }

    const blockRes = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 'call-50' });
    assert.equal(blockRes.fire, true);
    assert.equal(blockRes.effect, 'block');
    assert.equal(blockRes.detail, BLOCK_MESSAGE);

    const overRes = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 'call-51' });
    assert.equal(overRes.fire, true);
    assert.equal(overRes.effect, 'block');
    assert.equal(overRes.detail, BLOCK_MESSAGE);
  } finally {
    delete process.env.BANK_TOOL_CAP_DIR;
  }
});

test('recordAndCheckToolCall: idempotent on repeated tool_use_id', () => {
  const dir = tmp();
  process.env.BANK_TOOL_CAP_DIR = dir;
  try {
    const agent_id = 'agent-idem';
    const agent_type = 'critic';
    const res1 = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 't-1' });
    const res2 = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 't-1' });
    assert.deepEqual(res1, res2);
    assert.equal(res1.count, 1);
  } finally {
    delete process.env.BANK_TOOL_CAP_DIR;
  }
});

test('recordAndCheckToolCall: fails open on corrupt or unwritable dir', () => {
  const old = process.env.BANK_TOOL_CAP_DIR;
  try {
    process.env.BANK_TOOL_CAP_DIR = '/dev/null/not-a-dir';
    const res = recordAndCheckToolCall({ agent_id: 'a-1', agent_type: 'critic', tool_use_id: 't-1' });
    assert.deepEqual(res, { fire: false });
  } finally {
    if (old === undefined) delete process.env.BANK_TOOL_CAP_DIR;
    else process.env.BANK_TOOL_CAP_DIR = old;
  }
});

test('recordAndCheckToolCall: SubagentHandback is exempt from tool cap check and counting', () => {
  const dir = tmp();
  process.env.BANK_TOOL_CAP_DIR = dir;
  try {
    const res = recordAndCheckToolCall({
      agent_id: 'a-handback',
      agent_type: 'critic',
      tool_use_id: 't-hb',
      tool_name: 'SubagentHandback',
    });
    assert.equal(res.fire, false);
    assert.equal(res.exempt, true);
  } finally {
    delete process.env.BANK_TOOL_CAP_DIR;
  }
});


test('recordAndCheckToolCall: the warn fires once across calls at and past the threshold', () => {
  const dir = tmp();
  process.env.BANK_TOOL_CAP_DIR = dir;
  try {
    const agent_id = 'agent-once';
    const agent_type = 'critic'; // cap 50, warn at 40
    for (let i = 1; i < 38; i++) recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: `c-${i}` });
    const effects = [38, 39, 40, 41].map(i => recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: `c-${i}` }));
    assert.deepEqual(effects.map(r => r.effect), [undefined, undefined, 'inject', undefined]);
    assert.equal(effects[2].count, 40);
    assert.equal(effects[3].fire, false);
    assert.equal(effects[3].count, 41);
  } finally {
    delete process.env.BANK_TOOL_CAP_DIR;
  }
});

test('recordAndCheckToolCall: parallel processes past the threshold get exactly one warn and the block still fires', () => {
  const dir = tmp();
  const N = 12;
  const cap = 10; // warn at 8
  const script = `
    import { recordAndCheckToolCall } from ${JSON.stringify(new URL('./tool-cap.mjs', import.meta.url).href)};
    const [i] = process.argv.slice(1);
    const r = recordAndCheckToolCall({ agent_id: 'agent-par', agent_type: 'probe-subagent', tool_use_id: 'p-' + i });
    process.stdout.write(JSON.stringify(r));
  `;
  const env = { ...process.env, BANK_TOOL_CAP_DIR: dir, BANK_TOOL_CAP_TABLE: JSON.stringify({ 'probe-subagent': cap }) };
  // pre-fill 7 calls so the parallel batch crosses the threshold (8) and the cap (10)
  const pre = { ...process.env, BANK_TOOL_CAP_DIR: dir };
  for (let i = 0; i < 7; i++) {
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', script, `pre${i}`], { env: { ...env, ...pre, BANK_TOOL_CAP_TABLE: JSON.stringify({ 'probe-subagent': 1000 }) }, encoding: 'utf8' });
    assert.equal(JSON.parse(out.stdout).fire, false);
  }
  return Promise.all(Array.from({ length: N }, (_, i) => new Promise(resolve => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, String(i)], { env });
    let out = '';
    child.stdout.on('data', d => (out += d));
    child.on('close', () => resolve(JSON.parse(out)));
  }))).then(results => {
    assert.equal(results.filter(r => r.effect === 'inject').length, 1);
    assert.ok(results.filter(r => r.effect === 'block').length >= 1);
    assert.ok(results.every(r => r.effect !== 'block' || r.count >= cap));
  });
});

test('recordAndCheckToolCall: a first read already past the threshold still gets the warn once', () => {
  const dir = tmp();
  process.env.BANK_TOOL_CAP_DIR = dir;
  try {
    const agent_id = 'agent-jumped';
    const agent_type = 'critic'; // cap 50, warn at 40
    // sibling processes appended before this call read the log: the count jumps over 40
    writeFileSync(join(dir, `${agent_id}.log`), Array.from({ length: 41 }, (_, i) => `sib-${i}\n`).join(''));
    const first = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 'mine-1' });
    assert.equal(first.effect, 'inject');
    assert.equal(first.count, 42);
    assert.match(first.detail, /warning: tool call 42\/50 for subagent \(critic\)/);
    const second = recordAndCheckToolCall({ agent_id, agent_type, tool_use_id: 'mine-2' });
    assert.equal(second.fire, false);
    assert.equal(second.count, 43);
  } finally {
    delete process.env.BANK_TOOL_CAP_DIR;
  }
});
