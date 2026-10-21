import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { search, ftsQuery, rrf } from './search.mjs';

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'bank-s-')));
const put = (root, rel, s) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); };
const note = (summary, source = 'src/a.ts', body = 'body') => `---\nsource: ${source}\ncreated: 2026-01-01\nsummary: ${summary}\n---\n${body}\n`;
const mk = () => {
  const b = tmp();
  put(b, 'knowledge/global/pool.md', note('Database pool exhaustion', 'src/pool.ts', 'raise max connections'));
  put(b, 'knowledge/p/jet.md', note('Jet BigQuery export', 'jet-bq/export.py', 'tìm kiếm ngữ nghĩa với embeddings'));
  put(b, 'knowledge/p/retry.md', note('Retry with backoff', 'src/retry.ts', 'exponential backoff jitter'));
  return b;
};
// stub embed: counts texts, vector = [has "pool", has "backoff"]
const stub = () => { const f = async ts => { f.n += ts.length; return ts.map(t => [/pool/i.test(t) ? 1 : 0, /backoff/i.test(t) ? 1 : 0, 0.1]); }; f.n = 0; return f; };
const quiet = { warn: () => {} };

test('fts-only: ranks, summary returned, source: field searchable, diacritics folded', async () => {
  const b = mk();
  const r = await search(b, 'backoff', { mode: 'fts' });
  assert.equal(r[0].path, 'knowledge/p/retry.md'); assert.equal(r[0].summary, 'Retry with backoff');
  assert.equal((await search(b, 'pool.ts', { mode: 'fts' }))[0].path, 'knowledge/global/pool.md'); // only in source:
  assert.equal((await search(b, 'tim kiem ngu nghia', { mode: 'fts' }))[0].path, 'knowledge/p/jet.md');
  assert.equal((await search(b, 'tìm kiếm', { mode: 'fts' }))[0].path, 'knowledge/p/jet.md');
  assert.equal((await search(b, 'jet-bq', { mode: 'fts' }))[0].path, 'knowledge/p/jet.md');
  rmSync(b, { recursive: true });
});

test('sanitisation: hostile queries never throw', async () => {
  const b = mk();
  for (const q of ['', '   ', '"', 'a"b', 'jet-bq', 'AND', 'OR NOT', 'NEAR(a b)', '*', 'a*', 'col:x', '(a', 'a)', '"unclosed', "it's", '-', '^x', '{}', 'tìm kiếm'])
    await assert.doesNotReject(search(b, q, { mode: 'fts' }), q);
  assert.deepEqual(await search(b, '', { mode: 'fts' }), []);
  assert.equal(ftsQuery('jet-bq AND "x"'), '"jet" OR "bq" OR "AND" OR "x"');
  rmSync(b, { recursive: true });
});

test('incremental: unchanged not re-embedded, changed re-indexed, deleted removed', async () => {
  const b = mk(), e = stub();
  await search(b, 'pool', { embed: e });
  assert.equal(e.n, 3 + 1); // 3 notes + query
  e.n = 0; await search(b, 'pool', { embed: e });
  assert.equal(e.n, 1);
  put(b, 'knowledge/p/retry.md', note('Retry with zebra', 'src/retry.ts', 'changed'));
  e.n = 0; await search(b, 'zebra', { embed: e });
  assert.equal(e.n, 2); // 1 changed note + query
  assert.equal((await search(b, 'zebra', { mode: 'fts' }))[0].summary, 'Retry with zebra');
  rmSync(join(b, 'knowledge/p/retry.md'));
  assert.deepEqual(await search(b, 'zebra', { mode: 'fts' }), []);
  assert.ok(!(await search(b, 'pool', { embed: e, k: 10 })).some(h => h.path.endsWith('retry.md')));
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  rmSync(b, { recursive: true });
});

test('model change re-embeds all', async () => {
  const b = mk(), e = stub();
  await search(b, 'pool', { embed: e, model: 'm1' });
  e.n = 0; await search(b, 'pool', { embed: e, model: 'm1' });
  assert.equal(e.n, 1);
  e.n = 0; await search(b, 'pool', { embed: e, model: 'm2' });
  assert.equal(e.n, 4);
  rmSync(b, { recursive: true });
});

test('RRF merge order with stubbed embed', async () => {
  assert.deepEqual(rrf([['a', 'b', 'c'], ['c', 'b']]).map(x => x.path), ['c', 'b', 'a']);
  const b = mk(), e = stub();
  // fts for "backoff": retry only; sem for "backoff": retry first. hybrid and sem start with retry.
  assert.equal((await search(b, 'backoff', { embed: e }))[0].path, 'knowledge/p/retry.md');
  const s = await search(b, 'pool', { embed: e, mode: 'sem' });
  assert.equal(s[0].path, 'knowledge/global/pool.md'); assert.ok(s[0].score > 0.9);
  // a semantic-only hit (no keyword match) still shows in hybrid
  const h = await search(b, 'pool zzz', { embed: e, k: 5 });
  assert.equal(h[0].path, 'knowledge/global/pool.md');
  rmSync(b, { recursive: true });
});

test('fallback: embed throws -> fts results, warning, no throw', async () => {
  const b = mk(), w = [];
  const r = await search(b, 'backoff', { embed: async () => { throw new Error('down'); }, warn: m => w.push(m) });
  assert.equal(r[0].path, 'knowledge/p/retry.md'); assert.equal(w.length, 1); assert.match(w[0], /keyword only/);
  rmSync(b, { recursive: true });
});

test('cli: dead ollama -> exit 0, stderr warning, results on stdout; --json; --k; --fts-only', () => {
  const b = mk();
  const run = (...a) => spawnSync('node', [new URL('./bank.mjs', import.meta.url).pathname, 'search', ...a], { env: { ...process.env, MEMORY_BANK: b, OLLAMA_HOST: 'http://127.0.0.1:1' }, encoding: 'utf8' });
  const r = run('backoff', 'jitter');
  assert.equal(r.status, 0); assert.match(r.stderr, /keyword only/); assert.match(r.stdout, /^knowledge\/p\/retry\.md\t/);
  assert.equal(JSON.parse(run('pool', '--json', '--k', '1').stdout).results.length, 1);
  assert.equal(run('pool', '--fts-only').stderr, '');
  assert.equal(run('"', '(').status, 0);
  rmSync(b, { recursive: true });
});
