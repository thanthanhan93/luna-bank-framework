import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, score } from '../eval/search.mjs';

test('score: recall, hit@1, mrr', () => {
  const s = score(['x', 'a', 'b'], ['a', 'c'], 3);
  assert.equal(s.recall, 0.5); assert.equal(s.hit1, 0); assert.equal(s.mrr, 0.5);
  assert.equal(score(['a'], [], 3).answered, 1);
});

test('evaluate: aggregates by kind, n/a runner, empty expected', async () => {
  const queries = [
    { q: 'one', expected: ['a.md'], lang: 'en', kind: 'exact' },
    { q: 'two', expected: ['b.md', 'c.md'], lang: 'vi', kind: 'paraphrase' },
    { q: 'none', expected: [], lang: 'en', kind: 'exact' },
  ];
  const table = { one: ['a.md', 'z.md'], two: ['z.md', 'b.md'], none: ['z.md'] };
  const { summary } = await evaluate(queries, { good: async q => table[q], sem: async () => null }, 2);
  const all = summary.good.all;
  assert.equal(all.n, 2); assert.equal(all.recall, 0.75); assert.equal(all.hit1, 0.5); assert.equal(all.mrr, 0.75);
  assert.equal(all.answered, 1); assert.equal(summary.good['lang:vi'].recall, 0.5);
  assert.equal(summary.sem.all, null);
});
