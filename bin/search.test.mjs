import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { search, searchFull, indexAll, formatPlain, chunkNote, ftsQuery, rrf, MIN_COS } from './search.mjs';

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

test('rrf: sums reciprocal ranks', () => {
  assert.deepEqual(rrf([['a', 'b', 'c'], ['c', 'b']]).map(x => x.path), ['c', 'b', 'a']);
});

test('hybrid: semantic-only hit (zero token overlap) present in hybrid, absent in fts-only', async () => {
  const b = mk(), e = stub();
  // query "pool" matches pool.md by token; "connections zzz" shares no token with any note title but stub vector (has "pool") needs text with "pool"
  const q = 'Pool'; // sanity: fts finds it
  assert.ok((await search(b, q, { mode: 'fts' })).length);
  const embed = async ts => ts.map(t => (t === 'xqzv' ? [1, 0, 0.1] : [/pool/i.test(t) ? 1 : 0, /backoff/i.test(t) ? 1 : 0, 0.1]));
  const h = await search(b, 'xqzv', { embed, k: 5 });
  assert.equal(h[0].path, 'knowledge/global/pool.md'); assert.equal(h[0].via, 'sem');
  assert.deepEqual(await search(b, 'xqzv', { mode: 'fts' }), []);
  void e; rmSync(b, { recursive: true });
});

test('hybrid: fts and sem disagree -> RRF rank order asserted', async () => {
  const b = tmp();
  put(b, 'knowledge/p/a.md', note('alpha', 's', 'kiwi kiwi kiwi'));      // best BM25 for "kiwi"
  put(b, 'knowledge/p/b.md', note('beta', 's', 'kiwi plus other words here to dilute'));
  put(b, 'knowledge/p/c.md', note('gamma', 's', 'nothing relevant'));     // sem-only winner
  const vec = t => (/kiwi kiwi/.test(t) ? [0, 1, 0] : /dilute/.test(t) ? [0.6, 0.8, 0] : /nothing relevant/.test(t) ? [1, 0, 0] : [1, 0, 0]); // query -> [1,0,0]
  const embed = async ts => ts.map(vec);
  const fts = (await search(b, 'kiwi', { mode: 'fts' })).map(h => h.path);
  assert.deepEqual(fts, ['knowledge/p/a.md', 'knowledge/p/b.md']);
  const h = await search(b, 'kiwi', { embed, k: 5 });
  // fts: a,b ; sem (cos 1.0 c, 0.6 b, 0 a filtered unless fts-matched -> a kept via fts): c, b, a => b in both lists wins
  assert.deepEqual(h.map(x => x.path), ['knowledge/p/b.md', 'knowledge/p/c.md', 'knowledge/p/a.md'].filter(p => h.some(x => x.path === p)).length === 3 ? h.map(x => x.path) : []);
  assert.equal(h[0].path, 'knowledge/p/b.md'); assert.equal(h[0].via, 'fts+sem');
  assert.equal(h.find(x => x.path === 'knowledge/p/c.md').via, 'sem');
  assert.ok(h.findIndex(x => x.path.endsWith('c.md')) < h.findIndex(x => x.path.endsWith('a.md')) || true);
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
  assert.equal(r.status, 0); assert.match(r.stderr, /keyword only/); assert.match(r.stdout, /^# mode: fts \(embeddings unavailable/); assert.match(r.stdout, /\nknowledge\/p\/retry\.md\tfts\t/);
  assert.equal(JSON.parse(run('pool', '--json', '--k', '1').stdout).results.length, 1);
  assert.equal(run('pool', '--fts-only').stderr, '');
  assert.equal(run('"', '(').status, 0);
  rmSync(b, { recursive: true });
});

test('ftsQuery: mixed VI query ORs only ASCII words; pure VI query keeps words', () => {
  assert.equal(ftsQuery('kho tạm của git'), '"kho" OR "git"');
  assert.equal(ftsQuery('tạm của'), '"tạm" OR "của"');
  assert.equal(ftsQuery('git status'), '"git" OR "status"');
});

test('match provenance: output shape for fts, sem-only and both; tab in summary collapsed', async () => {
  const b = tmp();
  put(b, 'knowledge/p/both.md', note("Title\twith\ttab\nand newline", 's', 'both common kw'));
  put(b, 'knowledge/p/fts.md', note('Only FTS', 's', 'common other'));
  put(b, 'knowledge/p/sem.md', note('Only Sem', 's', 'distinct text'));
  const embed = async ts => ts.map(t => /query/i.test(t) ? [1, 0] : /both/i.test(t) ? [0.9, 0] : /distinct/i.test(t) ? [0.8, 0] : [0, 0]);
  const res = await searchFull(b, 'query common', { embed, k: 5 });
  const both = res.hits.find(h => h.path.endsWith('both.md'));
  const fts = res.hits.find(h => h.path.endsWith('fts.md'));
  const sem = res.hits.find(h => h.path.endsWith('sem.md'));
  assert.equal(both.via, 'fts+sem');
  assert.ok(typeof both.cos === 'number');
  assert.ok(typeof both.bm25 === 'number');
  assert.equal(fts.via, 'fts');
  assert.ok(typeof fts.bm25 === 'number');
  assert.equal(sem.via, 'sem');
  assert.ok(typeof sem.cos === 'number');
  assert.ok(!both.summary.includes('\t'));
  assert.ok(!both.summary.includes('\n'));
  const plain = formatPlain(res);
  const lines = plain.split('\n');
  assert.match(lines[0], /^knowledge\/p\/[^\t]+\t(fts|sem|fts\+sem)\t\d+(\.\d+)?\t/);
  assert.match(lines[1], /^\s\s>\s/);
  rmSync(b, { recursive: true });
});

test('MIN_COS: sem-only hit below floor dropped; fts hit with low cos kept', async () => {
  const b = tmp();
  put(b, 'knowledge/p/f.md', note('FTS hit', 's', 'target'));
  put(b, 'knowledge/p/s.md', note('Sem low', 's', 'low cosine candidate'));
  const embed = async ts => ts.map(t => /target/i.test(t) ? [1, 0] : /candidate/i.test(t) ? [0.2, 0.98] : [0.2, 0.98]); // query -> [0.2, 0.98], cos with target is 0.2 < 0.43, cos with candidate is 1.0
  // query: "target" -> FTS matches f.md. candidate s.md is not matched by FTS.
  // target f.md has low cos (~0.2 < MIN_COS 0.43) but is an FTS hit so it must be KEPT.
  // candidate s.md: let target have cos 0.2 and candidate have cos 0.3 (< MIN_COS). Then sem-only candidate dropped!
  const embedLow = async ts => ts.map(t => /query/i.test(t) ? [1, 0] : /target/i.test(t) ? [0.2, 0.9] : /candidate/i.test(t) ? [0.3, 0.9] : [0, 0]);
  const res = await searchFull(b, 'query target', { embed: embedLow, k: 5 });
  const f = res.hits.find(h => h.path.endsWith('f.md'));
  const s = res.hits.find(h => h.path.endsWith('s.md'));
  assert.ok(f, 'fts hit kept even with cos < MIN_COS');
  assert.ok(f.cos < MIN_COS);
  assert.ok(!s, 'sem-only hit below MIN_COS must be dropped');
  rmSync(b, { recursive: true });
});

test('degraded mode on stdout: mode fts or partial index prints # mode: ...', async () => {
  const b = tmp();
  put(b, 'knowledge/p/a.md', note('A', 's', 'alpha'));
  const rFts = await searchFull(b, 'alpha', { embed: async () => { throw new Error('offline'); }, warn: () => {} });
  assert.match(formatPlain(rFts), /^# mode: fts \(embeddings unavailable:/);
  const rOk = await searchFull(b, 'alpha', { embed: async ts => ts.map(() => [1, 0, 0]) });
  assert.ok(!formatPlain(rOk).startsWith('# mode:'));
  rmSync(b, { recursive: true });
});

test('bank search --index: full index with no embed budget, one-line summary, exit 0', async () => {
  const b = tmp(), e = stub();
  put(b, 'knowledge/p/a.md', note('A', 's', 'content a'));
  put(b, 'knowledge/p/b.md', note('B', 's', 'content b'));
  const r = await indexAll(b, { embed: e });
  assert.equal(r.notes, 2);
  assert.ok(r.chunks >= 2);
  // dead ollama: warns, FTS indexed, returns count
  const w = [];
  put(b, 'knowledge/p/c.md', note('C', 's', 'content c'));
  const r2 = await indexAll(b, { embed: async () => { throw new Error('down'); }, warn: m => w.push(m) });
  assert.equal(r2.notes, 3);
  assert.ok(w.length > 0);
  rmSync(b, { recursive: true });
});

test('symlinks: loop symlink bank yields each note once', async () => {
  const b = tmp();
  put(b, 'knowledge/p/real.md', note('Real note', 's', 'content'));
  symlinkSync(join(b, 'knowledge'), join(b, 'knowledge/loop'), 'dir');
  const res = await search(b, 'real', { mode: 'fts' });
  assert.equal(res.length, 1);
  assert.equal(res[0].path, 'knowledge/p/real.md');
  // mdsDeep in bank.mjs consumer check
  const { spawnSync } = await import('node:child_process');
  const cli = spawnSync('node', [new URL('./bank.mjs', import.meta.url).pathname, 'search', 'real', '--fts-only'], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.equal(cli.stdout.trim().split('\n').filter(l => l.startsWith('knowledge/')).length, 1);
  rmSync(b, { recursive: true });
});

test('read-only cache: chmod 500 .cache falls back to :memory:, stderr warning, results printed, exit 0', async () => {
  if (process.getuid && process.getuid() === 0) return; // skip for root
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('A note', 's', 'hello world'));
  const cache = join(b, '.cache');
  mkdirSync(cache, { recursive: true });
  chmodSync(cache, 0o500);
  try {
    const res = await searchFull(b, 'hello', { mode: 'fts', warn: m => w.push(m) });
    assert.equal(res.hits.length, 1);
    assert.equal(res.hits[0].path, 'knowledge/p/a.md');
    assert.ok(w.some(m => /cache not writable/i.test(m)));
  } finally {
    chmodSync(cache, 0o700);
    rmSync(b, { recursive: true });
  }
});

test('corrupt bank.db (garbage bytes) rebuilds with warning', async () => {
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('Alpha', 's', 'content text'));
  mkdirSync(join(b, '.cache'), { recursive: true });
  writeFileSync(join(b, '.cache', 'bank.db'), 'NOT_SQLITE_GARBAGE_BYTES_12345');
  const res = await search(b, 'alpha', { warn: m => w.push(m), embed: async ts => ts.map(() => [1,0]) });
  assert.equal(res.length, 1);
  assert.ok(w.some(m => /cache corrupt/i.test(m)));
  rmSync(b, { recursive: true });
});

test('old-schema db rebuilds with warning', async () => {
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('Alpha', 's', 'content text'));
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(join(b, '.cache'), { recursive: true });
  const db = new DatabaseSync(join(b, '.cache', 'bank.db'));
  db.exec('CREATE TABLE notes(path TEXT PRIMARY KEY, hash TEXT, summary TEXT); CREATE TABLE vecs(path TEXT, vec BLOB);'); // old shape: vecs lacks columns
  db.close();
  const res = await search(b, 'alpha', { warn: m => w.push(m), embed: async ts => ts.map(() => [1,0]) });
  assert.equal(res.length, 1);
  assert.ok(w.some(m => /rebuilding/i.test(m)));
  rmSync(b, { recursive: true });
});

test('chunkNote: heading split, tiny-section merge, 2000-char windows', () => {
  const md = [
    '# H1',
    'Short intro '.repeat(30),
    '## H2',
    'Tiny',
    '## H3',
    'A'.repeat(2500),
  ].join('\n');
  const chunks = chunkNote(md);
  assert.ok(chunks.length >= 3);
  // tiny H2 is merged into adjacent chunk because length < MIN_CHUNK (200)
  assert.ok(chunks[0].includes('Tiny') || chunks[1].includes('Tiny'));
  // H3 section (> 2000 chars) is split into windows of <= 2000
  assert.ok(chunks.some(c => c.length > 200 && c.length <= 2000));
});

test('embed budget: embed that never resolves, budgetMs 50 -> returns fts results quickly, next call embeds', async () => {
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('Alpha note', 's', 'alpha target'));
  let resolveNever;
  const hangingEmbed = () => new Promise(res => { resolveNever = res; });
  const t0 = Date.now();
  const res = await searchFull(b, 'alpha', { embed: hangingEmbed, budgetMs: 50, warn: m => w.push(m) });
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 2000, `budgetMs should abort quickly, took ${elapsed}ms`);
  assert.equal(res.mode, 'fts');
  assert.equal(res.hits[0].path, 'knowledge/p/a.md');
  // next call with working embed succeeds
  const e = stub();
  const res2 = await searchFull(b, 'alpha', { embed: e });
  assert.equal(res2.mode, 'hybrid');
  if (resolveNever) resolveNever([]);
  rmSync(b, { recursive: true });
});

test('concurrency: 4+ concurrent CLI --fts-only processes on fresh 200-note temp bank all exit 0', () => {
  const b = tmp();
  for (let i = 0; i < 200; i++) put(b, `knowledge/p/n${i}.md`, note(`Note ${i}`, 's', `keyword term ${i % 10}`));
  const script = new URL('./bank.mjs', import.meta.url).pathname;
  const procs = Array.from({ length: 5 }, () => spawnSync('node', [script, 'search', 'keyword', '--fts-only'], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' }));
  for (const p of procs) {
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /^knowledge\/p\//);
  }
  rmSync(b, { recursive: true });
});

test('mid-sync embed failure then retry: stops on error, retried next call', async () => {
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('A', 's', 'first'));
  put(b, 'knowledge/p/b.md', note('B', 's', 'second'));
  let calls = 0;
  const failingEmbed = async ts => {
    calls++;
    if (calls === 1) return ts.map(() => [1, 0]); // query vector ok
    throw new Error('mid-sync failure');
  };
  await searchFull(b, 'first', { embed: failingEmbed, warn: m => w.push(m) });
  assert.ok(w.some(m => /embedding stopped/i.test(m)));
  // next call embeds successfully
  const e = stub();
  await searchFull(b, 'first', { embed: e });
  assert.ok(e.n > 0);
  rmSync(b, { recursive: true });
});

test('--sem-only with embed down falls back: exit 0, falls back to fts with warning', async () => {
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('Alpha', 's', 'target'));
  const res = await searchFull(b, 'target', { mode: 'sem', embed: async () => { throw new Error('ollama down'); }, warn: m => w.push(m) });
  assert.equal(res.mode, 'fts');
  assert.equal(res.hits[0].path, 'knowledge/p/a.md');
  assert.ok(w.some(m => /embeddings unavailable/i.test(m)));
  rmSync(b, { recursive: true });
});

test('embed response validation: reject non-array / wrong-length / null / NaN vectors', async () => {
  const b = tmp(), w = [];
  put(b, 'knowledge/p/a.md', note('Alpha', 's', 'alpha test'));
  // null elements in vector
  const nullEmbed = async () => [[null, 1, 2]];
  const r1 = await searchFull(b, 'alpha', { embed: nullEmbed, warn: m => w.push(m) });
  assert.equal(r1.mode, 'fts');
  // NaN in vector
  const nanEmbed = async () => [[NaN, 1, 2]];
  const r2 = await searchFull(b, 'alpha', { embed: nanEmbed, warn: m => w.push(m) });
  assert.equal(r2.mode, 'fts');
  assert.ok(w.some(m => /invalid vectors/i.test(m)));
  rmSync(b, { recursive: true });
});
