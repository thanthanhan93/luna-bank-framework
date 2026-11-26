import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../testkit.mjs';
import { sessionUsage } from './agy-usage.mjs';

function stageAgy({ rows, transcripts }) {
  const dir = tmp();
  const brain = join(dir, 'brain');
  mkdirSync(brain, { recursive: true });
  const db = new DatabaseSync(join(dir, 'conversation_summaries.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, agent_name text)');
  const ins = db.prepare('insert into conversation_summaries values (?,?,?,?)');
  for (const r of rows) ins.run(r.id, JSON.stringify(r.uris ?? []), r.parent ?? null, r.agent ?? null);
  db.close();
  for (const [id, lines] of Object.entries(transcripts)) {
    const logDir = join(brain, id, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript_full.jsonl'), lines.map(l => typeof l === 'string' ? l : JSON.stringify(l)).join('\n') + '\n');
  }
  return dir;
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
  assert.deepEqual(p1, {
    session: 'p1',
    parent: null,
    directory: projDir,
    agent: 'planner',
    model: 'gemini-4-neon-high',
    tokens: { in: 180, out: 37, cacheRead: 120, cacheWrite: 0 },
    lastMs: Date.parse('2026-11-10T10:03:00Z'),
  });

  const c1 = got.find(r => r.session === 'c1');
  assert.deepEqual(c1, {
    session: 'c1',
    parent: 'p1',
    directory: projDir,
    agent: null,
    model: 'gemini-3.8-flash-medium',
    tokens: { in: 10, out: 3, cacheRead: 5, cacheWrite: 0 },
    lastMs: Date.parse('2026-11-10T10:05:00Z'),
  });

  const t1 = got.find(r => r.session === 't1');
  assert.equal(t1.directory, tmpDir);
  assert.equal(t1.parent, null);
  assert.equal(t1.agent, 'runner');
});

test('agy-usage: BANK_AGY_DIR overrides default dir', async () => {
  const dir = stageAgy({
    rows: [{ id: 'env1', uris: [pathToFileURL('/Users/example/envproj').href], parent: null, agent: null }],
    transcripts: { env1: [step('2026-11-10T10:00:00Z', { model: 'gemini-4-neon-high', input_tokens: 1, cache_read_tokens: 0, output_tokens: 2 })] },
  });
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
