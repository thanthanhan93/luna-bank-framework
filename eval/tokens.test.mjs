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

const G = 'knowledge/payments-api/slo.md';
const A = '/tmp/bankeval-x/bank/' + G;
const rd = (p, text) => ({ id: p, name: 'Read', input: { file_path: p }, text });
test('usefulOf: gold Read matches by suffix; repeat read is total only; reached stays 1', () => {
  const once = T.usefulOf({ pairs: [rd(A, 'x'.repeat(40))], index: '' }, [G]);
  assert.deepEqual([once.ret_tok, once.useful_tok, once.useful_pct, once.reached], [10, 10, 1, 1]);
  const twice = T.usefulOf({ pairs: [rd(A, 'x'.repeat(40)), rd(A, 'x'.repeat(40))], index: '' }, [G]);
  assert.deepEqual([twice.ret_tok, twice.useful_tok, twice.reached], [20, 10, 1]);
});
test('usefulOf: non-gold read is total only; protocol reads (incl. protocol knowledge.md) ignored; no gold -> null', () => {
  const other = rd('/tmp/b/bank/knowledge/payments-api/other.md', 'y'.repeat(40));
  const proto = rd('/repo/protocol/log.md', 'z'.repeat(400));
  const protoK = rd('/repo/protocol/knowledge.md', 'w'.repeat(400)); // path contains "knowledge" but is a protocol file
  const r = T.usefulOf({ pairs: [rd(A, 'x'.repeat(40)), other, proto, protoK], index: '' }, [G]);
  assert.deepEqual([r.ret_tok, r.useful_tok, r.reached], [20, 10, 1]);
  const ng = T.usefulOf({ pairs: [other], index: '' }, []);
  assert.deepEqual([ng.ret_tok, ng.useful_pct, ng.reached], [10, null, null]);
});
test('usefulOf: search hit blocks, rg lines, INDEX row', () => {
  const search = '# mode: fts-only (x)\n' + `${G}\tfts\tbm25=1.00\tslo\n  > p99 is 340ms\n` + 'knowledge/payments-api/other.md\tfts\tbm25=0.5\to\n  > zzz\n';
  const s = { id: 's', name: 'Bash', input: { command: 'node /f/bin/bank.mjs search slo' }, text: search };
  const sq = { id: 'q', name: 'Bash', input: { command: 'node "/f/bin/bank.mjs" search slo' }, text: search }; // quoted form agents really run
  const rg = { id: 'r', name: 'Bash', input: { command: 'rg -n slo /tmp/b/bank/knowledge' }, text: `${A}:3:p99\n/tmp/b/bank/knowledge/payments-api/other.md:1:x` };
  const index = '# INDEX: header\n## payments-api\n- slo: latency SLO\n- other: other\n';
  const r = T.usefulOf({ pairs: [s, rg], index }, [G]);
  assert.ok(r.useful_tok > 0 && r.useful_tok < r.ret_tok); assert.equal(r.reached, 1);
  const rq = T.usefulOf({ pairs: [sq], index: '' }, [G]); // quoted search command is detected as retrieval, per hit block
  assert.ok(rq.ret_tok > 0 && rq.useful_tok > 0 && rq.useful_tok < rq.ret_tok); assert.equal(rq.reached, 1);
  const idxOnly = T.usefulOf({ pairs: [], index }, [G]);
  assert.ok(idxOnly.useful_tok > 0 && idxOnly.useful_tok < idxOnly.ret_tok); assert.equal(idxOnly.reached, 0);
});

test('costOf: real stream + gold', () => {
  const c = T.costOf({ events: fx, index: '', gold: ['/tmp/fx/note.md'] });
  assert.ok(c.tok_in > 0 && c.tok_out > 0 && c.usd > 0 && c.turns >= 2);
  assert.ok(c.ret_tok > 0); assert.equal(c.unmatched, 0);
});
test('costOf: no gold -> useful_pct and reached null; no result event -> usage null', () => {
  const c = T.costOf({ events: fx.filter(e => e.type !== 'result'), index: '', gold: [] });
  assert.equal(c.useful_pct, null); assert.equal(c.reached, null); assert.equal(c.tok_in, null);
});
test('fmtCost', () => {
  assert.equal(T.fmtCost(null), 'cost=n/a');
  const s = T.fmtCost({ tok_in: 100, tok_out: 5, usd: 0.1234, turns: 3, ret_tok: 40, useful_tok: 10, useful_pct: 0.25, reached: 1, unmatched: 0 });
  assert.equal(s, 'in=100 out=5 usd=0.123 turns=3 ret=40 useful=25% reached=1');
  assert.match(T.fmtCost({ tok_in: 1, tok_out: 1, usd: 0, turns: 1, ret_tok: 0, useful_tok: 0, useful_pct: null, reached: null, unmatched: 0 }), /useful=n\/a reached=n\/a$/);
});
