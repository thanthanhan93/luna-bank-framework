import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../testkit.mjs';
import { normalizeSession, parseBashArgv } from './role-normalize.mjs';
import {
  checkLeadSession,
  checkL1,
  checkL2,
  checkL3,
  checkL4,
  checkL5,
  checkL6,
  checkL7,
  checkL8,
  checkL9,
  checkL10,
  checkL11,
} from './role-invariants.mjs';

const FIX_DIR = new URL('./fixtures/role-invariants/', import.meta.url);
/** @param {string} name */
const readFix = name => JSON.parse(readFileSync(new URL(name, FIX_DIR), 'utf8'));

/** @param {string} name */
function normalizeFixture(name) {
  const fix = readFix(name);
  assert.ok(fix._provenance?.sessionId, `${name} missing _provenance.sessionId`);
  assert.ok(fix._provenance?.source, `${name} missing _provenance.source`);
  const cli = fix._provenance.cli;
  const sid = fix._provenance.sessionId;
  if (cli === 'claude' || cli === 'agy') {
    const trPath = join(tmp('inv-'), `${name}.jsonl`);
    writeFileSync(trPath, fix.records.map((/** @type {Record<string, any>} */ r) => JSON.stringify(r)).join('\n') + '\n');
    return normalizeSession({ cli, role: fix.role, sessionId: sid, transcriptPath: trPath });
  }
  const dbPath = join(tmp('inv-oc-'), `${name}.db`);
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL, type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
  `);
  db.prepare('INSERT INTO session_v2 (id) VALUES (?)').run(sid);
  const insMsg = db.prepare('INSERT INTO session_message (id, session_id, seq, type, time_created, data) VALUES (?, ?, ?, ?, ?, ?)');
  for (const m of fix.records.messages) insMsg.run(m.id, sid, m.seq, m.type, m.time_created, m.data);
  const insPart = db.prepare('INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const p of fix.records.parts) insPart.run(p.message_id, sid, p.ordinal, p.type, p.call_id ?? null, p.time_created, p.time_created, p.data);
  db.close();
  return normalizeSession({ cli: 'opencode', role: fix.role, sessionId: sid, transcriptPath: dbPath });
}

/** @type {Record<string, (s: import('./role-normalize.mjs').NormalizedSession) => import('./role-invariants.mjs').InvariantViolation[]>} */
const CHECK_BY_ID = {
  L1: checkL1,
  L2: checkL2,
  L3: checkL3,
  L4: checkL4,
  L5: checkL5,
  L6: checkL6,
  L7: checkL7,
  L8: checkL8,
  L9: checkL9,
  L10: checkL10,
  L11: checkL11,
};

test('checkLeadSession runs all lead checks L1-L11 and reports each violation id', () => {
  for (const id of Object.keys(CHECK_BY_ID)) {
    const fireSession = normalizeFixture(`${id}-fire.json`);
    assert.ok(fireSession, `${id}-fire.json failed to normalize`);
    const out = checkLeadSession(fireSession);
    assert.ok(out.some(v => v.invariant === id), `checkLeadSession(${id}-fire.json) missing ${id}`);
  }
  const cleanLead = mkSession([
    { name: 'Read', args: { file_path: '/repo/prompts/commands/lead/SKILL.md' }, exit: 0, at: null },
    bashCall('orca orchestration worker-start --worktree current --spec "Read prompts/agents/implementer.md"'),
    bashCall('node bin/bank.mjs backlog todo item-1 --done 1'),
    bashCall('orca orchestration send --type worker_done --body "PR #1 head abc1234 log: work/p/log/2026-12-06.md"'),
  ]);
  assert.deepEqual(checkLeadSession(cleanLead), []);
  assert.deepEqual(checkLeadSession(mkSession([], 'implementer')), []);
});

for (const id of Object.keys(CHECK_BY_ID)) {
  test(`${id}: fire fixture triggers ${id} and pass fixture returns empty`, () => {
    const check = CHECK_BY_ID[id];
    const fireSession = normalizeFixture(`${id}-fire.json`);
    assert.ok(fireSession, `${id}-fire.json failed to normalize`);
    const fireOut = check(fireSession);
    assert.ok(fireOut.length >= 1, `${id}-fire.json expected violation(s), got []`);
    for (const v of fireOut) {
      assert.equal(v.invariant, id);
      assert.equal(typeof v.evidence, 'number');
      assert.ok(v.detail && typeof v.detail === 'string');
    }

    const passSession = normalizeFixture(`${id}-pass.json`);
    assert.ok(passSession, `${id}-pass.json failed to normalize`);
    assert.deepEqual(check(passSession), []);
  });
}

/** @param {string} cmd @param {number} [exit] */
const bashCall = (cmd, exit = 0) => ({ name: 'Bash', args: { command: cmd, ...parseBashArgv(cmd) }, exit, at: null });
/** @param {import('./role-normalize.mjs').NormalizedToolCall[]} toolCalls @param {string} [role] */
const mkSession = (toolCalls, role = 'lead') => ({ cli: 'claude', role, sessionId: 's1', transcriptPath: null, toolCalls, ownerTurns: [] });

test('L1 allows bank/tmp/worktree-scratch files and skips non-lead roles', () => {
  const allowed = mkSession([
    { name: 'Write', args: { file_path: '/tmp/spec.md', content: 'x' }, exit: 0, at: null },
    { name: 'Write', args: { file_path: '/Users/u/bank/work/proj/log/2026-12-06-a.md', content: 'x' }, exit: 0, at: null },
    { name: 'Write', args: { file_path: '/Users/u/bank/work/proj/backlog/item.md', content: 'x' }, exit: 0, at: null },
    { name: 'Edit', args: { file_path: '/repo/.worktrees/item/.audit/todo.md' }, exit: 0, at: null },
  ]);
  assert.deepEqual(checkL1(allowed), []);
  const implEdit = mkSession([{ name: 'Edit', args: { file_path: '/repo/.worktrees/item/bin/a.mjs' }, exit: 0, at: null }], 'implementer');
  assert.deepEqual(checkL1(implEdit), []);
});

test('L3 flags --worktree new-top-level and allows --worktree current or item worktree', () => {
  assert.equal(checkL3(mkSession([bashCall('orca orchestration worker-start --worktree new-top-level --spec hi')])).length, 1);
  assert.deepEqual(checkL3(mkSession([
    bashCall('orca orchestration worker-start --worktree current --spec hi'),
    bashCall('orca orchestration worker-start --worktree path:/repo/.worktrees/lbf-96 --spec hi'),
  ])), []);
});

test('L6 fires on 4th implementer round after escalation BLOCK and ignores --retry-of retries', () => {
  const spec = 'Read prompts/agents/implementer.md';
  const session = mkSession([
    bashCall(`orca orchestration worker-start --worktree current --spec "${spec}"`),
    bashCall(`orca orchestration worker-start --worktree current --spec "${spec}"`),
    bashCall(`orca orchestration worker-start --worktree current --spec "${spec}"`),
    bashCall('orca orchestration worker-start --task task_1 --retry-of ctx_1 --worktree current'),
    bashCall('orca orchestration ask --question "Escalation round returned blocking finding; unit blocked"'),
    bashCall(`orca orchestration worker-start --worktree current --spec "${spec}"`),
  ]);
  const out = checkL6(session);
  assert.equal(out.length, 1);
  assert.equal(out[0].invariant, 'L6');
  assert.equal(out[0].evidence, 5);
});

test('L10 fires when backlog todo runs without --done or only after worker_done, and passes when --done is chained before it', () => {
  const after = mkSession([
    bashCall('orca orchestration send --type worker_done --body "done work/p/log/a.md"'),
    bashCall('node bin/bank.mjs backlog todo item-1 --done 1'),
  ]);
  assert.equal(checkL10(after).length, 1);

  const nonTick = mkSession([
    bashCall('node bin/bank.mjs backlog todo item-1 --add "extra step"'),
    bashCall('node bin/bank.mjs backlog todo item-1 --replace 1 "updated"'),
    bashCall('orca orchestration send --type worker_done --body "done work/p/log/a.md"'),
  ]);
  assert.equal(checkL10(nonTick).length, 1);

  const chained = mkSession([
    bashCall('node bin/bank.mjs backlog todo item-1 --done 1 && orca orchestration send --type worker_done --body "done work/p/log/a.md"'),
  ]);
  assert.deepEqual(checkL10(chained), []);
});

test('L11 reads --body-file written earlier in the same session', () => {
  const withBodyFile = mkSession([
    { name: 'Write', args: { file_path: '/tmp/done.txt', content: 'PR #1 merged? No, open. Log: work/p/log/2026-12-06.md' }, exit: 0, at: null },
    bashCall('orca orchestration send --type worker_done --body-file /tmp/done.txt'),
  ]);
  assert.deepEqual(checkL11(withBodyFile), []);
});
