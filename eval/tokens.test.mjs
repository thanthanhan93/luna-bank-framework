import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { est, usageOf } from './tokens.mjs';
import * as T from './tokens.mjs'; // namespace import: a missing export is a TypeError on the call, not an import SyntaxError
const fx = readFileSync(new URL('./fixtures/stream-tiny.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));

test('est: ceil(chars/4)', () => {
  assert.equal(est(''), 0); assert.equal(est(null), 0);
  assert.equal(est('abcd'), 1); assert.equal(est('abcde'), 2);
});
test('usageOf: result event -> tok_in (cache included), tok_out, usd, turns', () => {
  const ev = { type: 'result', total_cost_usd: 0.25, num_turns: 3, usage: { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 10, output_tokens: 7 } };
  assert.deepEqual(usageOf(ev), { tok_in: 115, tok_out: 7, usd: 0.25, turns: 3 });
  assert.deepEqual(usageOf(null), { tok_in: null, tok_out: null, usd: null, turns: null });
});
test('pairResults: real captured stream pairs every tool_use', () => {
  const { pairs, unmatched } = T.pairResults(fx);
  assert.ok(pairs.length >= 2); assert.equal(unmatched, 0);
  assert.ok(pairs.some(p => p.name === 'Read' && p.text.includes('alpha note')));
  assert.ok(pairs.some(p => p.name === 'Bash' && p.text.includes('alpha note')));
});
test('pairResults: array content joined, unmatched counted', () => {
  const ev = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Read', input: {} }, { type: 'tool_use', id: 'b', name: 'Bash', input: {} }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'x' }, { type: 'text', text: 'y' }] }] } },
  ];
  const r = T.pairResults(ev);
  assert.deepEqual(r.pairs.map(p => [p.id, p.text]), [['a', 'x\ny']]); assert.equal(r.unmatched, 1);
});
