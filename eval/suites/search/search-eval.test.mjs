import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluate, score, searchRunner, queryFiles } from './search.mjs';
import { cases } from './suite.mjs';
import { tmp } from '../../../bin/testkit.mjs';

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
  /** @type {Record<string, string[]>} */
  const table = { one: ['a.md', 'z.md'], two: ['z.md', 'b.md'], none: ['z.md'] };
  const { summary } = /** @type {{ summary: Record<string, any> }} */ (await evaluate(queries, { good: async (/** @type {string} */ q) => table[q], sem: async () => null }, 2));
  const all = summary.good.all;
  assert.equal(all.n, 2); assert.equal(all.recall, 0.75); assert.equal(all.hit1, 0.5); assert.equal(all.mrr, 0.75);
  assert.equal(all.answered, 1); assert.equal(summary.good['lang:vi'].recall, 0.5);
  assert.equal(summary.sem.all, null);
});

test('searchRunner: noEmbed resets per query; only "embeddings unavailable" marks n/a', async () => {
  const fake = async (/** @type {string} */ _b, /** @type {string} */ q, /** @type {{ warn: (m: string) => void }} */ { warn }) => {
    if (q === 'down') warn('bank: search: embeddings unavailable (x); keyword only');
    if (q === 'busy') warn('bank: search: index busy (x); using existing index');
    return [{ path: `${q}.md` }];
  };
  const run = searchRunner(fake, '/b', 5, 'hybrid');
  assert.deepEqual(await run('ok1'), ['ok1.md']);
  assert.equal(await run('down'), null);
  assert.deepEqual(await run('ok2'), ['ok2.md']);
  assert.deepEqual(await run('busy'), ['busy.md']);
  assert.deepEqual(await searchRunner(fake, '/b', 5, 'fts')('down'), ['down.md']);
});

test('evaluate: any kind value (mixed) gets its own group; --queries repeats', async () => {
  const queries = [{ q: 'one', expected: ['a.md'], lang: 'en', kind: 'mixed' }, { q: 'two', expected: ['b.md'], lang: 'vi', kind: 'weird-kind' }];
  const { summary } = /** @type {{ summary: Record<string, any> }} */ (await evaluate(queries, { r: async (/** @type {string} */ q) => (q === 'one' ? ['a.md'] : ['x.md']) }, 1));
  assert.equal(summary.r['kind:mixed'].recall, 1); assert.equal(summary.r['kind:weird-kind'].recall, 0);
  assert.deepEqual(queryFiles(['--k', '5', '--queries', 'a.jsonl', '--queries', 'b.jsonl']), ['a.jsonl', 'b.jsonl']);
});

test('queryFiles: default run reads every query file the suite manifest declares (101 cases)', () => {
  const defaults = queryFiles([]);
  const read = defaults.flatMap(f => readFileSync(f, 'utf8').split('\n').filter(l => l.trim()));
  assert.equal(read.length, 101);
  assert.equal(read.length, cases.length);
  assert.deepEqual(defaults.map(f => basename(f)).sort(), [...new Set(cases.map(c => c.file))].sort());
});

test('eval/suites/search default bank resolves via ~/.config/luna-bank/bank symlink when MEMORY_BANK unset', () => {
  const home = tmp('eval-home-');
  const target = join(home, 'my-other-bank');
  mkdirSync(target);
  mkdirSync(join(home, '.config', 'luna-bank'), { recursive: true });
  symlinkSync(target, join(home, '.config', 'luna-bank', 'bank'));
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: home };
  delete env.MEMORY_BANK;
  const r = spawnSync('node', ['-e', "import('./search.mjs').then(m => console.log(m.defaultBank ? m.defaultBank() : 'no defaultBank'))"], { env, cwd: new URL('.', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(r.stdout.trim(), target);
});
