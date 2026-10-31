import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluate, score, searchRunner, queryFiles } from '../eval/search.mjs';
import { tmp } from './testkit.mjs';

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
  const { summary } = await evaluate(queries, { good: async q => ({ paths: table[q], hits: null, status: null }), sem: async () => null }, 2);
  const all = summary.good.all;
  assert.equal(all.n, 2); assert.equal(all.recall, 0.75); assert.equal(all.hit1, 0.5); assert.equal(all.mrr, 0.75);
  assert.equal(all.answered, 1); assert.equal(summary.good['lang:vi'].recall, 0.5);
  assert.equal(summary.sem.all, null);
});

test('searchRunner: noEmbed resets per query; only "embeddings unavailable" marks n/a', async () => {
  const fakeSearch = async (_b, q, { warn }) => {
    if (q === 'down') warn('bank: search: embeddings unavailable (x); keyword only');
    if (q === 'busy') warn('bank: search: index busy (x); using existing index');
    return { status: '', hits: [{ path: `${q}.md` }] };
  };
  const run = searchRunner(fakeSearch, '/b', 5, 'hybrid');
  assert.deepEqual((await run('ok1')).paths, ['ok1.md']);
  assert.equal(await run('down'), null);
  assert.deepEqual((await run('ok2')).paths, ['ok2.md']); // flag reset
  assert.deepEqual((await run('busy')).paths, ['busy.md']); // other warnings keep results
  assert.deepEqual((await searchRunner(fakeSearch, '/b', 5, 'fts')('down')).paths, ['down.md']);
});

test('evaluate: any kind value (mixed) gets its own group; --queries repeats', async () => {
  const queries = [{ q: 'one', expected: ['a.md'], lang: 'en', kind: 'mixed' }, { q: 'two', expected: ['b.md'], lang: 'vi', kind: 'weird-kind' }];
  const { summary } = await evaluate(queries, { r: async q => ({ paths: q === 'one' ? ['a.md'] : ['x.md'], hits: null, status: null }) }, 1);
  assert.equal(summary.r['kind:mixed'].recall, 1); assert.equal(summary.r['kind:weird-kind'].recall, 0);
  assert.deepEqual(queryFiles(['--k', '5', '--queries', 'a.jsonl', '--queries', 'b.jsonl']), ['a.jsonl', 'b.jsonl']);
  assert.equal(queryFiles([]).length, 1);
});

test('evaluate: tok/q and useful% from formatPlain; empty expected is all non-useful; null hits -> n/a', async () => {
  const hit = (path, snippet) => ({ path, via: 'fts', bm25: -1, summary: 's', snippet });
  const queries = [{ q: 'one', expected: ['a.md'], lang: 'en', kind: 'exact' }, { q: 'none', expected: [], lang: 'en', kind: 'exact' }];
  const res = { one: [hit('a.md', 'x'.repeat(40)), hit('z.md', 'y'.repeat(40))], none: [hit('z.md', 'y'.repeat(40))] };
  const runners = { r: async q => ({ paths: res[q].map(h => h.path), hits: res[q], status: '' }), rg: async q => ({ paths: res[q].map(h => h.path), hits: null, status: null }) };
  const { perQuery, summary } = await evaluate(queries, runners, 5);
  assert.ok(perQuery[0].modes.r.tok > perQuery[1].modes.r.tok);
  assert.ok(perQuery[0].modes.r.useful_tok > 0 && perQuery[0].modes.r.useful_tok < perQuery[0].modes.r.tok);
  assert.equal(perQuery[1].modes.r.useful_tok, 0);
  assert.ok(summary.r.all.useful > 0 && summary.r.all.useful < 1);
  assert.equal(summary.rg.all.tok, null); assert.equal(summary.rg.all.useful, null);
  assert.equal(summary.rg.all.recall, 1);
});

test('eval/search default bank resolves via ~/.config/luna-bank/bank symlink when MEMORY_BANK unset', () => {
  const home = tmp('eval-home-');
  const target = join(home, 'my-other-bank');
  mkdirSync(target);
  mkdirSync(join(home, '.config', 'luna-bank'), { recursive: true });
  symlinkSync(target, join(home, '.config', 'luna-bank', 'bank'));
  const env = { ...process.env, HOME: home };
  delete env.MEMORY_BANK;
  const r = spawnSync('node', ['-e', "import('../eval/search.mjs').then(m => console.log(m.defaultBank ? m.defaultBank() : 'no defaultBank'))"], { env, cwd: new URL('.', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(r.stdout.trim(), target);
});
