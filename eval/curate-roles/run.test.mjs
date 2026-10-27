import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseStream, plan } from './run.mjs';

test('parseStream: tool call, cost, reply', () => {
  const text = [
    { type: 'system', subtype: 'init' },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'x' }, { type: 'tool_use', name: 'Bash', input: { command: 'node bin/bank.mjs search a' } }] } },
    { type: 'result', result: 'wrote /x', total_cost_usd: 0.01, duration_ms: 1234, num_turns: 2, usage: { input_tokens: 5, cache_read_input_tokens: 10, output_tokens: 3 }, is_error: false, permission_denials: [] },
  ].map(j => JSON.stringify(j)).join('\n');
  const s = parseStream(text);
  assert.deepEqual(s.toolCalls, [{ name: 'Bash', input: { command: 'node bin/bank.mjs search a' } }]);
  assert.equal(s.cost, 0.01);
  assert.equal(s.reply, 'wrote /x');
  assert.equal(s.tokens_in, 15);
  assert.equal(s.tokens_out, 3);
  assert.equal(s.is_error, false);
});

test('parseStream: no result line is an error', () => assert.equal(parseStream('garbage\n{"type":"system"}').is_error, true));

test('plan: case-major, models interleaved', () => {
  const p = plan(['haiku', 'sonnet'], 2, null).map(x => `${x.c.id}:${x.model}:${x.rep}`);
  assert.equal(p.length, 12);
  assert.deepEqual(p.slice(0, 4), ['w-new:haiku:1', 'w-new:sonnet:1', 'w-new:haiku:2', 'w-new:sonnet:2']);
});

test('--dry exits 0, states 12 planned calls, all cases ok', () => {
  const r = spawnSync('node', [new URL('./run.mjs', import.meta.url).pathname, '--dry'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^12 planned calls/m);
  assert.ok(!r.stdout.includes('BROKEN'));
});
