import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../testkit.mjs';
import { readLiveContextFill } from './live-context-fill.mjs';

test('readLiveContextFill reads last-call context tokens and compactions across claude, opencode, and agy, skipping unreadable sessions', () => {
  const root = tmp();
  const claudeRoot = join(root, 'claude-projects');
  const ocDb = join(root, 'opencode.db');
  const agyDir = join(root, 'agy');

  const projDir = join(claudeRoot, 'proj-a');
  mkdirSync(projDir, { recursive: true });
  writeFileSync(join(projDir, 'claude-sid-1.jsonl'), [
    JSON.stringify({ type: 'assistant', sessionId: 'claude-sid-1', timestamp: '2026-12-08T10:00:00.000Z', message: { id: 'm1', usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 500, cache_creation_input_tokens: 1000 } } }),
    JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: 'claude-sid-1', timestamp: '2026-12-08T10:05:00.000Z' }),
    JSON.stringify({ type: 'assistant', sessionId: 'claude-sid-1', timestamp: '2026-12-08T10:10:00.000Z', message: { id: 'm2', usage: { input_tokens: 2000, output_tokens: 50, cache_read_input_tokens: 130000, cache_creation_input_tokens: 10000 } } }),
  ].join('\n') + '\n');
  writeFileSync(join(projDir, 'claude-empty.jsonl'), JSON.stringify({ type: 'user', sessionId: 'claude-empty', timestamp: '2026-12-08T10:00:00.000Z' }) + '\n');

  const db = new DatabaseSync(ocDb);
  db.exec('CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, agent TEXT, time_created INTEGER, time_updated INTEGER); CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);');
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?)').run('ses_oc1', null, '/repo', 'implementer', 1000, 3000);
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m1', 'ses_oc1', 'assistant', 1, 1500, JSON.stringify({ tokens: { input: 500, cache: { read: 1000, write: 200 } } }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m2', 'ses_oc1', 'compaction', 2, 2000, JSON.stringify({ status: 'completed' }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m3', 'ses_oc1', 'compaction', 3, 2100, JSON.stringify({ status: 'failed' }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m4', 'ses_oc1', 'assistant', 4, 2500, JSON.stringify({ tokens: { input: 3000, cache: { read: 80000, write: 5000 } } }));
  db.close();

  const agyLogs = join(agyDir, 'brain', 'agy-conv-1', '.system_generated', 'logs');
  mkdirSync(agyLogs, { recursive: true });
  writeFileSync(join(agyLogs, 'transcript_full.jsonl'), [
    JSON.stringify({ type: 'MODEL_RESPONSE', input_tokens: 1000, output_tokens: 100, cache_read_tokens: 2000 }),
    JSON.stringify({ type: 'MODEL_RESPONSE', input_tokens: 4000, output_tokens: 200, cache_read_tokens: 56000 }),
  ].join('\n') + '\n');

  const rows = readLiveContextFill({
    sessions: ['claude-sid-1', 'claude-empty', 'ses_oc1', 'agy-conv-1', 'unknown-sid'],
    claudeRoot,
    opencodeDb: ocDb,
    agyDir,
  });

  assert.deepEqual(rows, [
    { session: 'claude-sid-1', cli: 'claude', tokens: 142000, compactions: 1 },
    { session: 'ses_oc1', cli: 'opencode', tokens: 88000, compactions: 1 },
    { session: 'agy-conv-1', cli: 'agy', tokens: 60000, compactions: 0 },
  ]);
});

test('readLiveContextFill recounts a claude session\'s compactions when its transcript grows', () => {
  const root = tmp();
  const claudeRoot = join(root, 'claude-projects');
  const projDir = join(claudeRoot, 'proj-c');
  mkdirSync(projDir, { recursive: true });
  const file = join(projDir, 'compact-sid.jsonl');
  const usage = JSON.stringify({ type: 'assistant', sessionId: 'compact-sid', timestamp: '2026-12-08T10:00:00.000Z', message: { id: 'm1', usage: { input_tokens: 10, cache_read_input_tokens: 90 } } });
  const boundary = JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: 'compact-sid', timestamp: '2026-12-08T10:05:00.000Z' });
  const read = () => readLiveContextFill({ sessions: ['compact-sid'], claudeRoot, opencodeDb: join(root, 'none.db'), agyDir: join(root, 'none') })[0];

  writeFileSync(file, `${usage}\n${boundary}\n`);
  assert.equal(read().compactions, 1);
  appendFileSync(file, `${boundary}\n${boundary}\n`);
  assert.equal(read().compactions, 3);
  assert.equal(read().tokens, 100);
});

test('readLiveContextFill reports the last call and the compaction count of a multi-call session', () => {
  const root = tmp();
  const claudeRoot = join(root, 'claude-projects');
  const projDir = join(claudeRoot, 'proj-d');
  mkdirSync(projDir, { recursive: true });
  /** @param {string} id @param {number} input */
  const call = (id, input) => JSON.stringify({ type: 'assistant', message: { id, usage: { input_tokens: input } } });
  const boundary = JSON.stringify({ type: 'system', subtype: 'compact_boundary' });
  writeFileSync(join(projDir, 'multi.jsonl'), [call('a', 100), boundary, call('b', 40), boundary, call('c', 60)].join('\n') + '\n');
  assert.deepEqual(readLiveContextFill({ sessions: ['multi'], claudeRoot, opencodeDb: join(root, 'none.db'), agyDir: join(root, 'none') }), [
    { session: 'multi', cli: 'claude', tokens: 60, compactions: 2 },
  ]);
});
