import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, readFileSync, symlinkSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput } from '../../testkit.mjs';
import { spawnSync } from 'node:child_process';
import { spawnProc } from '../../testkit/proc.mjs';
import { DatabaseSync } from 'node:sqlite';
import { search, searchFull, indexAll, chunkNote, formatPlain } from './search.mjs';

const put = mkput(0);
const note = (/** @type {string} */ summary, source = 'src/a.ts', body = 'body') => `---\nsource: ${source}\ncreated: 2026-01-01\nsummary: ${summary}\n---\n${body}\n`;
const mk = () => {
  const b = tmp();
  put(b, 'knowledge/global/pool.md', note('Database pool exhaustion', 'src/pool.ts', 'raise max connections'));
  put(b, 'knowledge/p/jet.md', note('Jet BigQuery export', 'jet-bq/export.py', 'tìm kiếm ngữ nghĩa với embeddings'));
  put(b, 'knowledge/p/retry.md', note('Retry with backoff', 'src/retry.ts', 'exponential backoff jitter'));
  return b;
};
const stub = () => { const f = async (/** @type {string[]} */ ts) => { f.n += ts.length; return ts.map(t => [/pool/i.test(t) ? 1 : 0, /backoff/i.test(t) ? 1 : 0, 0.1]); }; f.n = 0; return f; };

test('incremental: unchanged not re-embedded, changed re-indexed, deleted removed', async () => {
  const b = mk(), e = stub();
  await search(b, 'pool', { embed: e });
  assert.equal(e.n, 3 + 1);
  e.n = 0; await search(b, 'pool', { embed: e });
  assert.equal(e.n, 1);
  put(b, 'knowledge/p/retry.md', note('Retry with zebra', 'src/retry.ts', 'changed'));
  e.n = 0; await search(b, 'zebra', { embed: e });
  assert.equal(e.n, 2);
  assert.equal((await search(b, 'zebra', { mode: 'fts' }))[0].summary, 'Retry with zebra');
  rmSync(join(b, 'knowledge/p/retry.md'));
  assert.deepEqual(await search(b, 'zebra', { mode: 'fts' }), []);
  assert.ok(!(await search(b, 'pool', { embed: e, k: 10 })).some(h => h.path.endsWith('retry.md')));
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  rmSync(b, { recursive: true });
});

test('bank docs are searchable and removed from results when deleted', async () => {
  const b = mk();
  put(b, 'docs/p/x.md', '# Distinctive manual\n\nquokka reference\n');
  put(b, 'docs/p/no-heading.md', 'quokka fallback\n');
  put(b, 'docs/p/invalid.md', '---\ninvalid_at: retired\n---\n# Hidden\n\nquokka\n');
  let hits = (await searchFull(b, 'quokka', { mode: 'fts' })).hits;
  assert.deepEqual(hits.map(h => [h.path, h.summary]).sort(), [
    ['docs/p/no-heading.md', 'no-heading.md'],
    ['docs/p/x.md', 'Distinctive manual'],
  ]);
  assert.equal((await searchFull(b, 'backoff', { mode: 'fts' })).hits[0].path, 'knowledge/p/retry.md');
  rmSync(join(b, 'docs/p/x.md'));
  hits = (await searchFull(b, 'quokka', { mode: 'fts' })).hits;
  assert.deepEqual(hits.map(h => h.path), ['docs/p/no-heading.md']);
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

test('invalid_at notes are not searchable, also when invalidated after indexing', async () => {
  const b = tmp(), e = stub();
  put(b, 'knowledge/p/a.md', note('A', 's', 'zebra stripes'));
  put(b, 'knowledge/p/b.md', `---\nsource: s\ninvalid_at: 2026-02-01\nsummary: B\n---\nzebra herd\n`);
  let r = await searchFull(b, 'zebra', { embed: e, warn: () => {} });
  assert.deepEqual(r.hits.map(h => h.path), ['knowledge/p/a.md']);
  put(b, 'knowledge/p/a.md', `---\nsource: s\ninvalid_at: 2026-03-01\nsummary: A\n---\nzebra stripes\n`);
  r = await searchFull(b, 'zebra', { embed: e, warn: () => {} });
  assert.equal(r.hits.length, 0);
  rmSync(b, { recursive: true });
});

test('bank search --index: full index with no embed budget, one-line summary, exit 0', async () => {
  const b = tmp(), e = stub();
  put(b, 'knowledge/p/a.md', note('A', 's', 'content a'));
  put(b, 'knowledge/p/b.md', note('B', 's', 'content b'));
  const r = await indexAll(b, { embed: e });
  assert.equal(r.notes, 2);
  assert.ok(r.chunks >= 2);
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
  const cli = spawnSync('node', [new URL('../../bank.mjs', import.meta.url).pathname, 'search', 'real', '--fts-only'], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.equal(cli.stdout.trim().split('\n').filter(l => l.startsWith('knowledge/')).length, 1);
  rmSync(b, { recursive: true });
});

test('read-only cache: chmod 500 .cache falls back to :memory:, stderr warning, results printed, exit 0', async () => {
  if (process.getuid && process.getuid() === 0) return;
  const b = tmp();
  /** @type {string[]} */
  const w = [];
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
  const b = tmp();
  /** @type {string[]} */
  const w = [];
  put(b, 'knowledge/p/a.md', note('Alpha', 's', 'content text'));
  mkdirSync(join(b, '.cache'), { recursive: true });
  writeFileSync(join(b, '.cache', 'bank.db'), 'NOT_SQLITE_GARBAGE_BYTES_12345');
  const res = await search(b, 'alpha', { warn: m => w.push(m), embed: async ts => ts.map(() => [1,0]) });
  assert.equal(res.length, 1);
  assert.ok(w.some(m => /cache corrupt/i.test(m)));
  rmSync(b, { recursive: true });
});

test('old-schema db rebuilds with warning', async () => {
  const b = tmp();
  /** @type {string[]} */
  const w = [];
  put(b, 'knowledge/p/a.md', note('Alpha', 's', 'content text'));
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(join(b, '.cache'), { recursive: true });
  const db = new DatabaseSync(join(b, '.cache', 'bank.db'));
  db.exec('CREATE TABLE notes(path TEXT PRIMARY KEY, hash TEXT, summary TEXT); CREATE TABLE vecs(path TEXT, vec BLOB);');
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
  assert.ok(chunks[0].includes('Tiny') || chunks[1].includes('Tiny'));
  assert.ok(chunks.some(c => c.length > 200 && c.length <= 2000));
});

test('chunkNote: one 2500-char section without headings gives windows of [2000, 500]', () => {
  assert.deepEqual(chunkNote('x'.repeat(2500)).map(c => c.length), [2000, 500]);
});

test('embed budget: embed that never resolves, budgetMs 50 -> returns fts results quickly, next call embeds', async () => {
  const b = tmp();
  /** @type {string[]} */
  const w = [];
  put(b, 'knowledge/p/a.md', note('Alpha note', 's', 'alpha target'));
  /** @type {((v: number[][]) => void) | undefined} */ let resolveNever;
  const hangingEmbed = () => new Promise(res => { resolveNever = res; });
  const t0 = Date.now();
  const res = await searchFull(b, 'alpha', { embed: hangingEmbed, budgetMs: 50, warn: m => w.push(m) });
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 2000, `budgetMs should abort quickly, took ${elapsed}ms`);
  assert.equal(res.mode, 'fts');
  assert.equal(res.hits[0].path, 'knowledge/p/a.md');
  const e = stub();
  const res2 = await searchFull(b, 'alpha', { embed: e });
  assert.equal(res2.mode, 'hybrid');
  if (resolveNever) resolveNever([]);
  rmSync(b, { recursive: true });
});

test('concurrency: 6 parallel CLI processes (--index and --fts-only) on a fresh 200-note bank: all exit 0, no duplicate rows, integrity ok', async () => {
  const b = tmp();
  for (let i = 0; i < 200; i++) put(b, `knowledge/p/n${i}.md`, note(`Note ${i}`, 's', `keyword term ${i % 10}`));
  const script = new URL('../../bank.mjs', import.meta.url).pathname;
  const env = { ...process.env, MEMORY_BANK: b, OLLAMA_HOST: 'http://127.0.0.1:1' };
  const go = (/** @type {string[]} */ args) => spawnProc('node', [script, 'search', ...args], { env }).done;
  const rs = await Promise.all(['--index', '--fts-only', '--index', '--fts-only', '--index', '--fts-only', '--fts-only'].map(a => go(a === '--index' ? [a] : ['keyword', a])));
  for (const r of rs) assert.equal(r.code, 0, r.err);
  const db = new DatabaseSync(join(b, '.cache', 'bank.db'));
  assert.equal(/** @type {{ n: number }} */ (db.prepare('SELECT count(*) n FROM notes').get()).n, 200);
  assert.equal(/** @type {{ n: number }} */ (db.prepare('SELECT count(*) n FROM (SELECT path FROM notes GROUP BY path HAVING count(*)>1)').get()).n, 0);
  assert.equal(/** @type {{ n: number }} */ (db.prepare('SELECT count(*) n FROM (SELECT path, chunk FROM vecs GROUP BY path, chunk HAVING count(*)>1)').get()).n, 0);
  assert.equal(/** @type {{ n: number }} */ (db.prepare('SELECT count(*) n FROM (SELECT path FROM fts GROUP BY path HAVING count(*)>1)').get()).n, 0);
  assert.equal(/** @type {{ integrity_check: string }} */ (db.prepare('PRAGMA integrity_check').get()).integrity_check, 'ok');
  db.close(); rmSync(b, { recursive: true });
});

test('mid-sync embed failure then retry: stops on error, retried next call', async () => {
  const b = tmp();
  /** @type {string[]} */
  const w = [];
  put(b, 'knowledge/p/a.md', note('A', 's', 'first'));
  put(b, 'knowledge/p/b.md', note('B', 's', 'second'));
  let calls = 0;
  const failingEmbed = async (/** @type {string[]} */ ts) => {
    calls++;
    if (calls === 1) return ts.map(() => [1, 0]);
    throw new Error('mid-sync failure');
  };
  const partial = await searchFull(b, 'first', { embed: failingEmbed, warn: m => w.push(m) });
  assert.ok(w.some(m => /embedding stopped/i.test(m)));
  assert.match(formatPlain(partial).split('\n')[0], /^# mode: hybrid \(partial index: [12] notes not embedded\)$/);
  const e = stub();
  const retried = await searchFull(b, 'first', { embed: e });
  assert.ok(e.n > 0);
  assert.doesNotMatch(formatPlain(retried), /^# mode:/);
  rmSync(b, { recursive: true });
});

test('bank check: symlinked .md pointing outside the bank is not walked (no frontmatter error)', () => {
  const b = tmp(), out = tmp();
  put(out, 'outside.md', 'no frontmatter here\ntoken ghp_' + 'a'.repeat(36) + '\n');
  put(b, 'knowledge/p/ok.md', note('Ok', 's', 'fine'));
  symlinkSync(join(out, 'outside.md'), join(b, 'knowledge/p/link.md'));
  const r = spawnSync('node', [new URL('../../bank.mjs', import.meta.url).pathname, 'check'], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.ok(!/link\.md|secret/.test(r.stdout + r.stderr), r.stdout + r.stderr);
  rmSync(b, { recursive: true }); rmSync(out, { recursive: true });
});

test('knowledgeFiles: alias symlink to a listed note is dropped, outside link excluded, own-root link to unlisted note kept once', async () => {
  const { knowledgeFiles } = await import('./search.mjs');
  const b = tmp(), out = tmp();
  put(b, 'knowledge/p/real.md', note('R', 's', 'x')); put(out, 'o.md', 'x');
  symlinkSync(join(b, 'knowledge/p/real.md'), join(b, 'knowledge/p/alias.md'));
  symlinkSync(join(out, 'o.md'), join(b, 'knowledge/p/out.md'));
  symlinkSync(join(b, 'knowledge/p'), join(b, 'knowledge/loop'), 'dir');
  assert.deepEqual(knowledgeFiles(b), ['p/real.md']);
  assert.deepEqual(knowledgeFiles(join(b, 'nobank')), []);
});

test('per-fact invalid_at strips only the invalidated fact from search while keeping live facts searchable', async () => {
  const b = tmp(), e = stub();
  put(b, 'knowledge/p/subj.md', '---\ncreated: 2026-11-22\nsummary: Subject\n---\n- Live zebra fact (source: src/a.ts)\n- Old giraffe fact (source: src/b.ts; invalid_at: 2026-11-22)\n');
  assert.equal((await search(b, 'zebra', { embed: e, warn: () => {} })).length, 1);
  assert.equal((await search(b, 'giraffe', { mode: 'fts', warn: () => {} })).length, 0);
  rmSync(b, { recursive: true });
});

test('all-invalid fact lines exclude the note from FTS and semantic search, also after transitioning from live', async () => {
  const b = tmp(), e = stub();
  put(b, 'knowledge/p/dead.md', '---\ncreated: 2026-11-22\nsummary: Zebra facts\n---\n## Facts\n- Zebra is striped (source: src/a.ts; invalid_at: 2026-11-22)\n');
  put(b, 'knowledge/p/live.md', '---\ncreated: 2026-11-22\nsummary: Pool limits\n---\n- Pool max connections (source: src/pool.ts)\n');
  assert.equal((await search(b, 'zebra', { embed: e, warn: () => {} })).length, 0);
  assert.equal((await search(b, 'zebra', { mode: 'fts', warn: () => {} })).length, 0);
  assert.equal((await search(b, 'pool', { embed: e, warn: () => {} })).length, 1);
  put(b, 'knowledge/p/live.md', '---\ncreated: 2026-11-22\nsummary: Pool limits\n---\n- Pool max connections (source: src/pool.ts; invalid_at: 2026-11-22)\n');
  assert.equal((await search(b, 'pool', { embed: e, warn: () => {} })).length, 0);
  assert.equal((await search(b, 'pool', { mode: 'fts', warn: () => {} })).length, 0);
  rmSync(b, { recursive: true });
});
