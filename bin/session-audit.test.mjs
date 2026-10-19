import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { collect, render } from './session-audit.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-'));
const proj = path.join(root, '-x-proj'); fs.mkdirSync(proj, { recursive: true });
const big = path.join(root, 'big.txt'); fs.writeFileSync(big, 'x\n'.repeat(400));
const T = m => new Date(Date.UTC(2026, 9, 18, 12, m)).toISOString().replace('Z', '');
const ts = m => new Date(2026, 9, 18, 12, m).toISOString();
const asst = (id, m, u, content = [], model = 'claude-opus-5-5') => ({ timestamp: ts(m), message: { id, role: 'assistant', model, usage: u, content } });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const res = (id, text) => ({ timestamp: ts(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const U = (i, cw, cr, out) => ({ input_tokens: i, cache_creation_input_tokens: cw, cache_read_input_tokens: cr, output_tokens: out });
const w = (f, recs) => fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n'));

w(path.join(proj, 's1.jsonl'), [
  asst('m1', 0, U(10, 1000, 0, 5), [use('t1', 'Read', { file_path: big }), use('a1', 'Agent', { description: 'd' })]),
  asst('m1', 0, U(10, 1000, 0, 50), [use('t1', 'Read', { file_path: big }), use('a1', 'Agent', { description: 'd' })]),
  res('t1', 'y'.repeat(4000)),
  asst('m2', 1, U(10, 100, 2000, 20), [use('t2', 'Bash', { command: 'cd /x && rtk bypass grep -n foo' })]),
  res('t2', 'ok'),
  asst('m3', 30, U(10, 40000, 2000, 10), []),
  { timestamp: ts(31), subtype: 'compact_boundary', compactMetadata: { trigger: 'manual', preTokens: 90000 } },
  asst('m4', 32, U(10, 500, 0, 10), []),
]);
w(path.join(proj, 's2.jsonl'), [
  asst('n1', 0, U(5, 800, 0, 7), [use('t3', 'Read', { file_path: big })]),
  res('t3', 'z'),
  { timestamp: ts(2), type: 'system', compactMetadata: { trigger: 'auto', preTokens: 150000 } },
  asst('n2', 3, U(5, 0, 900, 7), []),
]);
const sd = path.join(proj, 's1', 'subagents'); fs.mkdirSync(sd, { recursive: true });
w(path.join(sd, 'agent-a.jsonl'), [asst('s1', 0, U(0, 0, 500, 9), [], 'gemini-3.8-flash')]);
fs.writeFileSync(path.join(sd, 'agent-a.meta.json'), JSON.stringify({ agentType: 'critic', description: 'rev', model: 'sonnet' }));

const R = collect({ root, since: '2026-10-18', until: '2026-10-18', routerDb: '/nonexistent' });

test('output tokens: max per message id', () => {
  const t = R.totals.main['claude-opus-5-5'];
  assert.equal(t.output, 50 + 20 + 10 + 10 + 7 + 7);
  assert.equal(t.turns, 6);
});
test('agent spawns deduped by tool_use id', () => assert.equal(R.waste.spawns, 1));
test('rtk bypass counted', () => assert.equal(R.waste.bypass, 1));
test('compactions manual vs auto', () => {
  assert.equal(R.compactions.manual, 1);
  assert.equal(R.compactions.auto, 1);
});
test('big Read without range flagged once per call id, re-read counted', () => {
  assert.equal(R.waste.readBig, 2);
  assert.equal(R.waste.dupReads, 0);
});
test('cache rebuild bucketed by gap', () => {
  assert.equal(R.rebuilds['5-60m'].n, 1);
  assert.equal(R.rebuilds['5-60m'].tokens, 40000);
});
test('subagent grouped by type, requested and actual model', () => {
  assert.equal(R.subagents.groups[0].key, 'critic | sonnet -> gemini-3.8-flash');
  assert.equal(R.totals.sub['gemini-3.8-flash'].cacheRead, 500);
});
test('growth: base share and sources attributed, no negative', () => {
  assert.ok(R.growth.baseTokenTurns > 0);
  assert.ok(R.growth.sources.every(s => s.pct >= 0));
  assert.ok(R.growth.sources.some(s => s.source.startsWith('assistant output')));
  assert.equal(R.cost, null);
  assert.match(render(R), /raw tokens only/);
});
