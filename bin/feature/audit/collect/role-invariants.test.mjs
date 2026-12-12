import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../../testkit.mjs';
import { writeDispatcherRegistration, writeRoleEntry, writeSessionHandle } from '../../../entity/role-map.mjs';
import { HISTORY_REL, appendRows, migrateRoleInvariantKeys, readHistory } from '../../../entity/audit-history.mjs';
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import roleInvariantsMeasure from '../measure/role-invariants.mjs';
import { runMeasure } from '../measure-run.mjs';
import collector from './role-invariants.mjs';

/** @param {string} agyRoot @param {Array<{ id: string, parent?: string, title?: string, agentName?: string }>} rows */
function makeAgyDb(agyRoot, rows) {
  mkdirSync(join(agyRoot, 'brain'), { recursive: true });
  const db = new DatabaseSync(join(agyRoot, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, workspace_uris TEXT, parent_conversation_id TEXT, title TEXT, agent_name TEXT)');
  const ins = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)');
  for (const r of rows) ins.run(r.id, JSON.stringify(['file:///w']), r.parent ?? '', r.title ?? '', r.agentName ?? '');
  db.close();
}

test('role-invariants collector walks mapped transcripts, normalizes, runs role checks, skips the open week, and skips history duplicates', () => {
  const root = tmp('collect-role-inv-');
  const bank = join(root, 'bank');
  const claudeRoot = join(root, 'claude-projects');
  const opencodeDb = join(root, 'absent-opencode.db');
  const agyRoot = join(root, 'agy');
  mkdirSync(join(bank, '.cache'), { recursive: true });

  const claudeSid = '11111111-1111-4111-8111-111111111111';
  const claudePath = join(claudeRoot, '-w-proj', `${claudeSid}.jsonl`);
  mkdirSync(join(claudeRoot, '-w-proj'), { recursive: true });
  writeFileSync(claudePath, [
    JSON.stringify({
      type: 'user',
      sessionId: claudeSid,
      cwd: '/w/proj',
      timestamp: '2026-11-26T10:00:00.000Z',
      message: { role: 'user', content: 'implement task' },
    }),
    JSON.stringify({
      type: 'assistant',
      sessionId: claudeSid,
      timestamp: '2026-11-26T10:05:00.000Z',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'tu_edit', name: 'Edit', input: { file_path: '/w/proj/bin/app.mjs' } }],
      },
    }),
    JSON.stringify({
      type: 'user',
      sessionId: claudeSid,
      timestamp: '2026-11-26T10:05:05.000Z',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu_edit', content: 'ok' }],
      },
    }),
  ].join('\n') + '\n');

  const agySid = '22222222-2222-4222-8222-222222222222';
  const agyPath = join(agyRoot, 'brain', agySid, '.system_generated', 'logs', 'transcript_full.jsonl');
  mkdirSync(join(agyRoot, 'brain', agySid, '.system_generated', 'logs'), { recursive: true });
  writeFileSync(agyPath, `${JSON.stringify({ type: 'USER_INPUT', timestamp: '2026-11-19T12:00:00.000Z', content: 'brainstorm feature' })}\n`);
  const agyTime = new Date('2026-11-19T12:00:00.000Z');
  utimesSync(agyPath, agyTime, agyTime);
  makeAgyDb(agyRoot, [
    { id: agySid, title: 'Brainstormer: demo', agentName: 'brainstormer' },
  ]);

  writeFileSync(join(bank, '.cache', 'role-map-worker-sessions'), [
    `${claudeSid}\tlead`,
    '55555555-5555-4555-8555-555555555555\tlead',
  ].join('\n') + '\n');

  const openWeekRows = collector.collect({
    bank,
    now: Date.parse('2026-11-26T12:00:00.000Z'),
    claudeRoot,
    opencodeDb,
    agyRoot,
  });
  assert.deepEqual(openWeekRows, [
    { kind: 'role-invariants', week: '2026-W47', role: 'brainstormer', cli: 'agy', session: agySid, checked: true },
  ]);

  const rows = collector.collect({
    bank,
    now: Date.parse('2026-12-03T12:00:00.000Z'),
    claudeRoot,
    opencodeDb,
    agyRoot,
  });

  assert.deepEqual(rows, [
    { kind: 'role-invariants', week: '2026-W47', role: 'brainstormer', cli: 'agy', session: agySid, checked: true },
    { kind: 'role-invariants', week: '2026-W48', role: 'lead', cli: 'claude', session: claudeSid, checked: true },
    { kind: 'role-invariants', week: '2026-W48', role: 'lead', cli: 'claude', session: claudeSid, invariant: 'L1', evidence: 0 },
  ]);
  assert.equal(KIND_TABLE['role-invariants'].key(rows[0]), `2026-W47|brainstormer|agy|${agySid}|checked`);
  assert.equal(KIND_TABLE['role-invariants'].key(rows[2]), `2026-W48|lead|claude|${claudeSid}|L1|0`);

  const rerun = collector.collect({
    bank,
    now: Date.parse('2026-12-03T12:00:00.000Z'),
    history: rows,
    claudeRoot,
    opencodeDb,
    agyRoot,
  });
  assert.deepEqual(rerun, []);

  const legacyRows = rows.map(r => ({
    v: 1,
    ...r,
    key: r.invariant ? `${r.role}|${r.cli}|${r.session}|${r.invariant}|${r.evidence ?? 0}` : `${r.role}|${r.cli}|${r.session}|checked`,
    at: '2026-11-26T12:00:00.000Z',
  }));
  mkdirSync(join(bank, 'audit'), { recursive: true });
  writeFileSync(join(bank, HISTORY_REL), legacyRows.map(r => JSON.stringify(r)).join('\n') + '\n');
  assert.equal(migrateRoleInvariantKeys(bank), 3);
  const migratedHistory = readHistory(bank);
  const afterMigration = collector.collect({
    bank,
    now: Date.parse('2026-12-03T12:00:00.000Z'),
    history: migratedHistory,
    claudeRoot,
    opencodeDb,
    agyRoot,
  });
  assert.deepEqual(afterMigration, []);
  assert.deepEqual(appendRows(bank, afterMigration, new Date('2026-12-03T12:00:00.000Z')), []);
  const measured = runMeasure(/** @type {Parameters<typeof runMeasure>[0]} */ (/** @type {unknown} */ (roleInvariantsMeasure)), { 'role-invariants': readHistory(bank) }, { now: Date.parse('2026-12-03T12:00:00.000Z') });
  const l1 = measured.find(m => m.id === 'role-invariants.lead.L1');
  assert.equal(l1?.value, 1);
});

test('role-invariants collector runs dispatcher and brainstormer checks with bank context', () => {
  const root = tmp('collect-role-inv-disp-');
  const bank = join(root, 'bank');
  mkdirSync(join(bank, '.cache'), { recursive: true });
  writeDispatcherRegistration('demo', { address: 'term_expected', sessionId: 'ses_disp_1', bank });
  writeRoleEntry('term_brain_1', 'brainstormer', { bank });
  writeSessionHandle('ses_brain_1', 'term_brain_1', { bank });

  const sessions = [
    { role: 'dispatcher', cli: 'opencode', sessionId: 'ses_disp_1', transcriptPath: '/tmp/oc.db', source: 'role-map' },
    { role: 'brainstormer', cli: 'opencode', sessionId: 'ses_brain_1', transcriptPath: '/tmp/oc.db', source: 'session-handles' },
  ];
  const normalized = new Map([
    ['ses_disp_1', {
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: 'ses_disp_1',
      transcriptPath: '/tmp/oc.db',
      ownerTurns: [{ text: 'go', at: '2026-11-25T09:00:00.000Z' }],
      toolCalls: [{
        name: 'Bash',
        at: '2026-11-25T09:01:00.000Z',
        exit: 0,
        afterTurn: 1,
        args: {
          command: 'gh pr merge 10',
          segments: [{ argv: ['gh', 'pr', 'merge', '10'], heredoc: null, op: '' }],
        },
      }],
    }],
    ['ses_brain_1', {
      cli: 'opencode',
      role: 'brainstormer',
      sessionId: 'ses_brain_1',
      transcriptPath: '/tmp/oc.db',
      ownerTurns: [],
      toolCalls: [{
        name: 'Bash',
        at: '2026-11-25T10:00:00.000Z',
        exit: 0,
        afterTurn: 0,
        args: {
          command: 'orca orchestration send --to term_wrong --type handoff --body hi',
          segments: [{ argv: ['orca', 'orchestration', 'send', '--to', 'term_wrong', '--type', 'handoff', '--body', 'hi'], heredoc: null, op: '' }],
        },
      }],
    }],
  ]);

  const rows = collector.collect({
    bank,
    now: Date.parse('2026-12-03T12:00:00.000Z'),
    mapSessions: () => sessions,
    normalize: entry => normalized.get(entry.sessionId) ?? null,
  });

  assert.deepEqual(rows, [
    { kind: 'role-invariants', week: '2026-W48', role: 'dispatcher', cli: 'opencode', session: 'ses_disp_1', checked: true },
    { kind: 'role-invariants', week: '2026-W48', role: 'dispatcher', cli: 'opencode', session: 'ses_disp_1', invariant: 'D11', evidence: 0 },
    { kind: 'role-invariants', week: '2026-W48', role: 'brainstormer', cli: 'opencode', session: 'ses_brain_1', checked: true },
    { kind: 'role-invariants', week: '2026-W48', role: 'brainstormer', cli: 'opencode', session: 'ses_brain_1', invariant: 'B2', evidence: 0 },
    { kind: 'role-invariants', week: '2026-W48', role: 'brainstormer', cli: 'opencode', session: 'ses_brain_1', invariant: 'B3', evidence: 0 },
  ]);
});
