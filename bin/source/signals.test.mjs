import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, calls, reruns, stoppedIds, phaseOf, byPhase } from './signals.mjs';

test('phaseOf maps meta to plan, implement, review, verify, other, main', () => {
  assert.equal(phaseOf(null), 'main');
  assert.equal(phaseOf({ agentType: 'luna-bank:critic', description: 'Critic: rank cap-guard options' }), 'plan');
  assert.equal(phaseOf({ agentType: 'luna-bank:implementer', description: 'Fix 2 Medium review findings' }), 'implement');
  assert.equal(phaseOf({ agentType: 'luna-bank:critic', description: 'Review PR 271 (opus)' }), 'review');
  assert.equal(phaseOf({ agentType: 'general-purpose', description: 'Live smoke: cap guard' }), 'verify');
  assert.equal(phaseOf({ agentType: 'claude-code-guide', description: 'Statusline task id' }), 'other');
});

test('byPhase sums cost and errors, keeps max of top cost, ctx and re-read', () => {
  const a = (phase, cost, maxCtx, top) => ({ phase, router: { cost }, maxCtx, highCalls: 1, toolErrors: 1, toolCalls: 10, rereads: { topCount: top } });
  const [p] = byPhase([a('implement', 1, 100, 106), a('implement', 3, 50, 2)]);
  assert.deepEqual(p, { phase: 'implement', agents: 2, cost: 4, topCost: 3, maxCtx: 100, highCalls: 2, toolErrors: 2, toolCalls: 20, topReread: 106 });
});
import { join9, cachedOf } from './router.mjs';

const call = (id, ts, usage, content = []) => ({ type: 'assistant', timestamp: ts, message: { id, model: 'm', usage, content } });
const use = (name, input) => ({ type: 'tool_use', name, input });
const err = () => ({ type: 'user', message: { content: [{ type: 'tool_result', is_error: true }] } });

test('calls dedupes streamed chunks by message id', () => {
  const u = { input_tokens: 1, cache_read_input_tokens: 10, cache_creation_input_tokens: 0, output_tokens: 1 };
  assert.equal(calls([call('a', 't', u), call('a', 't', u), call('b', 't', u)]).length, 2);
});

test('calls keeps the last chunk, which carries the final output tokens', () => {
  const r = calls([call('a', 't1', { output_tokens: 8 }), call('a', 't2', { output_tokens: 167 })]);
  assert.equal(r[0].usage.output_tokens, 167);
});

test('analyse sums cumulative context, cache hit, and counts rewrites over the threshold', () => {
  const r = analyse([
    call('a', 't1', { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 50000, output_tokens: 5 }),
    call('b', 't2', { input_tokens: 0, cache_read_input_tokens: 50000, cache_creation_input_tokens: 1000, output_tokens: 5 }),
  ]);
  assert.equal(r.cumulative, 101000);
  assert.equal(r.maxCtx, 51000);
  assert.equal(r.rewrites, 1);
  assert.equal(r.rewriteTokens, 50000);
  assert.ok(Math.abs(r.cacheHit - 50000 / 101000) < 1e-9);
});

test('rereads counts reads per file and names the top file', () => {
  const u = { output_tokens: 1 };
  const r = analyse([call('a', 't', u, [use('Read', { file_path: '/x' }), use('Read', { file_path: '/x' }), use('Read', { file_path: '/y' })])]);
  assert.deepEqual(r.rereads, { reads: 3, files: 2, topFile: '/x', topCount: 2 });
});

test('reruns counts a repeated command with no edit between, skips waits and edited reruns', () => {
  const b = cmd => use('Bash', { command: cmd });
  assert.equal(reruns([b('node --test a'), b('node --test a')]), 1);
  assert.equal(reruns([b('node --test a'), use('Edit', {}), b('node --test a')]), 0);
  assert.equal(reruns([b('sleep 1'), b('sleep 1')]), 0);
  assert.equal(reruns([b('cd /w && git status'), b('cd /w && git status')]), 0);
});

test('high-context calls count calls above the threshold and sum their context', () => {
  const r = analyse([
    call('a', 't', { cache_read_input_tokens: 160000, output_tokens: 1 }),
    call('b', 't', { cache_read_input_tokens: 100000, output_tokens: 1 }),
  ]);
  assert.equal(r.highCalls, 1);
  assert.equal(r.highTokens, 160000);
});

test('compacts counts compact boundaries', () => {
  assert.equal(analyse([{ type: 'system', compactMetadata: { trigger: 'auto' } }]).compacts, 1);
});

test('agentOutput estimates tokens of Agent tool results only', () => {
  const r = analyse([
    call('a', 't', { output_tokens: 1 }, [{ type: 'tool_use', id: 'x', name: 'Agent', input: {} }, { type: 'tool_use', id: 'y', name: 'Read', input: {} }]),
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: [{ type: 'text', text: 'a'.repeat(400) }] }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'y', content: 'b'.repeat(4000) }] } },
  ]);
  assert.deepEqual(r.agentOutput, { reports: 1, tokens: 100 });
});

test('toolErrors counts is_error tool results', () => {
  assert.equal(analyse([err(), err()]).toolErrors, 2);
});

test('stoppedIds lists TaskStop targets', () => {
  assert.deepEqual(stoppedIds([call('a', 't', {}, [use('TaskStop', { task_id: 'abc' })])]), ['abc']);
});

test('join9 matches on output tokens within the window, nearest first, each row once', () => {
  const cs = [{ ts: '2026-11-05T08:27:10.503Z', usage: { output_tokens: 134 } }, { ts: '2026-11-05T08:27:10.600Z', usage: { output_tokens: 134 } }];
  const rows = [
    { t: Date.parse('2026-11-05T08:27:10.514Z'), served: 'ag/g', out: 134, cost: 0.02, used: false },
    { t: Date.parse('2026-11-05T08:27:20.000Z'), served: 'ag/g', out: 134, cost: 9, used: false },
  ];
  const r = join9(cs, rows);
  assert.equal(r.matched, 1);
  assert.equal(r.unmatched, 1);
  assert.equal(r.cost, 0.02);
  assert.deepEqual(r.served, { 'ag/g': 1 });
});

test('join9 without a router DB leaves every call unmatched and no cache hit', () => {
  const r = join9([{ ts: 't', usage: {} }], null);
  assert.equal(r.unmatched, 1);
  assert.equal(r.cacheHit, null);
});

test('join9 cache hit is cached / prompt over matched rows', () => {
  const t = '2026-11-05T08:27:10.000Z';
  const rows = [{ t: Date.parse(t), served: 's', out: 5, cost: 0, prompt: 1000, cached: 800, used: false }];
  assert.equal(join9([{ ts: t, usage: { output_tokens: 5 } }], rows).cacheHit, 0.8);
});

test('cachedOf reads cached_tokens and tolerates bad JSON', () => {
  assert.equal(cachedOf('{"cached_tokens":79747}'), 79747);
  assert.equal(cachedOf('not json'), 0);
  assert.equal(cachedOf(null), 0);
});

test('SA_JOIN_MS, SA_REWRITE_MIN, and SA_RERUN_WINDOW env overrides apply dynamically via cfg()', () => {
  const saved = {
    SA_JOIN_MS: process.env.SA_JOIN_MS,
    SA_REWRITE_MIN: process.env.SA_REWRITE_MIN,
    SA_RERUN_WINDOW: process.env.SA_RERUN_WINDOW,
  };
  try {
    process.env.SA_JOIN_MS = '100';
    const joined = join9(
      [{ ts: '2026-11-05T08:27:10.000Z', usage: { output_tokens: 5 } }],
      [{ t: Date.parse('2026-11-05T08:27:11.000Z'), served: 's', out: 5, cost: 0, prompt: 100, cached: 50, used: false }],
    );
    assert.equal(joined.matched, 0);

    process.env.SA_REWRITE_MIN = '1000';
    const analysed = analyse([call('a', 't', { cache_creation_input_tokens: 2000, output_tokens: 1 })]);
    assert.equal(analysed.rewrites, 1);

    process.env.SA_RERUN_WINDOW = '1';
    const b = cmd => use('Bash', { command: cmd });
    assert.equal(reruns([b('node --test a'), b('node --test b'), b('node --test a')]), 0);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
