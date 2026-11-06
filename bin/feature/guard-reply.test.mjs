import test from 'node:test';
import assert from 'node:assert/strict';
import { MOMENT_OF } from '../entity/guard.mjs';
import { composeReply } from './guard-reply.mjs';
import * as replyModule from './guard-reply.mjs';

const f = (id, effect, message = 'm', extra = {}) => ({ id, effect, message, ...extra });
const MOMENTS = ['prompt-submit', 'before-tool', 'after-tool', 'turn-end', 'pre-compact'];
const EVENT = { 'prompt-submit': 'UserPromptSubmit', 'before-tool': 'PreToolUse', 'after-tool': 'PostToolUse', 'turn-end': 'Stop', 'pre-compact': 'PreCompact' };
const deepFreeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

test('SILENT_EFFECTS and REPLY_EFFECTS exports are removed', () => {
  assert.equal(replyModule.REPLY_EFFECTS, undefined);
  assert.equal(replyModule.SILENT_EFFECTS, undefined);
});

test('MOMENT_OF values are exactly the five moments the composer knows', () => {
  assert.deepEqual(Object.values(MOMENT_OF).sort(), [...MOMENTS].sort());
});

test('no fires and unknown moment give null reply and no errors', () => {
  assert.deepEqual(composeReply('before-tool', []), { reply: null, errors: [] });
  assert.deepEqual(composeReply('nope', [f('a', 'block')]), { reply: null, errors: [] });
  assert.deepEqual(composeReply('turn-end', [f('a', 'block')]), { reply: null, errors: [] });
});

test('before-tool block is a PreToolUse deny with reason', () => {
  assert.deepEqual(composeReply('before-tool', [f('a', 'block', 'no')]).reply,
    { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'a: no' } });
});

test('prompt-submit block: top-level decision block with id-prefixed reason', () => {
  assert.deepEqual(composeReply('prompt-submit', [f('a', 'block', 'stop')]).reply, { decision: 'block', reason: 'a: stop' });
});

test('inject alone: additionalContext with the id: message line under the moment\'s event', () => {
  for (const m of ['prompt-submit', 'before-tool', 'after-tool']) {
    const { reply } = composeReply(m, [f('a', 'inject', 'x')]);
    assert.equal(reply.hookSpecificOutput.hookEventName, EVENT[m]);
    assert.equal(reply.hookSpecificOutput.additionalContext, 'a: x');
    assert.ok(!('permissionDecision' in reply.hookSpecificOutput));
  }
});

test('an unknown-effect fire at any moment composes no reply', () => {
  for (const m of MOMENTS) {
    assert.deepEqual(composeReply(m, [f('a', 'warn')]), { reply: null, errors: [] }, `warn at ${m}`);
  }
});

test('block beats inject, and all messages are joined block first', () => {
  const { reply } = composeReply('after-tool', [f('a', 'inject', 'I'), f('c', 'block', 'B')]);
  assert.deepEqual(reply, { decision: 'block', reason: 'c: B\na: I' });
});

test('pre-compact block: decision block with reason', () => {
  assert.deepEqual(composeReply('pre-compact', [f('a', 'block', 'wait')]).reply, { decision: 'block', reason: 'a: wait' });
});

test('never allow: no combination of effects emits an allow', () => {
  const effects = ['block', 'inject'];
  for (let mask = 1; mask < 1 << effects.length; mask++) {
    const fires = effects.filter((_, i) => mask & (1 << i)).map((e, i) => f(`g${i}`, e, 'm'));
    for (const m of MOMENTS) {
      const { reply } = composeReply(m, fires);
      assert.ok(!JSON.stringify(reply).includes('"allow"'));
      const pd = reply?.hookSpecificOutput?.permissionDecision;
      assert.ok(pd === undefined || pd === 'deny');
    }
  }
});

test('message text: blank or non-string message gives no line, block gets a default reason', () => {
  for (const message of ['', '  ', undefined, 5]) {
    assert.equal(composeReply('before-tool', [{ id: 'a', effect: 'inject', message }]).reply, null);
  }
  assert.equal(composeReply('prompt-submit', [f('a', 'block', '')]).reply.reason, 'a: blocked');
});

test('message text: quotes, newlines and unicode pass through untouched', () => {
  const msg = 'say "hi" é\nline 2';
  const { reply } = composeReply('prompt-submit', [f('a', 'block', msg)]);
  assert.equal(reply.reason, `a: ${msg}`);
  assert.deepEqual(JSON.parse(JSON.stringify(reply)), reply);
});

test('every message line starts with its guard id', () => {
  const { reply } = composeReply('before-tool', [f('x1', 'inject', 'one'), f('z3', 'block', 'three')]);
  const lines = reply.hookSpecificOutput.permissionDecisionReason.split('\n');
  assert.deepEqual(lines, ['z3: three', 'x1: one']);
});

test('malformed fires are skipped without throwing', () => {
  const bad = [null, 'x', {}, { id: '', effect: 'block' }, { id: 'a' }, { id: 'a', effect: 'teleport' }];
  for (const b of bad) assert.deepEqual(composeReply('before-tool', [b]), { reply: null, errors: [] });
  assert.deepEqual(composeReply('before-tool', null), { reply: null, errors: [] });
  assert.deepEqual(composeReply('before-tool', undefined), { reply: null, errors: [] });
});

test('composeReply does not mutate its input', () => {
  const fires = deepFreeze([f('a', 'block', 'b'), f('c', 'inject', 'i')]);
  assert.doesNotThrow(() => composeReply('before-tool', fires));
});
