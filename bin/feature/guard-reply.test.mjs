import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, MOMENT_OF } from '../entity/guard.mjs';
import { composeReply, REPLY_EFFECTS, SILENT_EFFECTS } from './guard-reply.mjs';

const f = (id, effect, message = 'm', extra = {}) => ({ id, effect, message, ...extra });
const MOMENTS = ['prompt-submit', 'before-tool', 'after-tool', 'turn-end', 'pre-compact'];
const EVENT = { 'prompt-submit': 'UserPromptSubmit', 'before-tool': 'PreToolUse', 'after-tool': 'PostToolUse', 'turn-end': 'Stop', 'pre-compact': 'PreCompact' };
const deepFreeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

test('every EFFECTS name is classified as reply or silent, and the two classes do not overlap', () => {
  assert.deepEqual([...REPLY_EFFECTS, ...SILENT_EFFECTS].sort(), [...EFFECTS].sort());
});

test('MOMENT_OF values are exactly the five moments the composer knows', () => {
  assert.deepEqual(Object.values(MOMENT_OF).sort(), [...MOMENTS].sort());
});

test('no fires, silent-only fires and unknown moment give null reply and no errors', () => {
  assert.deepEqual(composeReply('before-tool', []), { reply: null, errors: [] });
  assert.deepEqual(composeReply('before-tool', [f('a', 'snapshot'), f('b', 'fix')]), { reply: null, errors: [] });
  assert.deepEqual(composeReply('nope', [f('a', 'block')]), { reply: null, errors: [] });
});

test('prompt-submit block: top-level decision block with id-prefixed reason', () => {
  assert.deepEqual(composeReply('prompt-submit', [f('a', 'block', 'stop')]).reply, { decision: 'block', reason: 'a: stop' });
});

test('before-tool block is a PreToolUse deny with reason', () => {
  assert.deepEqual(composeReply('before-tool', [f('a', 'block', 'no')]).reply,
    { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'a: no' } });
});

test('before-tool ask is an ask with reason', () => {
  assert.deepEqual(composeReply('before-tool', [f('a', 'ask', 'sure?')]).reply,
    { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'a: sure?' } });
});

test('block beats ask beats inject, and all messages are joined block first', () => {
  const { reply } = composeReply('before-tool', [f('a', 'inject', 'I'), f('b', 'ask', 'A'), f('c', 'block', 'B')]);
  assert.equal(reply.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(reply.hookSpecificOutput.permissionDecisionReason, 'c: B\nb: A\na: I');
});

test('ask beats inject without a block', () => {
  const { reply } = composeReply('before-tool', [f('a', 'inject', 'I'), f('b', 'ask', 'A')]);
  assert.equal(reply.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(reply.hookSpecificOutput.permissionDecisionReason, 'b: A\na: I');
});

test("inject alone: additionalContext under the moment's event, no permission decision", () => {
  for (const m of ['prompt-submit', 'before-tool', 'after-tool']) {
    const { reply } = composeReply(m, [f('a', 'inject', 'x')]);
    assert.equal(reply.hookSpecificOutput.hookEventName, EVENT[m]);
    assert.equal(reply.hookSpecificOutput.additionalContext, 'a: x');
    assert.ok(!('permissionDecision' in reply.hookSpecificOutput));
  }
});

test('inject at after-tool block: top-level decision block and the other messages ride in reason', () => {
  assert.deepEqual(composeReply('after-tool', [f('a', 'block', 'x'), f('b', 'inject', 'y')]).reply, { decision: 'block', reason: 'a: x\nb: y' });
});

test('turn-end continue: decision block with reason, multiple continues joined', () => {
  assert.deepEqual(composeReply('turn-end', [f('a', 'continue', 'more'), f('b', 'continue', 'more')]).reply,
    { decision: 'block', reason: 'a: more\nb: more' });
});

test('pre-compact block: decision block with reason', () => {
  assert.deepEqual(composeReply('pre-compact', [f('a', 'block', 'wait')]).reply, { decision: 'block', reason: 'a: wait' });
});

test('unsupported effect at a moment is ignored', () => {
  const cases = [['prompt-submit', 'ask'], ['turn-end', 'inject'], ['before-tool', 'continue'], ['turn-end', 'block'],
    ['prompt-submit', 'rewrite'], ['after-tool', 'rewrite'], ['before-tool', 'replace']];
  for (const [m, e] of cases) {
    assert.equal(composeReply(m, [f('a', e, 'm', { rewrite: { x: 1 } })]).reply, null, `${e} at ${m}`);
  }
});

test('an unsupported block does not win over a supported inject', () => {
  assert.deepEqual(composeReply('turn-end', [f('a', 'block', 'no'), f('b', 'continue', 'go')]).reply, { decision: 'block', reason: 'b: go' });
});

test('the composer never writes a systemMessage', () => {
  for (const m of MOMENTS) {
    for (const e of REPLY_EFFECTS) {
      const { reply } = composeReply(m, [f('a', e, 'm', { rewrite: { x: 1 } })]);
      if (reply) assert.ok(!('systemMessage' in reply));
    }
  }
  assert.equal(composeReply('before-tool', [f('a', 'warn')]).reply, null);
});

test('before-tool rewrite sets updatedInput and no permission decision', () => {
  const { reply } = composeReply('before-tool', [f('a', 'rewrite', 'm', { rewrite: { command: 'npm test' } })]);
  assert.deepEqual(reply.hookSpecificOutput.updatedInput, { command: 'npm test' });
  assert.ok(!('permissionDecision' in reply.hookSpecificOutput));
});

test('after-tool replace sets updatedToolOutput', () => {
  const { reply } = composeReply('after-tool', [f('a', 'replace', 'm', { rewrite: { output: 'x' } })]);
  assert.deepEqual(reply.hookSpecificOutput.updatedToolOutput, { output: 'x' });
  assert.equal(reply.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.ok(!('permissionDecision' in reply.hookSpecificOutput));
  const two = composeReply('after-tool', [f('a', 'replace', 'm', { rewrite: { output: 'x' } }), f('b', 'replace', 'm', { rewrite: { output: 'y' } })]);
  assert.deepEqual(two.errors, [{ ids: ['a', 'b'], kind: 'overlap' }]);
  const blocked = composeReply('after-tool', [f('a', 'block', 'no'), f('b', 'replace', 'm', { rewrite: { output: 'y' } })]);
  assert.deepEqual(blocked, { reply: { decision: 'block', reason: 'a: no\nb: m' }, errors: [] });
});

test('rewrite beside ask is kept, rewrite under a block is dropped without an error', () => {
  const rw = f('r', 'rewrite', 'm', { rewrite: { command: 'x' } });
  const ask = composeReply('before-tool', [f('a', 'ask', 'q'), rw]);
  assert.equal(ask.reply.hookSpecificOutput.permissionDecision, 'ask');
  assert.deepEqual(ask.reply.hookSpecificOutput.updatedInput, { command: 'x' });
  const blk = composeReply('before-tool', [f('a', 'block', 'no'), rw]);
  assert.equal(blk.reply.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(!('updatedInput' in blk.reply.hookSpecificOutput));
  assert.deepEqual(blk.errors, []);
});

test('two rewrites: neither applies and one overlap error names both ids', () => {
  const rw = id => f(id, 'rewrite', 'm', { rewrite: { command: id } });
  const two = composeReply('before-tool', [rw('a'), rw('b')]);
  assert.deepEqual(two.errors, [{ ids: ['a', 'b'], kind: 'overlap' }]);
  const three = composeReply('before-tool', [rw('a'), rw('b'), rw('c'), f('i', 'inject', 'hint')]);
  assert.deepEqual(three.errors.map(e => e.ids), [['a', 'b'], ['a', 'c'], ['b', 'c']]);
  assert.ok(three.errors.every(e => e.kind === 'overlap'));
  assert.ok(three.reply.hookSpecificOutput.additionalContext.includes('i: hint'));
  assert.ok(!JSON.stringify(three.reply).includes('updatedInput'));
});

test('a rewrite with a non-object value is skipped, not an overlap', () => {
  const good = f('g', 'rewrite', 'm', { rewrite: { command: 'ok' } });
  for (const bad of [{ rewrite: null }, { rewrite: 'x' }, { rewrite: ['a'] }, {}]) {
    const r = composeReply('before-tool', [f('b', 'rewrite', 'm', bad), good]);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.reply.hookSpecificOutput.updatedInput, { command: 'ok' });
  }
});

test('never allow: no combination of effects emits an allow', () => {
  const effects = ['block', 'ask', 'inject', 'continue', 'replace', 'rewrite', 'snapshot', 'fix', 'relay'];
  for (let mask = 1; mask < 1 << effects.length; mask++) {
    const fires = effects.filter((_, i) => mask & (1 << i)).map((e, i) => f(`g${i}`, e, 'm', { rewrite: { x: i } }));
    for (const m of MOMENTS) {
      const { reply } = composeReply(m, fires);
      assert.ok(!JSON.stringify(reply).includes('"allow"'));
      const pd = reply?.hookSpecificOutput?.permissionDecision;
      assert.ok(pd === undefined || pd === 'deny' || pd === 'ask');
    }
  }
});

test('message text: blank or non-string message gives no line, blocking effects get a default reason', () => {
  for (const message of ['', '  ', undefined, 5]) {
    assert.equal(composeReply('before-tool', [{ id: 'a', effect: 'inject', message }]).reply, null);
  }
  assert.equal(composeReply('prompt-submit', [f('a', 'block', '')]).reply.reason, 'a: blocked');
  assert.equal(composeReply('before-tool', [f('a', 'ask', '')]).reply.hookSpecificOutput.permissionDecisionReason, 'a: confirm');
  assert.equal(composeReply('turn-end', [f('a', 'continue', '')]).reply.reason, 'a: continue');
});

test('message text: quotes, newlines and unicode pass through untouched', () => {
  const msg = 'say "hi" é\nline 2';
  const { reply } = composeReply('prompt-submit', [f('a', 'block', msg)]);
  assert.equal(reply.reason, `a: ${msg}`);
  assert.deepEqual(JSON.parse(JSON.stringify(reply)), reply);
});

test('every message line starts with its guard id', () => {
  const { reply } = composeReply('before-tool', [f('x1', 'inject', 'one'), f('y2', 'ask', 'two'), f('z3', 'block', 'three')]);
  const lines = reply.hookSpecificOutput.permissionDecisionReason.split('\n');
  assert.deepEqual(lines, ['z3: three', 'y2: two', 'x1: one']);
});

test('malformed fires are skipped without throwing', () => {
  const bad = [null, 'x', {}, { id: '', effect: 'block' }, { id: 'a' }, { id: 'a', effect: 'teleport' }];
  for (const b of bad) assert.deepEqual(composeReply('before-tool', [b]), { reply: null, errors: [] });
  assert.deepEqual(composeReply('before-tool', null), { reply: null, errors: [] });
  assert.deepEqual(composeReply('before-tool', undefined), { reply: null, errors: [] });
});

test('composeReply does not mutate its input', () => {
  const fires = deepFreeze([f('a', 'ask', 'q'), f('b', 'rewrite', 'm', { rewrite: { command: 'x' } }), f('c', 'inject', 'i')]);
  assert.doesNotThrow(() => composeReply('before-tool', fires));
});
