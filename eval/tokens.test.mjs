import { test } from 'node:test';
import assert from 'node:assert/strict';
import { est, usageOf } from './tokens.mjs';

test('est: ceil(chars/4)', () => {
  assert.equal(est(''), 0); assert.equal(est(null), 0);
  assert.equal(est('abcd'), 1); assert.equal(est('abcde'), 2);
});
test('usageOf: result event -> tok_in (cache included), tok_out, usd, turns', () => {
  const ev = { type: 'result', total_cost_usd: 0.25, num_turns: 3, usage: { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 10, output_tokens: 7 } };
  assert.deepEqual(usageOf(ev), { tok_in: 115, tok_out: 7, usd: 0.25, turns: 3 });
  assert.deepEqual(usageOf(null), { tok_in: null, tok_out: null, usd: null, turns: null });
});
