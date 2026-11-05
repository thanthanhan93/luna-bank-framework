import test from 'node:test';
import assert from 'node:assert/strict';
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

