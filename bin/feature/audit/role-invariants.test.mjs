import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../testkit.mjs';
import { writeDispatcherRegistration } from '../../entity/role-map.mjs';
import { normalizeSession, parseBashArgv } from './role-normalize.mjs';
import {
  checkLeadSession,
  checkDispatcherSession,
  checkBrainstormerSession,
  checkRoleSession,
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
  checkD1,
  checkD2,
  checkD3,
  checkD5,
  checkD6,
  checkD8,
  checkD9,
  checkD10,
  checkD11,
  checkB1,
  checkB2,
  checkB3,
  checkB5,
  checkB6,
  checkB7,
} from './role-invariants.mjs';

const FIX_DIR = new URL('./fixtures/role-invariants/', import.meta.url);
/** @param {string} name */
const readFix = name => JSON.parse(readFileSync(new URL(name, FIX_DIR), 'utf8'));

/** @param {string} name */
function loadFixture(name) {
  const fix = readFix(name);
  assert.ok(fix._provenance?.sessionId, `${name} missing _provenance.sessionId`);
  assert.ok(fix._provenance?.source, `${name} missing _provenance.source`);
  const cli = fix._provenance.cli;
  const sid = fix._provenance.sessionId;
  /** @type {{ bank?: string, project?: string }} */
  const opts = {};
  if (fix.bank?.dispatcherHandle && fix.bank?.project) {
    const bankDir = tmp('inv-bank-');
    writeDispatcherRegistration(fix.bank.project, { address: fix.bank.dispatcherHandle, bank: bankDir });
    opts.bank = bankDir;
    opts.project = fix.bank.project;
  }
  if (cli === 'claude' || cli === 'agy') {
    const trPath = join(tmp('inv-'), `${name}.jsonl`);
    writeFileSync(trPath, fix.records.map((/** @type {Record<string, any>} */ r) => JSON.stringify(r)).join('\n') + '\n');
    return { session: normalizeSession({ cli, role: fix.role, sessionId: sid, transcriptPath: trPath }), opts };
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
  return { session: normalizeSession({ cli: 'opencode', role: fix.role, sessionId: sid, transcriptPath: dbPath }), opts };
}

/** @type {Record<string, (s: import('./role-normalize.mjs').NormalizedSession, opts?: { bank?: string, project?: string }) => import('./role-invariants.mjs').InvariantViolation[]>} */
const LEAD_CHECK_BY_ID = {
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

/** @type {Record<string, (s: import('./role-normalize.mjs').NormalizedSession, opts?: { bank?: string, project?: string }) => import('./role-invariants.mjs').InvariantViolation[]>} */
const DISPATCHER_CHECK_BY_ID = {
  D1: checkD1,
  D2: checkD2,
  D3: checkD3,
  D5: checkD5,
  D6: checkD6,
  D8: checkD8,
  D9: checkD9,
  D10: checkD10,
  D11: checkD11,
};

/** @type {Record<string, (s: import('./role-normalize.mjs').NormalizedSession, opts?: { bank?: string, project?: string }) => import('./role-invariants.mjs').InvariantViolation[]>} */
const BRAINSTORMER_CHECK_BY_ID = {
  B1: checkB1,
  B2: checkB2,
  B3: checkB3,
  B5: checkB5,
  B6: checkB6,
  B7: checkB7,
};

const ALL_CHECK_BY_ID = { ...LEAD_CHECK_BY_ID, ...DISPATCHER_CHECK_BY_ID, ...BRAINSTORMER_CHECK_BY_ID };

test('checkLeadSession runs all lead checks L1-L11 and reports each violation id', () => {
  for (const id of Object.keys(LEAD_CHECK_BY_ID)) {
    const { session } = loadFixture(`${id}-fire.json`);
    assert.ok(session, `${id}-fire.json failed to normalize`);
    const out = checkLeadSession(session);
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

test('checkDispatcherSession runs all dispatcher checks D1-D11 and reports each violation id', () => {
  for (const id of Object.keys(DISPATCHER_CHECK_BY_ID)) {
    const { session } = loadFixture(`${id}-fire.json`);
    assert.ok(session, `${id}-fire.json failed to normalize`);
    const out = checkDispatcherSession(session);
    assert.ok(out.some(v => v.invariant === id), `checkDispatcherSession(${id}-fire.json) missing ${id}`);
  }
  const cleanDispatcher = mkSession([
    bashCall('bank dispatcher register --project demo'),
    bashCall('orca orchestration worker-start --agent claude --model role-lead --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md first.\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.deepEqual(checkDispatcherSession(cleanDispatcher), []);
  assert.deepEqual(checkDispatcherSession(mkSession([], 'lead')), []);
});

test('checkBrainstormerSession and checkRoleSession run all brainstormer checks B1-B7', () => {
  for (const id of Object.keys(BRAINSTORMER_CHECK_BY_ID)) {
    const { session, opts } = loadFixture(`${id}-fire.json`);
    assert.ok(session, `${id}-fire.json failed to normalize`);
    const out = checkBrainstormerSession(session, opts);
    assert.ok(out.some(v => v.invariant === id), `checkBrainstormerSession(${id}-fire.json) missing ${id}`);
    assert.ok(checkRoleSession(session, opts).some(v => v.invariant === id));
  }
  const cleanBrain = mkSession([
    bashCall('bank backlog status lbf-1 --intent "Checkable" --by brainstormer'),
    bashCall('bank backlog comment lbf-1 "note" --by brainstormer'),
    bashCall('orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md"'),
  ], 'brainstormer');
  assert.deepEqual(checkBrainstormerSession(cleanBrain), []);
  assert.deepEqual(checkBrainstormerSession(mkSession([], 'dispatcher')), []);
});

for (const id of Object.keys(ALL_CHECK_BY_ID)) {
  test(`${id}: fire fixture triggers ${id} and pass fixture returns empty`, () => {
    const check = ALL_CHECK_BY_ID[id];
    const fire = loadFixture(`${id}-fire.json`);
    assert.ok(fire.session, `${id}-fire.json failed to normalize`);
    const fireOut = check(fire.session, fire.opts);
    assert.ok(fireOut.length >= 1, `${id}-fire.json expected violation(s), got []`);
    for (const v of fireOut) {
      assert.equal(v.invariant, id);
      assert.equal(typeof v.evidence, 'number');
      assert.ok(v.detail && typeof v.detail === 'string');
    }

    const pass = loadFixture(`${id}-pass.json`);
    assert.ok(pass.session, `${id}-pass.json failed to normalize`);
    assert.deepEqual(check(pass.session, pass.opts), []);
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

test('D1 allows a lead spec mentioning prompts/agents/reviewer.md in scope and flags Read prompts/agents/implementer.md', () => {
  const leadScope = mkSession([
    bashCall('orca orchestration worker-start --agent claude --worktree path:/repo/.worktrees/lbf-109 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-109\nScope: prompts/agents/reviewer.md"'),
  ], 'dispatcher');
  assert.deepEqual(checkD1(leadScope), []);
  const directImpl = mkSession([
    bashCall('orca orchestration worker-start --agent antigravity --worktree current --spec "Read prompts/agents/implementer.md"'),
  ], 'dispatcher');
  assert.equal(checkD1(directImpl).length, 1);
});

test('D2 flags --effort, --worktree current, and missing/empty --model while ignoring --retry-of retries', () => {
  const withEffort = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --effort high --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(withEffort).length, 1);
  const withCurrent = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --worktree current --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(withCurrent).length, 1);
  assert.match(checkD2(withCurrent)[0].detail, /--worktree path:<worktree>/);
  const missingModel = mkSession([
    bashCall('orca orchestration worker-start --agent claude --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(missingModel).length, 1);
  assert.match(checkD2(missingModel)[0].detail, /--model/);
  const emptyModel = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model "" --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(emptyModel).length, 1);
  const valid = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.deepEqual(checkD2(valid), []);
  const retry = mkSession([
    bashCall('orca orchestration worker-start --agent claude --worktree path:/repo/.worktrees/lbf-1 --task task_1 --retry-of ctx_1'),
  ], 'dispatcher');
  assert.deepEqual(checkD2(retry), []);
});

test('D5 resets active lead on [lead stopped], [1 worker dead], or [no live worker]', () => {
  for (const flag of ['[lead stopped]', '[1 worker dead]', '[no live worker]']) {
    const s = mkSession([
      bashCall('orca orchestration worker-start --agent claude --worktree path:/repo/.worktrees/lbf-10 --spec "Read lead/SKILL.md\n/lead lbf-10"'),
      { ...bashCall('bank backlog list'), output: `- LBF-10 title [running] ${flag}` },
      bashCall('orca orchestration worker-start --agent claude --worktree path:/repo/.worktrees/lbf-10 --spec "Read lead/SKILL.md\n/lead lbf-10"'),
    ], 'dispatcher');
    assert.deepEqual(checkD5(s), [], `expected ${flag} to allow replacement lead`);
  }
});

test('D6 parses JSON orchestration check messages without collapsing batches or misfiring on escalation', () => {
  const escJson = JSON.stringify({
    ok: true,
    result: {
      messages: [{
        id: 'msg_1',
        type: 'escalation',
        subject: 'Worker stopped without reporting',
        body: 'Ended without sending worker_done on PR #706.',
      }],
    },
  });
  const escSession = mkSession([
    { ...bashCall('orca orchestration check --json'), output: escJson },
  ], 'dispatcher');
  assert.deepEqual(checkD6(escSession), []);

  const batchJson = JSON.stringify({
    ok: true,
    result: {
      messages: [
        { id: 'msg_2', type: 'worker_done', subject: 'LBF-1 PR #10 open', body: 'PR #10 ready' },
        { id: 'msg_3', type: 'worker_done', subject: 'LBF-2 PR #11 open', body: 'PR #11 ready' },
      ],
    },
  });
  const batchSession = mkSession([
    { ...bashCall('orca orchestration check --json'), output: `[graphify] note\n${batchJson}\n` },
    bashCall('bank backlog status lbf-1 review --by dispatcher'),
  ], 'dispatcher');
  const out = checkD6(batchSession);
  assert.equal(out.length, 1);
  assert.match(out[0].detail, /lbf-2/);

  const quotaAskJson = JSON.stringify({
    ok: true,
    result: {
      messages: [{
        id: 'msg_4',
        type: 'question',
        body: 'Blocked: worker-start --agent antigravity fails with The native Antigravity account changed.',
      }],
    },
  });
  const d8Session = mkSession([
    { ...bashCall('orca orchestration check --json'), output: quotaAskJson },
    bashCall('bank question ask --q "Switch?" --opt "A:Yes" --opt "B:No" --rec A'),
  ], 'dispatcher');
  assert.equal(checkD8(d8Session).length, 1);
});

test('D8 resets quota-ask latch on account select, orchestration reply/send, or next owner turn', () => {
  const quotaOut = JSON.stringify({
    ok: true,
    result: {
      messages: [{ id: 'msg_q1', type: 'question', body: 'agy quota limit hit on lead' }],
    },
  });
  const askCmd = 'bank question ask --q "Merge?" --opt "A:Yes" --opt "B:No" --rec A';

  const afterSelect = mkSession([
    { ...bashCall('orca orchestration check --json'), output: quotaOut },
    bashCall('orca account select --agent antigravity --account acc_2'),
    bashCall(askCmd),
  ], 'dispatcher');
  assert.deepEqual(checkD8(afterSelect), []);

  const afterReply = mkSession([
    { ...bashCall('orca orchestration check --json'), output: quotaOut },
    bashCall('orca orchestration reply --id msg_q1 --body "switched"'),
    bashCall(askCmd),
  ], 'dispatcher');
  assert.deepEqual(checkD8(afterReply), []);

  const afterSend = mkSession([
    { ...bashCall('orca orchestration check --json'), output: quotaOut },
    bashCall('orca orchestration send --to dispatch:ctx_1 --subject "Restart" --body "ok"'),
    bashCall(askCmd),
  ], 'dispatcher');
  assert.deepEqual(checkD8(afterSend), []);

  const afterTurn = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd8-turn',
    transcriptPath: null,
    ownerTurns: [{ text: 'next order', at: null }],
    toolCalls: [
      { ...bashCall('orca orchestration check --json'), output: quotaOut, afterTurn: 0 },
      { ...bashCall(askCmd), afterTurn: 1 },
    ],
  };
  assert.deepEqual(checkD8(afterTurn), []);
});

test('D11 passes when a prior owner turn approves that PR number and fires when unapproved or only mentioned', () => {
  const approved = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-ok',
    transcriptPath: null,
    ownerTurns: [
      { text: 'PR 879 đc merge khi ready', at: null },
      { text: 'ok cho merge 893 > 894', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 879 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 893 --merge'), afterTurn: 2 },
    ],
  };
  assert.deepEqual(checkD11(approved), []);

  const unapproved = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-bad',
    transcriptPath: null,
    ownerTurns: [
      { text: '893 CI failed', at: null },
      { text: 'trừ 814 còn lại verify xong thì đc merge', at: null },
      { text: 'ok merge 900', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 893 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 814 --merge'), afterTurn: 2 },
      { ...bashCall('gh-axi pr merge 900 --merge'), afterTurn: 2 },
    ],
  };
  assert.equal(checkD11(unapproved).length, 3);
});

test('B1 handles Unicode choice words and Edit diff without false fire', () => {
  for (const choice of ['đồng ý?', 'chọn phương án 2A?', 'approve option B?']) {
    const pass = {
      cli: 'opencode',
      role: 'brainstormer',
      sessionId: 'b1-u',
      transcriptPath: null,
      ownerTurns: [{ text: choice, at: null }],
      toolCalls: [{ name: 'Write', args: { file_path: '/bank/work/p/backlog/x.md', content: 'Owner: confirmed\n' }, exit: 0, at: null, afterTurn: 1 }],
    };
    assert.deepEqual(checkB1(pass), [], `expected choice "${choice}" to pass B1`);
  }
  const unrelatedEdit = {
    cli: 'opencode',
    role: 'brainstormer',
    sessionId: 'b1-e',
    transcriptPath: null,
    ownerTurns: [{ text: 'chỉ 1 item thôi pk?', at: null }],
    toolCalls: [{ name: 'Edit', args: { file_path: '/bank/work/p/backlog/x.md', old_string: 'Settled: A\nScope: old', new_string: 'Settled: A\nScope: new' }, exit: 0, at: null, afterTurn: 1 }],
  };
  assert.deepEqual(checkB1(unrelatedEdit), []);
});

test('B5 flags poteto-agent and lead worker-start and allows researcher + docs proposals', () => {
  const s = mkSession([
    bashCall('orca orchestration worker-start --worktree current --spec "Invoke poteto-agent"'),
    bashCall('orca orchestration worker-start --agent claude --worktree path:/repo/.worktrees/lbf-1 --spec "Read lead/SKILL.md\n/lead lbf-1"'),
    { name: 'Write', args: { file_path: '/repo/docs/proposals/2026-12-06-p.md', content: '# P\n' }, exit: 0, at: null },
    bashCall('orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md"'),
  ], 'brainstormer');
  const out = checkB5(s);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(v => v.evidence), [0, 1]);
});

test('B6 allows --intent edits and flags lane moves', () => {
  const s = mkSession([
    bashCall('bank backlog status lbf-1 --intent "ready to ship" --by brainstormer'),
    bashCall('bank backlog status lbf-1 ready --by brainstormer'),
  ], 'brainstormer');
  const out = checkB6(s);
  assert.equal(out.length, 1);
  assert.equal(out[0].evidence, 1);
});
