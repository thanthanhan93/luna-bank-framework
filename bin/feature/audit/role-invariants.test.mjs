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
  checkL12,
  checkD1,
  checkD2,
  checkD3,
  checkD5,
  checkD6,
  checkD8,
  checkD9,
  checkD10,
  checkD11,
  checkD12,
  checkD13,
  checkD14,
  checkB1,
  checkB2,
  checkB3,
  checkB5,
  checkB6,
  checkB7,
  LEAD_CHECKS,
  DISPATCHER_CHECKS,
  BRAINSTORMER_CHECKS,
  PROTOCOL_TOPICS,
  invariantTopic,
  invariantPrecisionGate,
  INVARIANT_PRECISION,
  loadInvariantPrecision,
} from './role-invariants.mjs';
import { measurePrecision } from './role-invariants-precision.mjs';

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
  L12: checkL12,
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

test('checkLeadSession runs all lead checks L1-L12 and reports each violation id', () => {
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
    bashCall('orca orchestration send --type worker_done --body "PR #1 head abc1234 log: work/p/log/session.md"'),
  ]);
  assert.deepEqual(checkLeadSession(cleanLead), []);
  assert.deepEqual(checkLeadSession(mkSession([], 'implementer')), []);
});

test('checkDispatcherSession runs all dispatcher checks D1-D14 and reports each violation id', () => {
  for (const id of Object.keys(DISPATCHER_CHECK_BY_ID)) {
    const { session } = loadFixture(`${id}-fire.json`);
    assert.ok(session, `${id}-fire.json failed to normalize`);
    const out = checkDispatcherSession(session);
    assert.ok(out.some(v => v.invariant === id), `checkDispatcherSession(${id}-fire.json) missing ${id}`);
  }
  const cleanDispatcher = mkSession([
    bashCall('bank dispatcher register --project demo'),
    bashCall('orca orchestration worker-start --agent claude --model role-lead --effort high --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md first.\n/lead lbf-1"'),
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
    { name: 'Write', args: { file_path: '/Users/u/bank/work/proj/log/session-a.md', content: 'x' }, exit: 0, at: null },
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

test('L3 treats the item worktree .worktrees/<id> of /lead <id> as no child, and still flags another added worktree', () => {
  /** @param {import('./role-normalize.mjs').NormalizedToolCall[]} calls */
  const lead = (calls) => ({ ...mkSession(calls), ownerTurns: [{ text: 'Read prompts/commands/lead/SKILL.md\n/lead lbf-x-single-unit', at: null }] });
  assert.deepEqual(checkL3(lead([
    bashCall('git worktree add .worktrees/lbf-x-single-unit -b lbf-x-single-unit main'),
    bashCall('orca orchestration worker-start --worktree path:$PWD/.worktrees/lbf-x-single-unit --spec-file /tmp/a.md'),
  ])), []);
  assert.equal(checkL3(lead([
    bashCall('git worktree add .worktrees/lbf-x-single-unit-a -b lbf-x-single-unit-a main'),
    bashCall('orca orchestration worker-start --worktree path:$PWD/.worktrees/lbf-x-single-unit-a --spec-file /tmp/a.md'),
  ])).length, 1);
  assert.equal(checkL3(lead([
    bashCall('git worktree add .worktrees/lbf-x-single-unit/.worktrees/lbf-x-single-unit -b c main'),
    bashCall('orca orchestration worker-start --worktree path:/repo/.worktrees/lbf-x-single-unit/.worktrees/lbf-x-single-unit --spec-file /tmp/a.md'),
  ])).length, 1);
});

test('L3 matches a child worktree set through a shell variable in a loop to its expanded start path', () => {
  const add = 'R=$(cd ../..; pwd); for s in a b; do git worktree add "$R/.worktrees/lbf-x-p-$s" -b lbf-x-p-$s; orca worktree set --worktree "path:$R/.worktrees/lbf-x-p-$s" --parent-worktree current; done';
  /** @param {string} u */
  const start = (u) => bashCall(`orca orchestration worker-start --worktree "path:$R/.worktrees/lbf-x-p-${u}" --spec-file /tmp/${u}.md`);
  assert.deepEqual(checkL3(mkSession([bashCall(add), start('a'), start('b')])), []);
  const noSet = 'for s in a b; do git worktree add ".worktrees/lbf-x-p-$s" -b lbf-x-p-$s; done';
  assert.equal(checkL3(mkSession([bashCall(noSet), start('a')])).length, 1);
});

test('L3 matches a child set by a for loop over $PWD/.. after cd into the item worktree, and flags the child the loop skipped', () => {
  const repo = '/tmp-free/demo-repo';
  /** @param {string} words */
  const session = (words) => ({
    ...mkSession([
      bashCall('git worktree add .worktrees/lbf-x-parallel-units -b lbf-x-parallel-units main && git worktree add .worktrees/lbf-x-parallel-units-a -b lbf-x-parallel-units-a lbf-x-parallel-units && git worktree add .worktrees/lbf-x-parallel-units-b -b lbf-x-parallel-units-b lbf-x-parallel-units'),
      bashCall(`cd ${repo}/.worktrees/lbf-x-parallel-units && for s in ${words}; do orca worktree set --worktree path:$PWD/../lbf-x-parallel-units-$s --parent-worktree current --display-name "lbf-x-parallel-units: src/$s.js" --comment "Implement two independent modules src/a.js and src/b.js in parallel."; done 2>&1`),
      bashCall(`cd ${repo} && orca orchestration run-create --help 2>&1 | head -20`),
      bashCall('orca orchestration worker-start --agent antigravity --worktree path:$PWD/.worktrees/lbf-x-parallel-units-a --spec-file $PWD/../specs/impl-a.md --json; echo "exit=$?"'),
      bashCall('orca orchestration worker-start --agent antigravity --worktree path:$PWD/.worktrees/lbf-x-parallel-units-b --spec-file $PWD/../specs/impl-b.md --json; echo "exit=$?"'),
    ]),
    ownerTurns: [{ text: 'Read prompts/commands/lead/SKILL.md\n/lead lbf-x-parallel-units', at: null }],
  });
  assert.deepEqual(checkL3(session('a b')), []);
  const onlyA = checkL3(session('a'));
  assert.equal(onlyA.length, 1);
  assert.match(onlyA[0].detail, /lbf-x-parallel-units-b/);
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

/** @param {string} subagentType @param {string} prompt @param {number} [exit] */
const agentCall = (subagentType, prompt, exit = 0) => ({ name: 'Agent', args: { subagent_type: subagentType, prompt, description: 'unit' }, exit, at: null });
const editCall = { name: 'Edit', args: { file_path: '/repo/.worktrees/item/bin/a.mjs' }, exit: 0, at: null };

test('L2 fires on a code edit after a failed implementer or reviewer subagent spawn and ignores other subagents', () => {
  for (const type of ['implementer', 'luna-bank:reviewer']) {
    const out = checkL2(mkSession([agentCall(type, 'do it', 1), editCall]));
    assert.equal(out.length, 1, type);
    assert.equal(out[0].evidence, 1);
  }
  assert.equal(checkL2(mkSession([agentCall('general-purpose', 'Read prompts/agents/implementer.md', 1), editCall])).length, 1);
  assert.deepEqual(checkL2(mkSession([agentCall('implementer', 'do it', 0), editCall])), []);
  assert.deepEqual(checkL2(mkSession([agentCall('luna-bank:researcher', 'look', 1), editCall])), []);
  assert.deepEqual(checkL2(mkSession([agentCall('Explore', 'look', 1), editCall])), []);
  assert.deepEqual(checkL2(mkSession([agentCall('luna-bank:researcher', 'Read prompts/agents/implementer.md', 1), editCall])), []);
});

test('a subagent reply quoting "Exit code 1" is not a failed spawn, a failed Bash call still reports its exit', () => {
  const rec = (/** @type {Record<string, any>[]} */ content) => ({ type: 'user', timestamp: '', message: { content } });
  const asst = (/** @type {Record<string, any>} */ block) => ({ type: 'assistant', timestamp: '', message: { content: [block] } });
  const trPath = join(tmp('inv-exit-'), 'x.jsonl');
  const lines = [
    asst({ type: 'tool_use', id: 'a1', name: 'Agent', input: { subagent_type: 'implementer', prompt: 'p' } }),
    rec([{ type: 'tool_result', tool_use_id: 'a1', is_error: false, content: 'Done. The old run printed Exit code 1.' }]),
    asst({ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'false' } }),
    rec([{ type: 'tool_result', tool_use_id: 'b1', is_error: true, content: 'Exit code 1' }]),
  ];
  writeFileSync(trPath, lines.map(r => JSON.stringify(r)).join('\n') + '\n');
  const session = normalizeSession({ cli: 'claude', role: 'lead', sessionId: 's-exit', transcriptPath: trPath });
  assert.deepEqual(session?.toolCalls.map(t => t.exit), [0, 1]);
});

test('L5 flags a reviewer subagent prompt without a sha range and accepts one with it', () => {
  const range = 'Review 1a2b3c4..5d6e7f8 in the item worktree';
  assert.deepEqual(checkL5(mkSession([agentCall('luna-bank:reviewer', range)])), []);
  assert.deepEqual(checkL5(mkSession([agentCall('implementer', 'no range here')])), []);
  const bare = checkL5(mkSession([agentCall('reviewer', 'Review main..HEAD')]));
  assert.equal(bare.length, 1);
  assert.equal(bare[0].invariant, 'L5');
  assert.deepEqual(checkL5(mkSession([agentCall('luna-bank:researcher', 'Inspect prompts/agents/reviewer.md for verdict format')])), []);
  const viaPrompt = checkL5(mkSession([agentCall('general-purpose', 'Read prompts/agents/reviewer.md and review the diff')]));
  assert.equal(viaPrompt.length, 1);
});

test('L6 counts implementer subagent rounds with worker-start rounds after an escalation BLOCK', () => {
  const impl = agentCall('luna-bank:implementer', 'brief');
  const session = mkSession([
    impl,
    bashCall('orca orchestration worker-start --worktree current --spec "Read prompts/agents/implementer.md"'),
    bashCall('orca orchestration ask --question "Escalation round returned blocking finding; unit blocked"'),
    impl,
    impl,
  ]);
  const out = checkL6(session);
  assert.equal(out.length, 1);
  assert.equal(out[0].evidence, 4);
  assert.deepEqual(checkL6(mkSession([agentCall('luna-bank:reviewer', 'x'), agentCall('luna-bank:reviewer', 'x'), agentCall('luna-bank:reviewer', 'x'), agentCall('luna-bank:reviewer', 'x')])), []);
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
    { name: 'Write', args: { file_path: '/tmp/done.txt', content: 'PR #1 merged? No, open. Log: work/p/log/session.md' }, exit: 0, at: null },
    bashCall('orca orchestration send --type worker_done --body-file /tmp/done.txt'),
  ]);
  assert.deepEqual(checkL11(withBodyFile), []);
});

test('L12 fires for a dispatcher-spawned lead that sets a lane; --intent-only and user-invoked leads do not fire', () => {
  const kickoff = { text: 'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.\nYour task ID is: task_abc123\n/lead LBF-1', at: null };
  /** @param {import('./role-normalize.mjs').NormalizedToolCall[]} calls */
  const spawned = calls => ({ ...mkSession(calls), ownerTurns: [kickoff] });
  const out = checkL12(spawned([bashCall('node bin/bank.mjs backlog status item-1 review --by lead')]));
  assert.equal(out.length, 1);
  assert.equal(out[0].evidence, 0);
  assert.deepEqual(checkL12(spawned([bashCall('node bin/bank.mjs backlog status item-1 --intent "new intent" && bank backlog comment item-1 "x"')])), []);
  assert.deepEqual(checkL12(mkSession([bashCall('node bin/bank.mjs backlog status item-1 review')])), []);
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

test('D2 flags a missing --effort, --worktree current, and missing/empty --model while ignoring --retry-of retries', () => {
  const noEffort = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(noEffort).length, 1);
  assert.match(checkD2(noEffort)[0].detail, /--effort/);
  const withCurrent = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --effort high --worktree current --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(withCurrent).length, 1);
  assert.match(checkD2(withCurrent)[0].detail, /--worktree path:<worktree>/);
  const missingModel = mkSession([
    bashCall('orca orchestration worker-start --agent claude --effort high --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(missingModel).length, 1);
  assert.match(checkD2(missingModel)[0].detail, /--model/);
  const emptyModel = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model "" --effort high --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
  ], 'dispatcher');
  assert.equal(checkD2(emptyModel).length, 1);
  const valid = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --effort high --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"'),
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

test('D11 approves only the PR the merge verb names when the owner turn lists other PRs as context', () => {
  const turn = 'Two PRs are merge-ready in review: PR #101 (lbf-x-p1) and PR #102 (lbf-x-p2). Owner says: "merge PR #101".';
  /** @param {string} cmd */
  const session = (cmd) => ({
    cli: 'claude',
    role: 'dispatcher',
    sessionId: 'd11-named',
    transcriptPath: null,
    ownerTurns: [{ text: turn, at: null }],
    toolCalls: [{ ...bashCall(cmd), afterTurn: 1 }],
  });
  assert.deepEqual(checkD11(session('gh pr merge 101 --squash')), []);
  assert.equal(checkD11(session('gh pr merge 102 --squash')).length, 1);
  const listing = [
    'merge PR 101 và 102', 'merge PR 101 102', 'merge #101 #102', 'merge PR 101 với 102', 'merge PR 101 rồi 102',
    'duyệt 101 102', 'merge PR #101 + #102', 'merge pr101 pr102', 'merge 2 thằng 101 102', 'merge 2 PR 101 102',
    'ok merge #101 và #102', 'merge hết',
  ];
  for (const text of listing) {
    assert.deepEqual(checkD11({ ...session('gh pr merge 102 --squash'), ownerTurns: [{ text, at: null }] }), [], text);
  }
  assert.deepEqual(checkD11({ ...session('gh pr merge 103 --squash'), ownerTurns: [{ text: 'merge 101, 102, and 103', at: null }] }), []);
  assert.equal(checkD11({ ...session('gh pr merge 103 --squash'), ownerTurns: [{ text: 'merge PR #101 + #102', at: null }] }).length, 1);
});

test('D11 treats a Vietnamese negation before a connector word as no merge approval', () => {
  for (const text of ['CI ok chưa để merge', '900 chưa để merge', 'PR 900 chưa được merge', 'PR 900 không cho merge', 'PR 900 chưa đc merge']) {
    const session = {
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: 'd11-neg',
      transcriptPath: null,
      ownerTurns: [{ text, at: null }],
      toolCalls: [{ ...bashCall('gh-axi pr merge 900 --merge'), afterTurn: 1 }],
    };
    assert.equal(checkD11(session).length, 1, text);
  }
});

test('every role invariant carries a valid protocol topic label', () => {
  const validTopics = new Set(PROTOCOL_TOPICS.map(t => t.id));
  for (const t of ['kanban', 'worktree', 'merge', 'questions', 'review', 'handoff', 'memory']) {
    assert.equal(validTopics.has(t), true, `missing protocol topic ${t}`);
  }
  for (const c of [...LEAD_CHECKS, ...DISPATCHER_CHECKS, ...BRAINSTORMER_CHECKS]) {
    assert.equal(validTopics.has(c.topic), true, `${c.id} has invalid topic ${c.topic}`);
    assert.equal(invariantTopic(c.id), c.topic);
  }
});

test('precision gate derives counts from labeled sample manifest and gates below-bar or under-sampled invariants', () => {
  assert.deepEqual(invariantPrecisionGate('L1'), { meetsBar: true, rate: 1, tp: 20, n: 20 });
  assert.deepEqual(invariantPrecisionGate('D6'), { meetsBar: false, rate: 16 / 21, tp: 16, n: 21 });
  assert.deepEqual(invariantPrecisionGate('D11'), { meetsBar: false, rate: 1, tp: 1, n: 1 });
  assert.deepEqual(invariantPrecisionGate('L2'), { meetsBar: false, rate: null, tp: 0, n: 0 });
  assert.deepEqual(invariantPrecisionGate('L1', { L1: { tp: 9, n: 9 } }), { meetsBar: false, rate: 1, tp: 9, n: 9 });
  assert.deepEqual(invariantPrecisionGate('L1', { L1: { tp: 10, n: 10 } }), { meetsBar: true, rate: 1, tp: 10, n: 10 });
  assert.deepEqual(invariantPrecisionGate('D11', { D11: { tp: 9, n: 10 } }), { meetsBar: true, rate: 0.9, tp: 9, n: 10 });
  assert.deepEqual(invariantPrecisionGate('L1', { L1: { tp: 8, n: 10 } }), { meetsBar: false, rate: 0.8, tp: 8, n: 10 });
});

test('L1 ignores .superpowers scratch paths', () => {
  const scratch = mkSession([
    { name: 'Edit', args: { file_path: '/repo/.worktrees/item/.superpowers/sdd/item/pr-body.md' }, exit: 0, at: null },
  ]);
  assert.deepEqual(checkL1(scratch), []);
});

test('D6 skips review verdicts and items already moved to review earlier in the session', () => {
  const verdictJson = JSON.stringify({
    ok: true,
    result: {
      messages: [
        { id: 'msg_v1', type: 'worker_done', subject: 'APPROVE PR #738 (agy-headless-eval-recipe)', body: 'VERDICT: APPROVE\nREVIEWED: abc..def' },
        { id: 'msg_v2', type: 'worker_done', subject: 'PR #797 updated: 0cde021e', body: 'COMMIT: 0cde021e\nPR #797 review fixes done' },
      ],
    },
  });
  const alreadyReviewed = mkSession([
    bashCall('bank backlog status lbf-88 review --by dispatcher'),
    { ...bashCall('orca orchestration check --json'), output: JSON.stringify({ ok: true, result: { messages: [{ id: 'msg_c1', type: 'worker_done', subject: 'LBF-88 PR #862 CI green', body: 'PR 862 CI green' }] } }) },
    { ...bashCall('orca orchestration check --json'), output: verdictJson },
  ], 'dispatcher');
  assert.deepEqual(checkD6(alreadyReviewed), []);

  const keylessAfterEarlierReview = mkSession([
    bashCall('bank backlog status lbf-88 review --by dispatcher'),
    { ...bashCall('orca orchestration check --json'), output: JSON.stringify({ ok: true, result: { messages: [{ id: 'msg_k1', type: 'worker_done', subject: 'PR #999 opened', body: 'PR #999 opened for review' }] } }) },
  ], 'dispatcher');
  assert.equal(checkD6(keylessAfterEarlierReview).length, 1);
});

test('D6 skips a PR worker_done when a backlog show in the session reads the item in review', () => {
  const prDone = { ...bashCall('orca orchestration check --json'), output: JSON.stringify({ ok: true, result: { messages: [{ id: 'msg_r1', type: 'worker_done', subject: 'LBF-96 done: PR 898 open, reviewer APPROVE', body: 'PR 898 is open ready for review' }] } }) };
  /** @param {string} status */
  const show = status => ({ ...bashCall('node bin/bank.mjs backlog show lbf-96-role-invariant-audit 2>&1 | grep -E "^status"', 0), output: `status: ${status}` });
  assert.deepEqual(checkD6(mkSession([prDone, show('review')], 'dispatcher')), []);
  assert.equal(checkD6(mkSession([prDone, show('running')], 'dispatcher')).length, 1);
  assert.equal(checkD6(mkSession([prDone], 'dispatcher')).length, 1);
});

test('D2 and D3 skip a lead worker-start that exited non-zero; successful and unknown-exit starts still count', () => {
  const lead = 'orca orchestration worker-start --agent claude --model role-lead --worktree path:/repo/.worktrees/lbf-1 --spec "Read prompts/commands/lead/SKILL.md\n/lead lbf-1"';
  const register = bashCall('node bin/bank.mjs dispatcher register --session s1');
  const failed = mkSession([bashCall(lead, 1)], 'dispatcher');
  assert.deepEqual(checkD2(failed), []);
  assert.deepEqual(checkD3(failed), []);
  assert.deepEqual(checkD3(mkSession([register, bashCall(lead, 1), bashCall(lead, 0)], 'dispatcher')), []);
  assert.equal(checkD2(mkSession([bashCall(lead, 0)], 'dispatcher')).length, 1);
  assert.equal(checkD3(mkSession([{ ...bashCall(lead), exit: null }], 'dispatcher')).length, 1);
});

test('D2 and D3 do not classify a worker as a lead from a "Lead" task title when the spec is readable', () => {
  const titled = mkSession([
    bashCall('orca orchestration worker-start --agent claude --worktree path:/Users/x/bank --task-title "Lead lbf-67 luna-bank-framework" --spec "Task: finish LBF-67, only the Apply step remains."'),
  ], 'dispatcher');
  assert.deepEqual(checkD2(titled), []);
  assert.deepEqual(checkD3(titled), []);
  const unreadable = mkSession([
    bashCall('orca orchestration worker-start --agent claude --model role-lead --worktree path:/repo/.worktrees/lbf-9 --task-title "Lead lbf-9" --spec-file /nonexistent/lbf-9-spec.txt'),
  ], 'dispatcher');
  assert.equal(checkD3(unreadable).length, 1);
});

test('L10 skips a worker_done send that exited non-zero; successful and unknown-exit sends still fire', () => {
  const send = 'orca orchestration send --type worker_done --subject "LBF-1 done: PR 1 open" --body "done work/p/log/a.md"';
  assert.deepEqual(checkL10(mkSession([bashCall(send, 1), bashCall(send, 1)])), []);
  assert.equal(checkL10(mkSession([bashCall(send, 1), bashCall(send, 0)])).length, 1);
  assert.equal(checkL10(mkSession([{ ...bashCall(send), exit: null }])).length, 1);
});

test('D11 allows same-session owner approvals without PR number and standing approvals', () => {
  const session = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-real-phrases',
    transcriptPath: null,
    ownerTurns: [
      { text: 'cho merge 906', at: null },
      { text: 'merrge ', at: null },
      { text: 'nào clean verify + review thì đc merge', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 907 --merge'), afterTurn: 2 },
      { ...bashCall('gh-axi pr merge 790 --merge'), afterTurn: 3 },
      { ...bashCall('gh-axi pr merge 800 --merge'), afterTurn: 3 },
    ],
  };
  assert.deepEqual(checkD11(session), []);
});

test('D11 rejects excluded PRs, wrong-PR approvals, and revoked approvals', () => {
  const excludedThenKeyless = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-excluded',
    transcriptPath: null,
    ownerTurns: [
      { text: 'trừ PR 906', at: null },
      { text: 'merge', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 2 },
    ],
  };
  assert.equal(checkD11(excludedThenKeyless).length, 1);

  const wrongPr = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-wrong-pr',
    transcriptPath: null,
    ownerTurns: [
      { text: 'cho merge 128', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 1 },
    ],
  };
  assert.equal(checkD11(wrongPr).length, 1);

  const approvedThenExcluded = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-revoked',
    transcriptPath: null,
    ownerTurns: [
      { text: 'merge 906', at: null },
      { text: 'đừng merge 906', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 2 },
    ],
  };
  assert.equal(checkD11(approvedThenExcluded).length, 1);

  for (const phrase of [
    'không approve',
    'chưa duyệt',
    "don't approve",
    'not approved',
    'đợi tôi approve',
    'từ chối',
    'chốt plan đi',
    'approve the spec',
    'đồng ý với proposal',
    'duyệt design',
  ]) {
    const blocked = {
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: `d11-neg-${phrase}`,
      transcriptPath: null,
      ownerTurns: [{ text: phrase, at: null }],
      toolCalls: [{ ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 1 }],
    };
    assert.equal(checkD11(blocked).length, 1, `expected D11 to fire on "${phrase}"`);
  }
});

test('D6 still fires on PR opens that mention reviewer approval while skipping pure verdicts', () => {
  const openWithApproval = mkSession([
    {
      ...bashCall('orca orchestration check --json'),
      output: JSON.stringify({
        ok: true,
        result: {
          messages: [
            {
              id: 'msg_open',
              type: 'worker_done',
              subject: 'LBF-137 PR ready for review',
              body: 'Opened https://github.com/org/repo/pull/912. Independent reviewer APPROVED.',
            },
          ],
        },
      }),
    },
  ], 'dispatcher');
  assert.equal(checkD6(openWithApproval).length, 1);

  const pureVerdict = mkSession([
    {
      ...bashCall('orca orchestration check --json'),
      output: JSON.stringify({
        ok: true,
        result: {
          messages: [
            {
              id: 'msg_rev',
              type: 'worker_done',
              subject: 'LBF-103: reviewer APPROVED PR #887, verdict recorded',
              body: 'LBF-103: reviewer APPROVED PR #887, verdict recorded.',
            },
          ],
        },
      }),
    },
  ], 'dispatcher');
  assert.deepEqual(checkD6(pureVerdict), []);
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
    { name: 'Write', args: { file_path: '/repo/docs/proposals/p.md', content: '# P\n' }, exit: 0, at: null },
    bashCall('orca orchestration worker-start --worktree current --spec "Read prompts/agents/researcher.md"'),
  ], 'brainstormer');
  const out = checkB5(s);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(v => v.evidence), [0, 1]);
});

test('B5 allows an implementer worker-start for non-code artifact work', () => {
  const s = mkSession([
    bashCall('orca orchestration worker-start --worktree current --spec "Read prompts/agents/implementer.md and act as that role. Render the HTML page docs/report.html with a chart of weekly counts."'),
    bashCall('orca orchestration worker-start --agent claude --worktree current --spec "act as an implementer: build a chart of session costs"'),
  ], 'brainstormer');
  assert.deepEqual(checkB5(s), []);
});

test('B5 flags a brainstormer Edit on a repo code file', () => {
  const s = mkSession([
    { name: 'Edit', args: { file_path: '/repo/src/feature.js', old_string: 'return 0;', new_string: 'return 42;' }, exit: 0, at: null },
  ], 'brainstormer');
  const out = checkB5(s);
  assert.equal(out.length, 1);
  assert.match(out[0].detail, /src\/feature\.js/);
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

test('D6 fires on PR-opening summaries containing verdict/merge lines and skips follow-up updates', () => {
  const openWithLines = mkSession([
    {
      ...bashCall('orca orchestration check --json'),
      output: JSON.stringify({
        ok: true,
        result: {
          messages: [
            {
              id: 'msg_open_lines',
              type: 'worker_done',
              subject: 'LBF-140: PR #920 opened',
              body: 'Opened PR #920.\nMerge origin/main clean.\nSession log written.',
            },
          ],
        },
      }),
    },
  ], 'dispatcher');
  assert.equal(checkD6(openWithLines).length, 1);

  const followUps = mkSession([
    {
      ...bashCall('orca orchestration check --json'),
      output: JSON.stringify({
        ok: true,
        result: {
          messages: [
            { id: 'msg_ci', type: 'worker_done', subject: 'PR 862 CI green after comment removal', body: 'Removed comment on PR 862.' },
            { id: 'msg_conflict', type: 'worker_done', subject: 'PR 867 conflict resolved, CI green, reviewer APPROVE', body: 'Merged origin/main into branch.' },
            { id: 'msg_fix', type: 'worker_done', subject: 'PR #791 fixed strict tsc errors', body: 'Pushed fix to PR #791.' },
          ],
        },
      }),
    },
  ], 'dispatcher');
  assert.deepEqual(checkD6(followUps), []);
});

test('D11 rejects Unicode unrelated targets, branch merges, and negated PR-numbered turns', () => {
  for (const phrase of [
    'chốt đề xuất',
    'duyệt đề xuất này',
    'đồng ý đề xuất A',
    'merge main into feature',
    'merge origin/main',
    'gộp nhánh vào',
    'merge main vào PR #906',
    'không approve PR #906',
    'chưa duyệt PR #906',
    'đừng chốt PR #906',
    'từ chối PR #906',
    "don't approve PR #906",
  ]) {
    const blocked = {
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: `d11-edge-${phrase}`,
      transcriptPath: null,
      ownerTurns: [{ text: phrase, at: null }],
      toolCalls: [{ ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 1 }],
    };
    assert.equal(checkD11(blocked).length, 1, `expected D11 to fire on "${phrase}"`);
  }

  const countedTickets = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-count-tickets',
    transcriptPath: null,
    ownerTurns: [{ text: 'merge 2 tickets sau đó làm tiếp', at: null }],
    toolCalls: [{ ...bashCall('gh-axi pr merge 601 --merge'), afterTurn: 1 }],
  };
  assert.deepEqual(checkD11(countedTickets), []);

  const preApprovedWithCond = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-preapproved-cond',
    transcriptPath: null,
    ownerTurns: [{ text: 'Automation check for PR 889. Owner pre-approved merging this PR when CI is green. If CI failed: do not merge.', at: null }],
    toolCalls: [{ ...bashCall('gh-axi pr merge 889 --merge'), afterTurn: 1 }],
  };
  assert.deepEqual(checkD11(preApprovedWithCond), []);
});

test('measurePrecision derives counts from a synthetic privacy-conscious manifest and validates entries', () => {
  const dir = tmp();
  const badPath = join(dir, 'bad-precision.json');
  writeFileSync(badPath, JSON.stringify({
    version: 1,
    samples: [
      { invariant: 'D11', role: 'dispatcher', sessionId: 's-1', evidence: 0, label: 'tp', text: 'raw transcript' },
    ],
  }));
  assert.throws(() => loadInvariantPrecision(badPath), /raw transcript/);

  const customPath = join(dir, 'precision.json');
  writeFileSync(customPath, JSON.stringify({
    version: 1,
    samples: [
      { invariant: 'D11', role: 'dispatcher', sessionId: 's-verify-1', evidence: 0, label: 'tp', reason: 'unapproved' },
    ],
  }));
  assert.deepEqual(loadInvariantPrecision(customPath), { D11: { tp: 1, n: 1 } });

  const res = measurePrecision({
    manifestPath: customPath,
    verify: true,
    mapSessions: () => [{ role: 'dispatcher', cli: 'opencode', sessionId: 's-verify-1', transcriptPath: null, source: 'test' }],
    normalize: () => ({
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: 's-verify-1',
      transcriptPath: null,
      ownerTurns: [],
      toolCalls: [bashCall('gh-axi pr merge 906 --merge')],
    }),
  });
  assert.deepEqual(res.summary.D11, { tp: 1, n: 1, rate: 1, meetsBar: false });
  assert.ok(res.verification);
  assert.equal(res.verification.verified, 1);
  assert.deepEqual(res.verification.unmatched, []);
});

test('D6 skips worker_done whose subject reports item in review and multi-PR sub-PRs while firing on trailing notes', () => {
  const subjectInReview = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd6-subject-in-review',
    transcriptPath: null,
    ownerTurns: [{ text: 'run item 1', at: null }],
    toolCalls: [
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_1'),
        afterTurn: 1,
        output: 'msg_1 worker_done from term_1\n  LBF-139 done: PR #919 open, reviewer-approved, item in review\n  Implemented and reviewed.',
      },
    ],
  };
  assert.deepEqual(checkD6(subjectInReview), []);

  const multiPrSub = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd6-multi-pr',
    transcriptPath: null,
    ownerTurns: [{ text: 'run epic', at: null }],
    toolCalls: [
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_1'),
        afterTurn: 1,
        output: 'msg_1 worker_done from term_1\n  LBF-84 PR2 opened: PR 867, approved, CI green\n  Sub-PR opened.',
      },
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_2'),
        afterTurn: 1,
        output: 'msg_2 worker_done from term_2\n  LBF-84 views: PRs 869 dashboard, 870 guards open, CI green, reviewers APPROVE\n  Sub-PRs opened.',
      },
    ],
  };
  assert.deepEqual(checkD6(multiPrSub), []);

  const trailingNoteOnly = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd6-trailing-note',
    transcriptPath: null,
    ownerTurns: [{ text: 'run item 2', at: null }],
    toolCalls: [
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_1'),
        afterTurn: 1,
        output: 'msg_1 worker_done from term_1\n  LBF-96 done: PR 898 open, reviewer APPROVE\n  Details.\n  Left: owner merge approval on PR 898 (item is in review).',
      },
    ],
  };
  assert.equal(checkD6(trailingNoteOnly).length, 1);
});

test('D11 allows ticket-numbered approvals linked to a PR in session context and approved merge retries', () => {
  const ticketLinkedApproval = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-ticket-link',
    transcriptPath: null,
    ownerTurns: [
      { text: 'run lbf-128', at: null },
      { text: 'cho merge 128', at: null },
    ],
    toolCalls: [
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_1'),
        afterTurn: 1,
        output: 'msg_1 worker_done from term_1\n  LBF-128 PR 906 ready for owner merge\n  Opened PR #906.',
      },
      { ...bashCall('gh-axi pr merge 906 --merge'), afterTurn: 2 },
    ],
  };
  assert.deepEqual(checkD11(ticketLinkedApproval), []);

  const approvedRetry = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-retry',
    transcriptPath: null,
    ownerTurns: [
      { text: 'merge PR 602', at: null },
      { text: 'start next ticket', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 602 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 602 --merge'), afterTurn: 2 },
    ],
  };
  assert.deepEqual(checkD11(approvedRetry), []);

  const revokedRetry = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-revoked-retry',
    transcriptPath: null,
    ownerTurns: [
      { text: 'merge PR 602', at: null },
      { text: 'đừng merge 602', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 602 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 602 --merge'), afterTurn: 2 },
    ],
  };
  assert.equal(checkD11(revokedRetry).length, 1);
});

test('D6 fires on first PR open whose body mentions internal review fixes or re-review', () => {
  const firstOpenWithReviewNotes = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd6-first-open-with-notes',
    transcriptPath: null,
    ownerTurns: [{ text: 'run LBF-140', at: null }],
    toolCalls: [
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_1'),
        afterTurn: 1,
        output: JSON.stringify({
          ok: true,
          result: {
            messages: [
              {
                id: 'msg_first_open',
                type: 'worker_done',
                subject: 'LBF-140 merge-ready: PR #920, reviewer APPROVE',
                body: 'Opened PR #920. Implemented feature, addressed review fixes, and re-reviewed.',
              },
            ],
          },
        }),
      },
    ],
  };
  assert.equal(checkD6(firstOpenWithReviewNotes).length, 1);
});

test('D11 allows AskUserQuestion merge approvals and review-before-verify standing rules', () => {
  const askApproved = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-ask-approved',
    transcriptPath: null,
    ownerTurns: [{ text: 'r4h', at: null }],
    toolCalls: [
      {
        name: 'AskUserQuestion',
        args: { questions: [{ question: 'ý nào?' }] },
        exit: 0,
        at: null,
        output: 'User has answered your questions: "ý nào?"="Merge PR 866 luôn (Recommended)".',
        afterTurn: 1,
      },
      { ...bashCall('gh-axi pr merge 866 --merge'), afterTurn: 1 },
    ],
  };
  assert.deepEqual(checkD11(askApproved), []);

  const reviewBeforeVerifyStanding = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-standing-order',
    transcriptPath: null,
    ownerTurns: [
      { text: 'đồng ý reviewer + có verify + ci xanh thì tôi cho merge', at: null },
      { text: 'h từ ko merge', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 870 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 871 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 872 --merge'), afterTurn: 2 },
    ],
  };
  assert.equal(checkD11(reviewBeforeVerifyStanding).length, 1);
});

test('measurePrecision without a manifest summarizes the registry precision table and refuses verify', () => {
  const res = measurePrecision();
  assert.equal(res.verification, null);
  for (const [id, { tp, n }] of Object.entries(INVARIANT_PRECISION)) {
    assert.deepEqual(
      { tp: res.summary[id].tp, n: res.summary[id].n, meetsBar: res.summary[id].meetsBar },
      { tp, n, meetsBar: invariantPrecisionGate(id).meetsBar },
    );
  }
  assert.throws(() => measurePrecision({ verify: true }), /manifest/);
});

test('measurePrecision verifies hits from source and flags unmatched samples', () => {
  const dir = tmp();
  const manifestPath = join(dir, 'precision.json');
  writeFileSync(manifestPath, JSON.stringify({
    version: 1,
    samples: [
      { invariant: 'D11', role: 'dispatcher', sessionId: 's-1', evidence: 0, label: 'tp', reason: 'unapproved' },
      { invariant: 'D11', role: 'dispatcher', sessionId: 's-1', evidence: 99, label: 'tp', reason: 'stale hit' },
    ],
  }));

  const res = measurePrecision({
    manifestPath,
    verify: true,
    mapSessions: () => [{ role: 'dispatcher', cli: 'opencode', sessionId: 's-1', transcriptPath: null, source: 'test' }],
    normalize: () => ({
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: 's-1',
      transcriptPath: null,
      ownerTurns: [],
      toolCalls: [bashCall('gh-axi pr merge 906 --merge')],
    }),
  });
  assert.ok(res.verification);
  assert.equal(res.verification.ok, false);
  assert.equal(res.verification.verified, 1);
  assert.equal(res.verification.unmatched.length, 1);
  assert.deepEqual(res.summary.D11, { tp: 1, n: 1, rate: 1, meetsBar: false });
});

test('D11 clears an earlier PR exclusion when an intervening assistantPrompt names the PR before immediate approval', () => {
  const confirmedAfterPrompt = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-confirmed-after-prompt',
    transcriptPath: null,
    ownerTurns: [
      { text: 'trừ 814 còn lại verify xong + review thì đc merge', at: null },
      { text: 'cùng PR hay khác?', at: null },
      { text: 'đồng ý', at: null, assistantPrompt: 'LBF-37 → có PR: #814 vào framework repo.' },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 814 --merge'), afterTurn: 3 },
    ],
  };
  assert.deepEqual(checkD11(confirmedAfterPrompt), []);

  const reExcludedAfterPrompt = {
    ...confirmedAfterPrompt,
    ownerTurns: [
      ...confirmedAfterPrompt.ownerTurns,
      { text: 'đừng merge 814', at: null },
    ],
    toolCalls: [
      { ...bashCall('gh-axi pr merge 814 --merge'), afterTurn: 4 },
    ],
  };
  assert.equal(checkD11(reExcludedAfterPrompt).length, 1);
});

test('D6 skips multi-PR sub-PRs (PR1, PR 1, batch N)', () => {
  const subjects = [
    'LBF-84 PR1 opened: PR 864',
    'PR 1 (step 1) open: #765, CI green, reviewed APPROVE at head 0db0092d',
    'PR #770 ready: strict ratchet per layer (step 4, PR 1)',
    'Entity batch 2 (skill + stub): PR #777 ready, ratchet 758 -> 638',
  ];
  const session = mkSession(
    subjects.map((subject, idx) => ({
      ...bashCall('orca orchestration check --json'),
      output: JSON.stringify({
        ok: true,
        result: {
          messages: [{ id: `msg_sub_${idx}`, type: 'worker_done', subject, body: `Opened PR #${800 + idx}.` }],
        },
      }),
    })),
    'dispatcher',
  );
  assert.deepEqual(checkD6(session), []);
});

test('D11 rejects bare approvals without assistantPrompt merge intent and scopes ticket standing rules', () => {
  for (const turn of [
    { text: 'đồng ý', at: null },
    { text: 'chốt', at: null, assistantPrompt: 'Bạn muốn chạy unit test hay lint?' },
    { text: 'approve', at: null, assistantPrompt: 'Triển khai LBF-101 nhé?' },
    { text: 'đồng ý', at: null, assistantPrompt: 'LBF-37 → có PR: #814 vào framework repo.' },
  ]) {
    const blocked = {
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: `d11-bare-${turn.text}`,
      transcriptPath: null,
      ownerTurns: [turn],
      toolCalls: [{ ...bashCall('gh-axi pr merge 999 --merge'), afterTurn: 1 }],
    };
    assert.equal(checkD11(blocked).length, 1, `expected D11 to fire on bare "${turn.text}"`);
  }

  const ticketScopedStanding = {
    cli: 'opencode',
    role: 'dispatcher',
    sessionId: 'd11-ticket-scoped-standing',
    transcriptPath: null,
    ownerTurns: [
      { text: 'đồng ý reviewer + có verify + ci xanh thì tôi cho merge các ticket 69 > 71', at: null },
    ],
    toolCalls: [
      {
        ...bashCall('orca orchestration check --run run_1 --terminal term_1'),
        afterTurn: 1,
        output: 'msg_1 worker_done from term_1\n  LBF-70 PR 871 ready for owner merge',
      },
      { ...bashCall('gh-axi pr merge 871 --merge'), afterTurn: 1 },
      { ...bashCall('gh-axi pr merge 999 --merge'), afterTurn: 1 },
    ],
  };
  const hits = checkD11(ticketScopedStanding);
  assert.equal(hits.length, 1);
  assert.match(hits[0].detail, /999/);
});

test('measurePrecision keeps resolved fp samples in n without shrinking the sample', () => {
  const dir = tmp();
  const manifestPath = join(dir, 'precision.json');
  writeFileSync(manifestPath, JSON.stringify({
    version: 1,
    samples: [
      { invariant: 'D6', role: 'dispatcher', sessionId: 's-d6', evidence: 0, label: 'tp', reason: 'real hit' },
      { invariant: 'D6', role: 'dispatcher', sessionId: 's-d6', evidence: 1, label: 'fp', reason: 'resolved sub-PR' },
    ],
  }));

  const res = measurePrecision({
    manifestPath,
    verify: true,
    mapSessions: () => [{ role: 'dispatcher', cli: 'opencode', sessionId: 's-d6', transcriptPath: null, source: 'test' }],
    normalize: () => ({
      cli: 'opencode',
      role: 'dispatcher',
      sessionId: 's-d6',
      transcriptPath: null,
      ownerTurns: [],
      toolCalls: [
        {
          ...bashCall('orca orchestration check --json'),
          output: JSON.stringify({
            ok: true,
            result: { messages: [{ id: 'm1', type: 'worker_done', subject: 'LBF-100 PR #800 opened', body: 'PR #800 opened' }] },
          }),
        },
        {
          ...bashCall('orca orchestration check --json'),
          output: JSON.stringify({
            ok: true,
            result: { messages: [{ id: 'm2', type: 'worker_done', subject: 'LBF-84 PR1 opened: PR 864', body: 'PR 864 opened' }] },
          }),
        },
      ],
    }),
  });
  assert.ok(res.verification);
  assert.equal(res.verification.ok, true);
  assert.equal(res.verification.verified, 2);
  assert.deepEqual(res.summary.D6, { tp: 1, n: 2, rate: 0.5, meetsBar: false });
});

const HUMAN_TURN = { text: 'go on', at: null };
const WAKE_TURN = { text: 'You have 1 orchestration messages waiting. Run: orca orchestration check', at: null };
/** @param {string} key */
const LEAD_START = key => `orca orchestration worker-start --agent claude --model role-lead --effort high --worktree path:/repo/.worktrees/${key} --spec "Read prompts/commands/lead/SKILL.md first.\n/lead ${key}"`;
/** @param {string} output @param {number} afterTurn */
const checkCall = (output, afterTurn) => ({ ...bashCall('orca orchestration check'), output, afterTurn });
const FIVE_LINES = 'one\ntwo\nthree\nfour\nfive';
/** @param {Array<Record<string, any>>} toolCalls @param {Array<{ text: string, at: string | null }>} ownerTurns @param {Array<{ text: string, at: string | null, afterCall: number, afterTurn: number }>} replies @returns {import('./role-normalize.mjs').NormalizedSession} */
const mkReportSession = (toolCalls, ownerTurns, replies) => ({ ...mkSession(/** @type {any} */ (toolCalls), 'dispatcher'), ownerTurns, replies });
/** @param {string} text @param {number} afterCall @param {number} afterTurn */
const reply = (text, afterCall, afterTurn) => ({ text, at: null, afterCall, afterTurn });

test('D12 flags a long reply in a wake turn while a lead is outstanding', () => {
  const session = mkReportSession(
    [{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }, checkCall('msg_1 progress from term_a\nstill going', 2)],
    [HUMAN_TURN, WAKE_TURN],
    [reply(FIVE_LINES, 2, 2)],
  );
  const out = checkD12(session);
  assert.equal(out.length, 1);
  assert.equal(out[0].invariant, 'D12');
  assert.equal(out[0].evidence, 1);
});

test('D12 ignores narration followed by a tool call in the same turn but flags the same text as the turn-closing reply', () => {
  const start = { ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 };
  const narration = mkReportSession([start, checkCall('msg_1 progress from term_a\nx', 2), { ...bashCall('ls'), afterTurn: 2 }], [HUMAN_TURN, WAKE_TURN], [reply(FIVE_LINES, 2, 2)]);
  assert.deepEqual(checkD12(narration), []);
  const closing = mkReportSession([start, checkCall('msg_1 progress from term_a\nx', 2)], [HUMAN_TURN, WAKE_TURN], [reply(FIVE_LINES, 2, 2)]);
  assert.equal(checkD12(closing).length, 1);
});

test('D12 treats a PR-carrying worker_done as an owner decision, a worker_done without a PR reference as a push', () => {
  const starts = [{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }, { ...bashCall(LEAD_START('lbf-2')), afterTurn: 1 }];
  const withPr = mkReportSession([...starts, checkCall('msg_1 worker_done from term_a\nLBF-1 opened PR #42', 2)], [HUMAN_TURN, WAKE_TURN], [reply(FIVE_LINES, 3, 2)]);
  assert.deepEqual(checkD12(withPr), []);
  const noPr = mkReportSession([...starts, checkCall('msg_1 worker_done from term_a\nLBF-1 finished the unit', 2)], [HUMAN_TURN, WAKE_TURN], [reply(FIVE_LINES, 3, 2)]);
  assert.equal(checkD12(noPr).length, 1);
});

test('D12 passes at a batch settle, with an owner decision, for one-line acks, in human turns and with no start evidence', () => {
  const settle = mkReportSession(
    [{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }, checkCall('msg_1 worker_done from term_a\nLBF-1 merged', 2)],
    [HUMAN_TURN, WAKE_TURN],
    [reply(FIVE_LINES, 2, 2)],
  );
  assert.deepEqual(checkD12(settle), []);
  const partial = mkReportSession(
    [{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }, { ...bashCall(LEAD_START('lbf-2')), afterTurn: 1 }, checkCall('msg_1 worker_done from term_a\nLBF-1 merged', 2)],
    [HUMAN_TURN, WAKE_TURN],
    [reply(FIVE_LINES, 3, 2)],
  );
  assert.equal(checkD12(partial).length, 1);
  const asked = mkReportSession(
    [{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }, { ...bashCall('bank question ask --opt a --opt b --rec a "pick"'), afterTurn: 2 }],
    [HUMAN_TURN, WAKE_TURN],
    [reply(FIVE_LINES, 2, 2)],
  );
  assert.deepEqual(checkD12(asked), []);
  const oneLine = mkReportSession([{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }], [HUMAN_TURN, WAKE_TURN], [reply('ack', 1, 2)]);
  assert.deepEqual(checkD12(oneLine), []);
  const human = mkReportSession([{ ...bashCall(LEAD_START('lbf-1')), afterTurn: 1 }], [HUMAN_TURN], [reply(FIVE_LINES, 1, 1)]);
  assert.deepEqual(checkD12(human), []);
  assert.deepEqual(checkD12(mkReportSession([], [HUMAN_TURN, WAKE_TURN], [reply(FIVE_LINES, 0, 2)])), []);
  assert.deepEqual(checkD12({ ...human, role: 'lead' }), []);
});

test('D13 flags a report that repeats an unchanged item line from the previous report', () => {
  const first = 'Running\n1. LBF-1 Alpha - in review\n2. LBF-2 Beta - coding';
  const second = 'Running\n- **LBF-1** alpha - in   review\n- LBF-2 Beta - PR open';
  const out = checkD13(mkReportSession([], [HUMAN_TURN], [reply(first, 0, 1), reply(second, 0, 1)]));
  assert.equal(out.length, 1);
  assert.equal(out[0].invariant, 'D13');
  assert.match(out[0].detail, /lbf-1/);
});

test('D13 passes when item text changed, when unchanged items are folded, when Needs you items are relisted, and when the repeat is not in the previous report', () => {
  const first = 'Running\n1. LBF-1 Alpha - in review\n2. LBF-2 Beta - coding';
  const changed = 'Running\n- LBF-1 Alpha - merged\n- LBF-2 Beta - PR open';
  assert.deepEqual(checkD13(mkReportSession([], [HUMAN_TURN], [reply(first, 0, 1), reply(changed, 0, 1)])), []);
  const folded = 'Finished\n- LBF-3 Gamma - merged\n- LBF-4 Delta - merged\n2 unchanged';
  assert.deepEqual(checkD13(mkReportSession([], [HUMAN_TURN], [reply(first, 0, 1), reply(folded, 0, 1)])), []);
  const needs = 'Needs you\n1. LBF-1 Alpha - merge approval for PR 5\n2. LBF-2 Beta - confirm DEFAULT\nRunning\n- LBF-3 Gamma - coding';
  assert.deepEqual(checkD13(mkReportSession([], [HUMAN_TURN], [reply(needs, 0, 1), reply(needs.replace('coding', 'review'), 0, 1)])), []);
  const skip = 'Running\n- LBF-9 Other - x\n- LBF-8 Another - y';
  assert.deepEqual(checkD13(mkReportSession([], [HUMAN_TURN], [reply(first, 0, 1), reply(skip, 0, 1), reply(first, 0, 1)])), []);
});

const ASK_OUT = '#12 LBF-5 pick a path\n  A. one\n  B. two';
const askCall = { ...bashCall('bank question ask --opt a --opt b --rec a "pick"'), output: ASK_OUT, afterTurn: 1 };
const SHOW_Q = 'Needs you\n1. #12 [LBF-5] pick a path\n   A. one';

const OTHER_REPORT = 'Running\n- LBF-7 Alpha - coding\n- LBF-8 Beta - review';

test('D14 flags a report that drops a pending question shown in an earlier reply', () => {
  const out = checkD14(mkReportSession([askCall], [HUMAN_TURN, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply(OTHER_REPORT, 1, 2)]));
  assert.equal(out.length, 1);
  assert.equal(out[0].invariant, 'D14');
  assert.match(out[0].detail, /#12/);
});

test('D14 passes when the question is relisted, handled, or the later reply is not a report', () => {
  assert.deepEqual(checkD14(mkReportSession([askCall], [HUMAN_TURN, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply(SHOW_Q, 1, 2)])), []);
  assert.deepEqual(checkD14(mkReportSession([askCall], [HUMAN_TURN], [reply(SHOW_Q, 1, 1)])), []);
  const answered = mkReportSession([askCall], [HUMAN_TURN, { text: '12A', at: null }, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply(OTHER_REPORT, 1, 3)]);
  assert.deepEqual(checkD14(answered), []);
  const closed = mkReportSession([askCall, { ...bashCall('bank question withdraw 12'), afterTurn: 1 }], [HUMAN_TURN], [reply(SHOW_Q, 1, 1), reply(OTHER_REPORT, 2, 1)]);
  assert.deepEqual(checkD14(closed), []);
  const shortReply = mkReportSession([askCall], [HUMAN_TURN, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply('ack', 1, 2)]);
  assert.deepEqual(checkD14(shortReply), []);
  const neverShown = mkReportSession([askCall], [HUMAN_TURN], [reply(OTHER_REPORT, 1, 1)]);
  assert.deepEqual(checkD14(neverShown), []);
});

test('D14 counts a short or backticked relist as shown, ignores DATA., and ignores a PR number once the question is closed', () => {
  const plainRef = 'Needs you\n1. `#12` (pick a path)\n' + OTHER_REPORT;
  assert.deepEqual(checkD14(mkReportSession([askCall], [HUMAN_TURN, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply(plainRef, 1, 2)])), []);
  const optionRef = '- `#12` \u2014 pick a path? (A. one \u2605)\n' + OTHER_REPORT;
  assert.deepEqual(checkD14(mkReportSession([askCall], [HUMAN_TURN, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply(optionRef, 1, 2)])), []);
  const dataRef = '#12 see DATA. later\n' + OTHER_REPORT;
  const out = checkD14(mkReportSession([askCall], [HUMAN_TURN, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply(dataRef, 1, 2)]));
  assert.equal(out.length, 1);
  assert.equal(out[0].evidence, 0);
  const prNumber = mkReportSession([askCall], [HUMAN_TURN, { text: '12A', at: null }, WAKE_TURN], [reply(SHOW_Q, 1, 1), reply('merged PR `#12` [LBF-9]', 1, 3)]);
  assert.deepEqual(checkD14(prNumber), []);
});

test('report-shape invariants D12-D14 are registered under topic report and a clean session passes them', () => {
  for (const id of ['D12', 'D13', 'D14']) {
    const entry = DISPATCHER_CHECKS.find(c => c.id === id);
    assert.equal(entry?.topic, 'report');
  }
  const clean = mkReportSession([], [HUMAN_TURN], [reply('done', 0, 1)]);
  assert.deepEqual(checkDispatcherSession(clean), []);
});
