import test from 'node:test';
import assert from 'node:assert/strict';
import { resultStats } from './stats.mjs';

test('resultStats keeps duration, turns, cost and the four token counts of a claude result event', () => {
  const ev = {
    type: 'result', result: 'ok', duration_ms: 3404, duration_api_ms: 888, num_turns: 2, total_cost_usd: 0.044,
    usage: { input_tokens: 4, output_tokens: 36, cache_creation_input_tokens: 27235, cache_read_input_tokens: 5, iterations: [{}], service_tier: 'standard' },
  };
  assert.deepEqual(resultStats(ev), {
    duration_ms: 3404, duration_api_ms: 888, num_turns: 2, total_cost_usd: 0.044,
    usage: { input_tokens: 4, output_tokens: 36, cache_creation_input_tokens: 27235, cache_read_input_tokens: 5 },
  });
});

test('resultStats: a missing field stays absent, no result event gives {}', () => {
  assert.deepEqual(resultStats({ type: 'result', duration_ms: 10 }), { duration_ms: 10 });
  assert.deepEqual(resultStats(undefined), {});
});
