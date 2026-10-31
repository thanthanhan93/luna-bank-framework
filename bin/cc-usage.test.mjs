import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { usageByMessage, resultUsage, agentLabel, subagentDir, projectsDir, modelFamily } from './cc-usage.mjs';

const a = (id, u, model = 'claude-opus-5-5', extra = {}) => ({ type: 'assistant', message: { id, role: 'assistant', model, usage: u }, ...extra });

test('usageByMessage counts each message id once, max per counter', () => {
  const recs = [
    a('m1', { input_tokens: 4, cache_creation_input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 6 }),
    a('m1', { input_tokens: 4, cache_creation_input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 90 }),
    { type: 'user', message: { role: 'user', content: 'x' } },
    a('m2', { input_tokens: 1, output_tokens: 2 }, 'claude-haiku-5-5'),
  ];
  const by = usageByMessage(recs);
  assert.equal(by.size, 2);
  assert.deepEqual({ ...by.get('m1'), i: undefined }, { model: 'claude-opus-5-5', input: 4, cw: 100, cr: 50, out: 90, i: undefined });
  assert.equal(by.get('m1').i, 0);
  assert.equal(by.get('m2').model, 'claude-haiku-5-5');
});

test('usageByMessage keep() filters records; records without id or usage are ignored', () => {
  const recs = [a('m1', { output_tokens: 1 }, 'x', { timestamp: '2026-01-01T00:00:00Z' }), a(undefined, { output_tokens: 5 }), { type: 'assistant', message: { id: 'm3', role: 'assistant' } }];
  assert.equal(usageByMessage(recs, r => r.timestamp !== '2026-01-01T00:00:00Z').size, 0);
  assert.equal(usageByMessage(recs).size, 1);
});

test('resultUsage reads a claude -p json result: tokens, usd and the model', () => {
  const r = { type: 'result', total_cost_usd: 0.11, usage: { input_tokens: 8, cache_creation_input_tokens: 31711, cache_read_input_tokens: 63122, output_tokens: 314 }, modelUsage: { 'claude-haiku-5-5': { costUSD: 0.11 } } };
  assert.deepEqual(resultUsage(r), { model: 'claude-haiku-5-5', input: 8, cw: 31711, cr: 63122, out: 314, usd: 0.11 });
  assert.deepEqual(resultUsage(null), { model: '?', input: 0, cw: 0, cr: 0, out: 0, usd: null });
  const two = resultUsage({ usage: {}, modelUsage: { a: { costUSD: 0.1 }, b: { costUSD: 0.5 } } });
  assert.equal(two.model, 'b', 'largest-cost model wins');
});

test('agentLabel merges critic variants and strips the plugin prefix', () => {
  assert.equal(agentLabel('luna-bank:critic'), 'critic');
  assert.equal(agentLabel('critic'), 'critic');
  assert.equal(agentLabel('luna-bank:implementer'), 'implementer');
  assert.equal(agentLabel('curate-writer'), 'curate-writer');
  assert.equal(agentLabel(undefined), '?');
});

test('subagentDir and projectsDir own the Claude Code layout', () => {
  assert.equal(subagentDir('/p/x/abc.jsonl'), join('/p/x/abc', 'subagents'));
  assert.equal(projectsDir({ CLAUDE_CONFIG_DIR: '/c' }), join('/c', 'projects'));
  assert.ok(projectsDir({ HOME: '/h' }).endsWith(join('.claude', 'projects')));
});

test('modelFamily groups transcript names and requested aliases; others stay as written', () => {
  assert.equal(modelFamily('claude-haiku-5-5'), 'haiku');
  assert.equal(modelFamily('haiku'), 'haiku');
  assert.equal(modelFamily('claude-opus-5-5'), 'opus');
  assert.equal(modelFamily('claude-sonnet-5-5'), 'sonnet');
  assert.equal(modelFamily('claude-haiku-4-5-20251001'), 'haiku', 'dated ids fold');
  assert.equal(modelFamily('gemini-3.8-flash-medium'), 'gemini-3.8-flash-medium');
  assert.equal(modelFamily('tier-3'), 'tier-3');
  assert.equal(modelFamily('claude-opus-5-5-low'), 'claude-opus-5-5-low', 'variants keep their own price');
  assert.equal(modelFamily('claude-opus-4-6-thinking'), 'claude-opus-4-6-thinking');
  assert.equal(modelFamily(undefined), '?');
});
