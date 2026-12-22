import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../testkit.mjs';
import { writeRoleEntry, writeSessionHandle } from '../../entity/role-map.mjs';
import { mapRoleSessions } from './role-sessions.mjs';

/** @param {string} dbPath @param {Array<{ id: string, parentId?: string | null, dir?: string, title?: string }>} rows */
function makeOpencodeDb(dbPath, rows) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session_v2 (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL DEFAULT 'p',
      parent_id TEXT,
      slug TEXT NOT NULL DEFAULT 's',
      directory TEXT NOT NULL DEFAULT '/w',
      title TEXT,
      version TEXT NOT NULL DEFAULT '2',
      time_created INTEGER NOT NULL DEFAULT 1,
      time_updated INTEGER NOT NULL DEFAULT 1
    );
  `);
  const ins = db.prepare('INSERT INTO session_v2 (id, parent_id, directory, title, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?)');
  for (const r of rows) ins.run(r.id, r.parentId ?? null, r.dir ?? '/w', r.title ?? '', 1000, 2000);
  db.close();
}

/** @param {string} agyRoot @param {Array<{ id: string, parent?: string, title?: string, agentName?: string }>} rows */
function makeAgyDb(agyRoot, rows) {
  mkdirSync(join(agyRoot, 'brain'), { recursive: true });
  const db = new DatabaseSync(join(agyRoot, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, workspace_uris TEXT, parent_conversation_id TEXT, title TEXT, agent_name TEXT)');
  const ins = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)');
  for (const r of rows) ins.run(r.id, JSON.stringify(['file:///w']), r.parent ?? '', r.title ?? '', r.agentName ?? '');
  db.close();
}

test('mapRoleSessions maps claude, opencode, agy, dispatcher, tab-title, excludes workers, and keeps unmapped as null', () => {
  const root = tmp('role-sessions-');
  const bank = join(root, 'bank');
  const claudeRoot = join(root, 'claude-projects');
  const opencodeDb = join(root, 'opencode.db');
  const agyRoot = join(root, 'agy');
  mkdirSync(join(bank, '.cache'), { recursive: true });

  const claudeSid = '11111111-1111-4111-8111-111111111111';
  const claudePath = join(claudeRoot, '-w-proj', `${claudeSid}.jsonl`);
  mkdirSync(join(claudeRoot, '-w-proj'), { recursive: true });
  writeFileSync(claudePath, `${JSON.stringify({ type: 'user', sessionId: claudeSid, cwd: '/w/proj' })}\n`);

  const agySid = '22222222-2222-4222-8222-222222222222';
  const agyPath = join(agyRoot, 'brain', agySid, '.system_generated', 'logs', 'transcript_full.jsonl');
  mkdirSync(join(agyRoot, 'brain', agySid, '.system_generated', 'logs'), { recursive: true });
  writeFileSync(agyPath, `${JSON.stringify({ type: 'USER_INPUT', content: 'hi' })}\n`);
  makeAgyDb(agyRoot, [
    { id: agySid, title: 'Some agy session' },
    { id: '33333333-3333-4333-8333-333333333333', title: 'Implement Lead Command Spec' },
  ]);

  const ocBrainSid = 'ses_oc_brainstormer_1';
  const ocDispSid = 'ses_oc_dispatcher_1';
  const ocTabSid = 'ses_oc_tab_lead_1';
  makeOpencodeDb(opencodeDb, [
    { id: ocBrainSid, title: 'Normal title' },
    { id: ocDispSid, title: 'Normal title' },
    { id: ocTabSid, title: 'Lead: test-item' },
    { id: 'ses_oc_subagent_1', parentId: ocTabSid, title: 'Lead: child' },
  ]);

  writeFileSync(join(bank, '.cache', 'role-map-worker-sessions'), [
    `${claudeSid}\tlead`,
    `${agySid}\tlead`,
    '44444444-4444-4444-8444-444444444444\timplementer',
    '55555555-5555-4555-8555-555555555555\tlead',
  ].join('\n') + '\n');

  writeRoleEntry('term_brain_1', 'brainstormer', { bank });
  writeSessionHandle(ocBrainSid, 'term_brain_1', { bank });
  writeRoleEntry('term_worker_1', 'reviewer', { bank });
  writeSessionHandle('ses_worker_1', 'term_worker_1', { bank });
  mkdirSync(join(bank, '.cache', 'roles', 'demo'), { recursive: true });
  writeFileSync(join(bank, '.cache', 'roles', 'demo', 'dispatcher-session.json'), JSON.stringify({
    sessionId: ocDispSid, address: 'term_disp_1', registeredAt: new Date().toISOString(),
  }));

  const got = mapRoleSessions(bank, { claudeRoot, opencodeDb, agyRoot });
  const byId = new Map(got.map(r => [r.sessionId, r]));

  assert.deepEqual(byId.get(claudeSid), {
    role: 'lead',
    cli: 'claude',
    sessionId: claudeSid,
    transcriptPath: claudePath,
    source: 'worker-sessions',
  });
  assert.deepEqual(byId.get(agySid), {
    role: 'lead',
    cli: 'agy',
    sessionId: agySid,
    transcriptPath: agyPath,
    source: 'worker-sessions',
  });
  assert.deepEqual(byId.get(ocBrainSid), {
    role: 'brainstormer',
    cli: 'opencode',
    sessionId: ocBrainSid,
    transcriptPath: opencodeDb,
    source: 'session-handles',
  });
  assert.deepEqual(byId.get(ocDispSid), {
    role: 'dispatcher',
    cli: 'opencode',
    sessionId: ocDispSid,
    transcriptPath: opencodeDb,
    source: 'role-map',
  });
  assert.deepEqual(byId.get(ocTabSid), {
    role: 'lead',
    cli: 'opencode',
    sessionId: ocTabSid,
    transcriptPath: opencodeDb,
    source: 'tab-title',
  });
  assert.deepEqual(byId.get('55555555-5555-4555-8555-555555555555'), {
    role: 'lead',
    cli: 'unknown',
    sessionId: '55555555-5555-4555-8555-555555555555',
    transcriptPath: null,
    source: 'worker-sessions',
  });

  assert.equal(byId.has('44444444-4444-4444-8444-444444444444'), false);
  assert.equal(byId.has('ses_worker_1'), false);
  assert.equal(byId.has('ses_oc_subagent_1'), false);
  assert.equal(byId.has('33333333-3333-4333-8333-333333333333'), false);
});
