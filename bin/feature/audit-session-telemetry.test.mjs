import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../testkit.mjs';
import { scanTelemetry } from './audit-session-telemetry.mjs';
import sessionIdleCollector from './audit/collect/session-idle.mjs';
import compactionsCollector from './audit/collect/compactions.mjs';
import hookLatencyCollector from './audit/collect/hook-latency.mjs';

const NOW = Date.parse('2026-12-07T12:00:00.000Z');

/** @param {string} root @param {string} projDir @param {string} sid @param {Array<Record<string, unknown>>} lines */
function writeClaudeTranscript(root, projDir, sid, lines) {
  const dir = join(root, 'proj');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${sid}.jsonl`);
  writeFileSync(file, lines.map(l => JSON.stringify({ cwd: projDir, sessionId: sid, ...l })).join('\n') + '\n');
  return file;
}

test('scanTelemetry extracts session-idle, compactions, hook-latency for ended weeks and skips current week', () => {
  const root = tmp();
  const bank = tmp();
  const projDir = join(tmp(), 'repo');
  const ocDb = join(tmp(), 'opencode.db');

  writeClaudeTranscript(root, projDir, 'sid-ended', [
    { type: 'attachment', timestamp: '2026-12-03T10:00:00.000Z', attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: 'node bin/bank.mjs context protocol', durationMs: 1200 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:01.000Z', attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: '/bin/sh ~/.orca/agent-hooks/claude-hook.sh', durationMs: 50 } },
    { type: 'assistant', timestamp: '2026-12-03T10:00:05.000Z', message: { id: 'm1', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 2000 } } },
    { type: 'assistant', timestamp: '2026-12-03T10:01:05.000Z', message: { id: 'm2', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2100, cache_creation_input_tokens: 500 } } },
    { type: 'assistant', timestamp: '2026-12-03T10:11:05.000Z', message: { id: 'm3', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 25000 } } },
    { type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-03T10:12:00.000Z', compactMetadata: { trigger: 'manual', preTokens: 180000, postTokens: 25000 } },
  ]);

  writeClaudeTranscript(root, projDir, 'sid-current', [
    { type: 'assistant', timestamp: '2026-12-07T10:00:00.000Z', message: { id: 'mc1', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000 } } },
  ]);

  const db = new DatabaseSync(ocDb);
  db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, time_updated INTEGER); CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT); CREATE TABLE part (id TEXT PRIMARY KEY, session_id TEXT, data TEXT);');
  db.prepare('INSERT INTO session VALUES (?, ?, ?, ?)').run('oc-1', null, projDir, Date.parse('2026-12-03T11:00:00.000Z'));
  db.prepare('INSERT INTO message VALUES (?, ?, ?)').run('msg-1', 'oc-1', JSON.stringify({ agent: 'lead', mode: 'compaction' }));
  db.close();

  const res = scanTelemetry({ bank, now: NOW, root, opencodeDb: ocDb });

  assert.equal(res.idleRows.length, 1);
  assert.equal(res.idleRows[0].week, '2026-W49');
  assert.equal(res.idleRows[0].turns, 3);
  assert.equal(res.idleRows[0].idleGaps, 1);
  assert.equal(res.idleRows[0].idleMs, 10 * 60_000);
  assert.equal(res.idleRows[0].rewriteTokens, 25000);
  assert.equal(res.idleRows[0].totalCacheWrite, 27500);

  assert.equal(res.compactionRows.length, 2);
  const claudeComp = res.compactionRows.find(r => r.platform === 'claude-code');
  const ocComp = res.compactionRows.find(r => r.platform === 'opencode');
  assert.ok(claudeComp);
  assert.ok(ocComp);
  assert.equal(claudeComp.count, 1);
  assert.equal(ocComp.count, 1);
  assert.equal(ocComp.agent, 'lead');

  assert.equal(res.hookRows.length, 1);
  assert.equal(res.hookRows[0].hookEvent, 'SessionStart');
  assert.deepEqual(res.hookRows[0].durations, [1200]);

  assert.equal(sessionIdleCollector.kind, 'session-idle');
  assert.equal(compactionsCollector.kind, 'compactions');
  assert.equal(hookLatencyCollector.kind, 'hook-latency');
});
