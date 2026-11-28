import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../infra/roots.mjs';
import { readActions } from '../entity/action-ledger.mjs';
import { writeRoleEntry } from '../entity/role-map.mjs';
import { linkText } from '../entity/backlog.mjs';

// Unrecorded events (tested via canonical payloads below):
// - claude PostToolUse Bash (orca orchestration worker-start, orca orchestration send --type worker_done, gh pr create)
// - agy PostToolUse run_command
// - opencode tool.execute.after shell

const BANK_BIN = join(ROOT, 'bin', 'bank.mjs');

function makeSandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'ledger-hook-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bank = join(root, 'bank');
  const proj = 'demo-proj';
  const repo = join(root, proj);
  const wt = join(root, 'wt');
  mkdirSync(join(bank, 'work', proj, 'backlog'), { recursive: true });
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
  writeFileSync(join(repo, 'README.md'), 'init\n');
  execFileSync('git', ['add', 'README.md'], { cwd: repo });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repo });
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'feat-ledger', wt], { cwd: repo });
  writeFileSync(join(bank, 'work', proj, 'backlog', 'feat-ledger.md'), '# Feat Ledger\n');
  writeFileSync(join(bank, 'work', proj, 'backlog', 'feat-ledger.claim'), linkText('feat-ledger', repo));
  const env = {
    ...process.env,
    MEMORY_BANK: bank,
    ORCA_TERMINAL_HANDLE: '',
    CLAUDECODE: '',
    CLAUDE_CODE_SESSION_ID: '',
    OPENCODE: '',
    OPENCODE_SESSION_ID: '',
    ANTIGRAVITY_AGENT: '',
    ANTIGRAVITY_CONVERSATION_ID: '',
  };
  return { root, bank, repo, wt, proj, env };
}

function runHook(cli, payload, { cwd, env }) {
  return spawnSync(process.execPath, [BANK_BIN, 'ledger-hook', '--cli', cli], {
    cwd,
    env,
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
  });
}

test('claude PostToolUse Agent and SubagentStop record dispatch, unit:done and review', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const r1 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'parent-cl-1',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { subagent_type: 'implementer', model: 'haiku', effort: 'low', prompt: 'do work' },
    tool_response: { agentId: 'child-cl-1', resolvedModel: 'role-fast', status: 'async_launched' },
  }, { cwd: wt, env });
  assert.equal(r1.status, 0);

  const r2 = runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-cl-1',
    cwd: wt,
    agent_id: 'child-cl-1',
    agent_type: 'implementer',
    last_assistant_message: 'Done.\nCOMMIT: abc1234\nTESTS: 5/5 pass',
  }, { cwd: wt, env });
  assert.equal(r2.status, 0);

  const r3 = runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-cl-1',
    cwd: wt,
    agent_id: 'child-rev-1',
    agent_type: 'reviewer',
    last_assistant_message: 'VERDICT: APPROVE\nREVIEWED: main..HEAD\n0 critical, 1 minor',
  }, { cwd: wt, env });
  assert.equal(r3.status, 0);

  const r4 = runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-cl-1',
    cwd: wt,
    agent_id: 'child-cl-2',
    agent_type: 'general-purpose',
    last_assistant_message: 'OK',
  }, { cwd: wt, env });
  assert.equal(r4.status, 0);

  const rows = readActions({ project: proj, bank });
  assert.equal(rows.length, 5);
  assert.equal(rows[0].action, 'dispatch');
  assert.equal(rows[0].cli, 'claude');
  assert.equal(rows[0].role, 'implementer');
  assert.equal(rows[0].item, 'feat-ledger');
  assert.deepEqual(rows[0].meta, {
    via: 'subagent',
    model: 'haiku',
    resolved_model: 'role-fast',
    effort: 'low',
    child_session: 'child-cl-1',
    dispatch_id: null,
  });

  assert.equal(rows[1].action, 'unit:done');
  assert.equal(rows[1].meta.commit, 'abc1234');
  assert.equal(rows[1].meta.tests, '5/5 pass');

  assert.equal(rows[2].action, 'unit:done');
  assert.equal(rows[3].action, 'review');
  assert.equal(rows[3].meta.verdict, 'APPROVE');
  assert.equal(rows[3].meta.range, 'main..HEAD');
  assert.deepEqual(rows[3].meta.findings, { critical: 0, minor: 1 });

  assert.equal(rows[4].action, 'unit:done');
  assert.equal(rows[4].meta.commit, null);
  assert.equal(rows[4].meta.tests, null);
});

test('orca worker-start, worker_done and gh pr create record dispatch, unit:done, review and pr:open', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const specFile = join(root, 'spec.md');
  writeFileSync(specFile, 'Read worker.md\nRead prompts/agents/reviewer.md and act as that role.\n');
  writeRoleEntry('term_rev_99', 'reviewer', { bank });

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-sess-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent antigravity --model gemini-4-hydrogen-medium --effort medium --worktree path:${wt} --spec-file ${specFile} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_abc123', terminal: 'term_rev_99' } }),
  }, { cwd: repo, env });
  assert.equal(start.status, 0);

  const done = runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: 'worker-agy-1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: 'orca orchestration send --from term_rev_99 --type worker_done --subject "Approve" --body "VERDICT: APPROVE\nREVIEWED: main..HEAD" --task-id task_1 --dispatch-id ctx_abc123 --outcome succeeded' },
    tool_response: '{"ok":true}',
  }, { cwd: wt, env });
  assert.equal(done.status, 0);

  const pr = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-sess-1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: 'gh pr create --title "feat: ledger" --body "ok"' },
    tool_response: 'https://github.com/org/repo/pull/777\n',
  }, { cwd: wt, env });
  assert.equal(pr.status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => r.action), ['dispatch', 'unit:done', 'review', 'pr:open']);
  assert.equal(rows[0].cli, 'agy');
  assert.equal(rows[0].actor, 'term_rev_99');
  assert.equal(rows[0].role, 'reviewer');
  assert.equal(rows[0].item, 'feat-ledger');
  assert.equal(rows[0].meta.dispatch_id, 'ctx_abc123');
  assert.equal(rows[1].meta.status, 'succeeded');
  assert.equal(rows[2].meta.verdict, 'APPROVE');
  assert.equal(rows[3].meta.pr, 777);
  assert.equal(rows[3].item, 'feat-ledger');
});

test('opencode subagent and agy child Stop work and invalid input fails open with exit 0', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const ocDisp = runHook('opencode', {
    hook_event_name: 'PostToolUse',
    session_id: 'ses_parent',
    cwd: wt,
    tool_name: 'Subagent',
    tool_input: { agent: 'general', description: 'probe', prompt: 'Read prompts/agents/implementer.md' },
    tool_response: { sessionID: 'ses_child', status: 'running' },
  }, { cwd: wt, env });
  assert.equal(ocDisp.status, 0);

  const agyStop = runHook('agy', {
    hook_event_name: 'Stop',
    session_id: 'agy-child-1',
    cwd: wt,
  }, { cwd: wt, env });
  assert.equal(agyStop.status, 0);

  const bad = runHook('claude', '{bad json', { cwd: wt, env });
  assert.equal(bad.status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.cli, r.action, r.role]), [
    ['opencode', 'dispatch', 'implementer'],
    ['agy', 'unit:done', '?'],
  ]);
});

test('recorded claude fixtures, command-position anchoring, target-project routing, agy self TypeName and opencode failed status', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const parentRepo = join(root, 'parent-proj');
  mkdirSync(parentRepo, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: parentRepo });

  const postAgent = JSON.parse(readFileSync(join(ROOT, 'adapters/claude/fixtures/PostToolUse-Agent.json'), 'utf8'));
  const subStop = JSON.parse(readFileSync(join(ROOT, 'adapters/claude/fixtures/SubagentStop.json'), 'utf8'));
  assert.equal(runHook('claude', { ...postAgent, cwd: wt }, { cwd: wt, env }).status, 0);
  assert.equal(runHook('claude', { ...subStop, cwd: wt }, { cwd: wt, env }).status, 0);

  // Substring in echo must not fire worker-start, worker_done, or gh pr create.
  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: "echo 'orca orchestration worker-start --agent claude' && printf 'gh pr create'" },
    tool_response: 'https://github.com/org/repo/pull/999',
  }, { cwd: wt, env }).status, 0);

  // Multiline Bash command splits on newline and matches worker-start on line 2.
  const mlSpec = join(root, 'ml-spec.md');
  writeFileSync(mlSpec, 'Read prompts/agents/researcher.md\n');
  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's-ml',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: `cd ${wt}\norca orchestration worker-start --agent claude --model haiku --worktree path:${wt} --spec-file ${mlSpec} --json` },
    tool_response: '{"result":{"dispatchId":"ctx_ml1","terminal":"term_ml1"}}',
  }, { cwd: wt, env }).status, 0);

  // worker-start from parentRepo writes into target worktree's project, not parentRepo.
  const specFile = join(root, 'impl-spec.md');
  writeFileSync(specFile, 'Read prompts/agents/implementer.md\n');
  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's-parent',
    cwd: parentRepo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent claude --model sonnet --effort high --worktree path:${wt} --spec-file ${specFile} --json` },
    tool_response: '{"result":{"dispatchId":"ctx_target1","terminal":"term_t1"}}',
  }, { cwd: parentRepo, env }).status, 0);
  assert.equal(readActions({ project: 'parent-proj', bank }).length, 0);

  // agy self TypeName resolves role from prompt.
  assert.equal(runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: 'agy-p1',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { type_name: 'self', model: 'flash', prompt: 'Read prompts/agents/reviewer.md' },
  }, { cwd: wt, env }).status, 0);

  // opencode failed subagent preserves status: failed.
  assert.equal(runHook('opencode', {
    hook_event_name: 'SubagentStop',
    session_id: 'oc-p1',
    cwd: wt,
    agent_id: 'oc-child-fail',
    agent_type: 'General',
    status: 'failed',
    last_assistant_message: 'error',
  }, { cwd: wt, env }).status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role, r.meta?.status ?? r.meta?.dispatch_id ?? r.meta?.child_session]), [
    ['dispatch', 'subagent', 'afdfceaf67920e601'],
    ['unit:done', 'subagent', 'stopped'],
    ['dispatch', 'researcher', 'ctx_ml1'],
    ['dispatch', 'implementer', 'ctx_target1'],
    ['dispatch', 'reviewer', null],
    ['unit:done', 'subagent', 'failed'],
  ]);
});
