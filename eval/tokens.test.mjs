import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { est } from './tokens.mjs';
import { PROTOCOL_DIR } from './repo.mjs';
import * as T from './tokens.mjs'; // namespace import: a missing export is a TypeError on the call, not an import SyntaxError
const fx = readFileSync(new URL('./fixtures/stream-tiny.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));

test('est: ceil(chars/4)', () => {
  assert.equal(est(''), 0); assert.equal(est(null), 0);
  assert.equal(est('abcd'), 1); assert.equal(est('abcde'), 2);
});
test('resultUsage: result event -> tokens_in (cache included), tokens_out, cost, turns; absent event -> zero tokens, null cost, is_error', () => {
  const ev = { type: 'result', total_cost_usd: 0.25, num_turns: 3, usage: { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 10, output_tokens: 7 } };
  const u = T.resultUsage(ev);
  assert.deepEqual([u.tokens_in, u.tokens_out, u.cost, u.turns, u.is_error], [115, 7, 0.25, 3, false]);
  const none = T.resultUsage(null);
  assert.deepEqual([none.tokens_in, none.tokens_out, none.cost, none.turns, none.is_error], [0, 0, null, null, true]);
});
test('costOf: result event -> tok_in (cache included), tok_out, usd, turns; no result event -> all four null', () => {
  const ev = { type: 'result', total_cost_usd: 0.25, num_turns: 3, usage: { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 10, output_tokens: 7 } };
  const c = T.costOf({ events: [ev], index: '', gold: [] });
  assert.deepEqual([c.tok_in, c.tok_out, c.usd, c.turns], [115, 7, 0.25, 3]);
  const n = T.costOf({ events: [], index: '', gold: [] });
  assert.deepEqual([n.tok_in, n.tok_out, n.usd, n.turns], [null, null, null, null]);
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
  const proto = rd(`${PROTOCOL_DIR}/log.md`, 'z'.repeat(400));
  const protoK = rd(`${PROTOCOL_DIR}/knowledge.md`, 'w'.repeat(400)); // path contains "knowledge" but is a protocol file
  const r = T.usefulOf({ pairs: [rd(A, 'x'.repeat(40)), other, proto, protoK], index: '' }, [G]);
  assert.deepEqual([r.ret_tok, r.useful_tok, r.reached], [20, 10, 1]);
  const ng = T.usefulOf({ pairs: [other], index: '' }, []);
  assert.deepEqual([ng.ret_tok, ng.useful_pct, ng.reached], [10, null, null]);
});
test('usefulOf: a gold path containing /protocol/ is still read as gold; only the framework protocol dir is ignored', () => {
  const gp = 'knowledge/protocol/design.md';
  const r = T.usefulOf({ pairs: [rd(`/tmp/b/bank/${gp}`, 'x'.repeat(40)), rd(`${PROTOCOL_DIR}/log.md`, 'z'.repeat(400))], index: '' }, [gp]);
  assert.deepEqual([r.ret_tok, r.useful_tok, r.reached], [10, 10, 1]);
});
test('parseIndex: every non-empty line; rows carry scope + note names; collapsed lines list their notes', () => {
  const e = T.parseIndex('# INDEX: head\n## demo\n- a: alpha summary\n- b: beta\n## global\n- g: gamma\n');
  assert.equal(e.length, 6);
  assert.deepEqual(e.filter(x => x.isRow).map(x => [x.scope, x.notes, x.collapsed]), [['demo', ['a'], false], ['demo', ['b'], false], ['global', ['g'], false]]);
  assert.deepEqual(e.filter(x => !x.isRow).map(x => x.notes), [[], [], []]);
  const c = T.parseIndex('# INDEX: head\n- knowledge/demo: 3 notes (a, b, c)\n');
  assert.deepEqual([c[1].isRow, c[1].collapsed, c[1].scope, c[1].notes], [true, true, 'demo', ['a', 'b', 'c']]);
  assert.deepEqual(T.parseIndex(''), []);
});
test('parseSearchHits: hit = path line + indented snippet lines; # lines are status; leading indented lines are stray', () => {
  const s = T.parseSearchHits('# mode: fts-only (x)\n  > orphan\nknowledge/a.md\tfts\tbm25=1\tsum\n  > snip\nknowledge/b.md\tfts\tbm25=2\tsum2\n  > s2\n  > s3\n');
  assert.deepEqual(s.status, ['# mode: fts-only (x)']);
  assert.deepEqual(s.stray, ['  > orphan']);
  assert.deepEqual(s.hits.map(h => h.head), ['knowledge/a.md\tfts\tbm25=1\tsum', 'knowledge/b.md\tfts\tbm25=2\tsum2']);
  assert.equal(s.hits[1].text, 'knowledge/b.md\tfts\tbm25=2\tsum2\n  > s2\n  > s3');
  assert.deepEqual(T.parseSearchHits('# no matches\n'), { status: ['# no matches'], stray: [], hits: [] });
});
test('usefulOfHits: one unit per hit, useful when its path line names a gold file', () => {
  const hits = [{ head: `${G}\tfts`, text: 'x'.repeat(40) }, { head: 'knowledge/payments-api/z.md\tfts', text: 'y'.repeat(40) }];
  assert.deepEqual(T.usefulOfHits(hits, [G]), [{ tok: 10, useful: true, named: true }, { tok: 10, useful: false, named: false }]);
  assert.deepEqual(T.usefulOfHits(hits, []).map(u => u.useful), [false, false]);
});
test('hitCost: tok = est of the whole output; useful_tok = tokens of hits naming gold; no gold -> 0 useful', () => {
  const hits = [{ head: `${G}\tfts`, text: 'x'.repeat(40) }, { head: 'knowledge/payments-api/z.md\tfts', text: 'y'.repeat(40) }];
  assert.deepEqual(T.hitCost(hits, 'z'.repeat(100), [G]), { tok: 25, useful_tok: 10 });
  assert.deepEqual(T.hitCost(hits, 'z'.repeat(100), []), { tok: 25, useful_tok: 0 });
});
test('usefulOf: a gold name must end at a boundary: a.md.bak and a.md2 are not a.md; a.md:3:, quote, apostrophe, trailing dot and end of string are', () => {
  const gp = 'knowledge/p/a.md';
  const useful = (name, input, text) => T.usefulOf({ pairs: [{ id: 'x', name, input, text }], index: '' }, [gp]).useful_tok;
  assert.equal(useful('Read', { file_path: '/b/knowledge/p/a.md.bak' }, 'x'.repeat(40)), 0);
  assert.equal(useful('Read', { file_path: '/b/knowledge/p/a.md2' }, 'x'.repeat(40)), 0);
  assert.equal(useful('Read', { file_path: '/b/knowledge/p/a.md' }, 'x'.repeat(40)), 10);
  for (const line of ['/b/knowledge/p/a.md:3:hit', '"/b/knowledge/p/a.md"', "'/b/knowledge/p/a.md'", 'see /b/knowledge/p/a.md.', '/b/knowledge/p/a.md'])
    assert.ok(useful('Grep', { path: '/b/knowledge' }, line) > 0, line);
  for (const line of ['/b/knowledge/p/a.md.bak:1:x', '/b/knowledge/p/a.md2:1:x', '/b/knowledge/p/a.md-old:1:x'])
    assert.equal(useful('Grep', { path: '/b/knowledge' }, line), 0, line);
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

test('usefulOf: a path segment named grep does not make `cat` a grep call; a piped grep still is one', () => {
  const body = 'p99 is 340ms\nline two';
  const cat = { id: 'c', name: 'Bash', input: { command: `cat /tmp/grep/bank/${G}` }, text: body };
  const r = T.usefulOf({ pairs: [cat], index: '' }, [G]);
  assert.equal(r.reached, 1); assert.equal(r.useful_tok, T.est(body)); // one whole-text read unit, useful
  const piped = { id: 'p', name: 'Bash', input: { command: `cd /tmp/b && ls | grep -rn slo ${A}` }, text: `${A}:3:p99` };
  assert.equal(T.usefulOf({ pairs: [piped], index: '' }, [G]).reached, 1); // grep after a pipe/&&: per-line units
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
test('fmtCost: unmatched shown only when > 0', () => {
  const c = { tok_in: 100, tok_out: 5, usd: 0.1, turns: 3, ret_tok: 40, useful_tok: 10, useful_pct: 0.25, reached: 1 };
  assert.equal(T.fmtCost({ ...c, unmatched: 2 }), 'in=100 out=5 usd=0.100 turns=3 ret=40 useful=25% reached=1 unmatched=2');
  assert.ok(!T.fmtCost({ ...c, unmatched: 0 }).includes('unmatched'));
});
test('fmtCost: usage missing (no result event) prints n/a, not null', () => {
  const s = T.fmtCost({ tok_in: null, tok_out: null, usd: null, turns: null, ret_tok: 7, useful_tok: 0, useful_pct: 0, reached: 0, unmatched: 0 });
  assert.equal(s, 'in=n/a out=n/a usd=n/a turns=n/a ret=7 useful=0% reached=0');
});
test('fmtCost: rounding of usd (3 places) and useful percent (whole)', () => {
  const c = { tok_in: 1, tok_out: 1, turns: 1, ret_tok: 1, useful_tok: 1, reached: 1, unmatched: 0 };
  assert.match(T.fmtCost({ ...c, usd: 0.9996, useful_pct: 0.256 }), /usd=1\.000 .* useful=26% /);
  assert.match(T.fmtCost({ ...c, usd: 0.1234, useful_pct: 0.254 }), /usd=0\.123 .* useful=25% /);
});
