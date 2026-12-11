import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../testkit.mjs';
import { readContextSeries } from './context-series.mjs';

test('readContextSeries keeps every call per CLI and the index of the first call after each compaction', () => {
  const root = tmp();
  const claudeRoot = join(root, 'claude-projects');
  const ocDb = join(root, 'opencode.db');
  const agyDir = join(root, 'agy');

  const projDir = join(claudeRoot, 'proj-a');
  mkdirSync(projDir, { recursive: true });
  /** @param {string} id @param {number} input @param {number} read @param {number} write */
  const call = (id, input, read, write) => JSON.stringify({ type: 'assistant', sessionId: 'cl-1', timestamp: '2026-12-08T10:00:00.000Z', message: { id, usage: { input_tokens: input, output_tokens: 9, cache_read_input_tokens: read, cache_creation_input_tokens: write } } });
  const boundary = JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: 'cl-1', timestamp: '2026-12-08T10:05:00.000Z' });
  writeFileSync(join(projDir, 'cl-1.jsonl'), [
    call('m0', 0, 0, 0),
    call('m1', 10, 80, 10),
    call('m1', 10, 80, 10),
    call('m2', 5, 190, 5),
    boundary,
    call('m3', 20, 0, 30),
    call('m4', 20, 40, 10),
    boundary,
  ].join('\n') + '\n');

  const db = new DatabaseSync(ocDb);
  db.exec('CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, data TEXT)');
  const ins = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('o1', 'ses_oc', 1, 'assistant', 1000, JSON.stringify({ tokens: { input: 100, cache: { read: 0, write: 0 } } }));
  ins.run('o2', 'ses_oc', 2, 'assistant', 2000, JSON.stringify({ tokens: { input: 40, cache: { read: 300, write: 60 } } }));
  ins.run('o3', 'ses_oc', 3, 'compaction', 3000, JSON.stringify({ status: 'completed' }));
  ins.run('o4', 'ses_oc', 4, 'compaction', 3100, JSON.stringify({ status: 'failed' }));
  ins.run('o5', 'ses_oc', 5, 'assistant', 4000, JSON.stringify({ tokens: { input: 50, cache: { read: 0, write: 50 } } }));
  ins.run('o6', 'ses_oc', 6, 'assistant', 5000, JSON.stringify({ tokens: { input: 0, cache: { read: 0, write: 0 } } }));
  db.close();

  const agyLogs = join(agyDir, 'brain', 'agy-1', '.system_generated', 'logs');
  mkdirSync(agyLogs, { recursive: true });
  writeFileSync(join(agyLogs, 'transcript_full.jsonl'), [
    JSON.stringify({ type: 'MODEL_RESPONSE', input_tokens: 1000, cache_read_tokens: 2000 }),
    JSON.stringify({ type: 'USER_INPUT' }),
    JSON.stringify({ type: 'MODEL_RESPONSE', input_tokens: 4000, cache_read_tokens: 56000 }),
  ].join('\n') + '\n');

  assert.deepEqual(readContextSeries({ sessions: ['cl-1', 'ses_oc', 'agy-1', 'gone'], claudeRoot, opencodeDb: ocDb, agyDir }), [
    { session: 'cl-1', cli: 'claude', series: [100, 200, 50, 70], compactions: [2, 4] },
    { session: 'ses_oc', cli: 'opencode', series: [100, 400, 100], compactions: [2] },
    { session: 'agy-1', cli: 'agy', series: [3000, 60000], compactions: [] },
  ]);

  appendFileSync(join(projDir, 'cl-1.jsonl'), [boundary, call('m5', 7, 0, 0)].join('\n') + '\n');
  assert.deepEqual(readContextSeries({ sessions: ['cl-1'], claudeRoot, opencodeDb: ocDb, agyDir }), [
    { session: 'cl-1', cli: 'claude', series: [100, 200, 50, 70, 7], compactions: [2, 4, 4] },
  ], 'a transcript that grew is read on from where it ended');
});
