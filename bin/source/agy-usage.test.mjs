import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../testkit.mjs';
import { lastStepContext, sessionUsage, stepContextSeries } from './agy-usage.mjs';

function stageAgy({ rows, transcripts, keepOpen = false }) {
  const dir = tmp();
  const brain = join(dir, 'brain');
  mkdirSync(brain, { recursive: true });
  const db = new DatabaseSync(join(dir, 'conversation_summaries.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, agent_name text)');
  const ins = db.prepare('insert into conversation_summaries values (?,?,?,?)');
  for (const r of rows) ins.run(r.id, JSON.stringify(r.uris ?? []), r.parent ?? null, r.agent ?? null);
  if (!keepOpen) db.close();
  for (const [id, lines] of Object.entries(transcripts)) {
    const logDir = join(brain, id, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript_full.jsonl'), lines.map(l => typeof l === 'string' ? l : JSON.stringify(l)).join('\n') + '\n');
  }
  return keepOpen ? { dir, db } : dir;
}

const step = (ts, extra = {}) => ({ type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: ts, ...extra });

test('agy-usage: missing dir or db returns null', async () => {
  assert.equal(await sessionUsage(join(tmp(), 'missing')), null);
  const emptyDir = tmp();
  assert.equal(await sessionUsage(emptyDir), null);
});

test('agy-usage: reads parent+child, skips unmapped brain dir, keeps tmp dir for caller filter, picks top model and lastMs', async () => {
  const projDir = '/Users/example/proj';
  const tmpDir = '/tmp/scratch-proj';
  const dir = stageAgy({
    rows: [
      { id: 'p1', uris: [pathToFileURL(projDir).href], parent: null, agent: 'planner' },
      { id: 'c1', uris: [pathToFileURL(projDir).href], parent: 'p1', agent: null },
      { id: 't1', uris: [pathToFileURL(tmpDir).href], parent: '', agent: 'runner' },
    ],
    transcripts: {
      p1: [
        step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 100, cache_read_tokens: 80, output_tokens: 20 }),
        step('2026-11-10T10:01:00Z', { model: 'gemini-4-hydrogen-high', input_tokens: 50, cache_read_tokens: 40, output_tokens: 10 }),
        step('2026-11-10T10:02:00Z', { model: 'gemini-4-neon-high', input_tokens: 25, cache_read_tokens: 0, output_tokens: 5 }),
        { type: 'CHECKPOINT', source: 'SYSTEM', created_at: '2026-11-10T10:03:00Z', input_tokens: 5, cache_read_tokens: 0, output_tokens: 2 },
      ],
      c1: [
        step('2026-11-10T10:05:00Z', { model: 'gemini-3.8-flash-medium', input_tokens: 10, cache_read_tokens: 5, output_tokens: 3 }),
      ],
      t1: [
        step('2026-11-10T11:00:00Z', { model: 'gemini-4-hydrogen-medium', input_tokens: 20, cache_read_tokens: 10, output_tokens: 4 }),
      ],
      unmapped: [
        step('2026-11-10T12:00:00Z', { model: 'gemini-4-hydrogen-high', input_tokens: 99, cache_read_tokens: 0, output_tokens: 9 }),
      ],
    },
  });

  const got = (await sessionUsage(dir)).sort((a, b) => a.session.localeCompare(b.session));
  assert.deepEqual(got.map(r => r.session), ['c1', 'p1', 't1']);

  const p1 = got.find(r => r.session === 'p1');
  assert.equal(p1.session, 'p1');
  assert.equal(p1.parent, null);
  assert.equal(p1.directory, projDir);
  assert.equal(p1.agent, 'planner');
  assert.equal(p1.model, 'gemini-4-neon-high');
  assert.equal(p1.costEstimated, true);
  assert.ok(Math.abs(p1.cost - 0.00096) < 1e-12, `p1 cost ${p1.cost}`);
  assert.deepEqual(p1.tokens, { in: 180, out: 37, cacheRead: 120, cacheWrite: 0 });
  assert.equal(p1.lastMs, Date.parse('2026-11-10T10:03:00Z'));

  const c1 = got.find(r => r.session === 'c1');
  assert.equal(c1.session, 'c1');
  assert.equal(c1.parent, 'p1');
  assert.equal(c1.directory, projDir);
  assert.equal(c1.agent, null);
  assert.equal(c1.model, 'gemini-3.8-flash-medium');
  assert.equal(c1.costEstimated, true);
  assert.ok(Math.abs(c1.cost - 0.000019125) < 1e-12, `c1 cost ${c1.cost}`);
  assert.deepEqual(c1.tokens, { in: 10, out: 3, cacheRead: 5, cacheWrite: 0 });
  assert.equal(c1.lastMs, Date.parse('2026-11-10T10:05:00Z'));

  const t1 = got.find(r => r.session === 't1');
  assert.equal(t1.directory, tmpDir);
  assert.equal(t1.parent, null);
  assert.equal(t1.agent, 'runner');
});

test('agy-usage: BANK_AGY_DIR overrides default dir', async () => {
  const dir = /** @type {string} */ (stageAgy({
    rows: [{ id: 'env1', uris: [pathToFileURL('/Users/example/envproj').href], parent: null, agent: null }],
    transcripts: { env1: [step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 1, cache_read_tokens: 0, output_tokens: 2 })] },
  }));
  const prev = process.env.BANK_AGY_DIR;
  process.env.BANK_AGY_DIR = dir;
  try {
    const got = await sessionUsage();
    assert.equal(got.length, 1);
    assert.equal(got[0].session, 'env1');
  } finally {
    if (prev === undefined) delete process.env.BANK_AGY_DIR;
    else process.env.BANK_AGY_DIR = prev;
  }
});

test('agy-usage: unknown model on token step gives cost null, bare gemini-3.8-flash matches', async () => {
  const dir = stageAgy({
    rows: [
      { id: 'u1', uris: [pathToFileURL('/Users/example/p').href] },
      { id: 'f1', uris: [pathToFileURL('/Users/example/p').href] },
    ],
    transcripts: {
      u1: [step('2026-11-10T10:00:00Z', { model: 'mystery-model-9', input_tokens: 100, cache_read_tokens: 0, output_tokens: 10 })],
      f1: [step('2026-11-10T10:00:00Z', { model: 'gemini-3.8-flash', input_tokens: 1000, cache_read_tokens: 0, output_tokens: 0 })],
    },
  });
  const got = await sessionUsage(dir);
  const u1 = got.find(r => r.session === 'u1');
  const f1 = got.find(r => r.session === 'f1');
  assert.equal(u1.cost, null);
  assert.equal(u1.costEstimated, true);
  assert.ok(Math.abs(f1.cost - 0.00075) < 1e-12, `f1 cost ${f1.cost}`);
  assert.equal(f1.costEstimated, true);
});

test('agy-usage: reads uncheckpointed WAL rows while writer db stays open', async () => {
  const { dir, db } = /** @type {{ dir: string, db: DatabaseSync }} */ (stageAgy({
    rows: [{ id: 'wal1', uris: [pathToFileURL('/Users/example/wal').href], agent: 'planner' }],
    transcripts: {
      wal1: [step('2026-11-10T10:00:00Z', { model: 'gemini-4-hydrogen-high', input_tokens: 1000, cache_read_tokens: 0, output_tokens: 0 })],
    },
    keepOpen: true,
  }));
  try {
    const got = await sessionUsage(dir);
    assert.equal(got.length, 1);
    assert.equal(got[0].session, 'wal1');
    assert.ok(Math.abs(got[0].cost - 0.0015) < 1e-12);
  } finally {
    db.close();
  }
});

test('agy-usage: a second call over an unchanged transcript serves the cached parse; a new mtime re-parses', async () => {
  const dir = /** @type {string} */ (stageAgy({
    rows: [{ id: 'm1', uris: [pathToFileURL('/Users/example/memo').href] }],
    transcripts: { m1: [step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 111, cache_read_tokens: 0, output_tokens: 1 })] },
  }));
  const file = join(dir, 'brain', 'm1', '.system_generated', 'logs', 'transcript_full.jsonl');
  const mtime = new Date(Date.parse('2026-11-10T10:00:00Z'));
  utimesSync(file, mtime, mtime);
  const first = await sessionUsage(dir);
  assert.equal(first[0].tokens.in, 111);

  const { size } = statSync(file);
  const swapped = JSON.stringify(step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 999, cache_read_tokens: 0, output_tokens: 1 })) + '\n';
  assert.equal(Buffer.byteLength(swapped), size);
  writeFileSync(file, swapped);
  utimesSync(file, mtime, mtime);
  assert.deepEqual(await sessionUsage(dir), first);

  const later = new Date(mtime.getTime() + 5000);
  utimesSync(file, later, later);
  const third = await sessionUsage(dir);
  assert.equal(third[0].tokens.in, 999);
});

test('agy-usage: a price table change changes cost without a transcript change', async () => {
  const dir = /** @type {string} */ (stageAgy({
    rows: [{ id: 'pr1', uris: [pathToFileURL('/Users/example/price').href] }],
    transcripts: { pr1: [step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 1000000, cache_read_tokens: 0, output_tokens: 0 })] },
  }));
  const prev = process.env.BANK_AUDIT_AGY_PRICE_TABLE;
  try {
    process.env.BANK_AUDIT_AGY_PRICE_TABLE = JSON.stringify([{ pattern: 'gemini-4-*', input: 2, output: 10, cached: 0.1 }]);
    assert.equal((await sessionUsage(dir))[0].cost, 2);
    process.env.BANK_AUDIT_AGY_PRICE_TABLE = JSON.stringify([{ pattern: 'gemini-4-*', input: 3, output: 10, cached: 0.1 }]);
    assert.equal((await sessionUsage(dir))[0].cost, 3);
  } finally {
    if (prev === undefined) delete process.env.BANK_AUDIT_AGY_PRICE_TABLE;
    else process.env.BANK_AUDIT_AGY_PRICE_TABLE = prev;
  }
});

test('agy-usage: sinceMs drops earlier steps from tokens and cost and returns firstMs and hourly buckets', async () => {
  const dir = stageAgy({
    rows: [{ id: 's1' }],
    transcripts: {
      s1: [
        step('2026-11-09T09:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 1000, cache_read_tokens: 0, output_tokens: 100 }),
        step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 100, cache_read_tokens: 80, output_tokens: 20 }),
        step('2026-11-10T10:30:00Z', { model: 'gemini-4-neon-high', input_tokens: 50, cache_read_tokens: 0, output_tokens: 10 }),
        step('2026-11-10T12:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 25, cache_read_tokens: 0, output_tokens: 5 }),
      ],
    },
  });
  const since = Date.parse('2026-11-10T00:00:00Z');
  const [all] = await sessionUsage(dir);
  const [win] = await sessionUsage(dir, since);
  assert.deepEqual(all.tokens, { in: 1175, out: 135, cacheRead: 80, cacheWrite: 0 });
  assert.deepEqual(win.tokens, { in: 175, out: 35, cacheRead: 80, cacheWrite: 0 });
  assert.ok(win.cost < all.cost);
  assert.equal(win.firstMs, Date.parse('2026-11-10T10:00:00Z'));
  assert.equal(win.lastMs, Date.parse('2026-11-10T12:00:00Z'));
  assert.ok(win.firstMs < win.lastMs);
  assert.equal(win.buckets.length, 2);
  assert.deepEqual(win.buckets.map(b => b[2]), [100 + 80 + 20 + 50 + 10, 30]);
  assert.ok(Math.abs(win.buckets.reduce((a, b) => a + b[1], 0) - win.cost) < 1e-12);
});

test('agy-usage: lastStepContext rereads a transcript only after it changes', () => {
  const dir = /** @type {string} */ (stageAgy({ rows: [{ id: 'ls1' }], transcripts: { ls1: [step('2026-11-10T10:00:00Z', { input_tokens: 100, cache_read_tokens: 50 })] } }));
  const file = join(dir, 'brain', 'ls1', '.system_generated', 'logs', 'transcript_full.jsonl');
  const stamp = new Date('2026-11-10T10:00:00Z');
  utimesSync(file, stamp, stamp);
  assert.equal(lastStepContext(['ls1'], dir).get('ls1'), 150);

  writeFileSync(file, JSON.stringify(step('2026-11-10T10:00:00Z', { input_tokens: 900, cache_read_tokens: 50 })) + '\n');
  utimesSync(file, stamp, stamp);
  assert.equal(lastStepContext(['ls1'], dir).get('ls1'), 150, 'same size and mtime is served from the cache');

  appendFileSync(file, JSON.stringify(step('2026-11-10T10:01:00Z', { input_tokens: 7, cache_read_tokens: 3 })) + '\n');
  assert.equal(lastStepContext(['ls1'], dir).get('ls1'), 10);
});

test('agy-usage: stepContextSeries lists the context of every step with tokens, in order', () => {
  const dir = /** @type {string} */ (stageAgy({ rows: [{ id: 'sc1' }], transcripts: { sc1: [
    step('2026-11-10T10:00:00Z', { input_tokens: 100, cache_read_tokens: 50 }),
    step('2026-11-10T10:01:00Z', { input_tokens: 0, cache_read_tokens: 0, output_tokens: 5 }),
    step('2026-11-10T10:02:00Z', { input_tokens: 20, cache_read_tokens: 400 }),
  ] } }));
  assert.deepEqual(stepContextSeries(['sc1', 'missing', '../bad'], dir), new Map([['sc1', [150, 420]]]));
  assert.equal(lastStepContext(['sc1'], dir).get('sc1'), 420);
});

test('agy-usage: sessionUsage rereads the summaries database after it changes', async () => {
  const { dir, db } = /** @type {{ dir: string, db: DatabaseSync }} */ (stageAgy({ rows: [{ id: 's1', uris: ['/w/one'] }], transcripts: { s1: [step('2026-11-10T10:00:00Z', { input_tokens: 1, output_tokens: 1 })], s2: [step('2026-11-10T10:00:00Z', { input_tokens: 1, output_tokens: 1 })] }, keepOpen: true }));
  assert.deepEqual((await sessionUsage(dir, 0)).map(r => r.session), ['s1']);
  assert.deepEqual((await sessionUsage(dir, 0)).map(r => r.session), ['s1']);
  db.prepare('insert into conversation_summaries values (?,?,?,?)').run('s2', '[]', null, null);
  db.close();
  assert.deepEqual((await sessionUsage(dir, 0)).map(r => r.session).sort(), ['s1', 's2']);
});

test('agy-usage: default price table equals ~/.9router/model-catalog.json prices google:<model> (input, output, cached USD per 1M) for every gemini model', async () => {
  const { readFileSync } = await import('node:fs');
  const { matchesGlob } = await import('node:path');
  const cfgFile = new URL('../../config/defaults.json', import.meta.url);
  const table = JSON.parse(JSON.parse(readFileSync(cfgFile, 'utf8')).audit.agy_price_table.default);
  const catalog = {
    'gemini-4-hydrogen': [1.5, 7.5, 0.075],
    'gemini-4-neon': [3, 15, 0.15],
    'gemini-4-carbon': [4, 20, 0.2],
    'gemini-4-argon': [4, 20, 0.2],
    'gemini-3.8-flash': [0.75, 3.75, 0.075],
  };
  assert.equal(table.length, Object.keys(catalog).length);
  for (const [model, [input, output, cached]] of Object.entries(catalog)) {
    for (const name of [model, `${model}-low`, `${model}-high`]) {
      const entry = table.find(e => matchesGlob(name, e.pattern));
      assert.deepEqual(entry && [entry.input, entry.output, entry.cached], [input, output, cached], name);
    }
  }
  assert.equal(table.find(e => matchesGlob('gemini-4-unlisted-high', e.pattern)), undefined);
});
