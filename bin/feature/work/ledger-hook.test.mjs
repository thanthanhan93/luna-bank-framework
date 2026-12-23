import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../../testkit.mjs';
import { ROOT } from '../../infra/roots.mjs';
import { readActions } from '../../entity/action-ledger.mjs';
import { readRoleEntry, writeRoleEntry, readLaunchEntry } from '../../entity/role-map.mjs';
import { linkText } from '../../entity/backlog.mjs';
import { parseReportFields } from './ledger-hook.mjs';
import throughputMeasure from '../audit/measure/backlog-throughput-and-merge-time.mjs';

const BANK_BIN = join(ROOT, 'bin', 'bank.mjs');

/** @param {import('node:test').TestContext} t */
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

/** @param {string} cli @param {string | Record<string, unknown>} payload @param {{ cwd: string, env: NodeJS.ProcessEnv }} opts */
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
    last_assistant_message: 'Done.\nCOMMIT: abc1234\nTESTS: pass',
  }, { cwd: wt, env });
  assert.equal(r2.status, 0);

  const r3 = runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-cl-1',
    cwd: wt,
    agent_id: 'child-rev-1',
    agent_type: 'reviewer',
    last_assistant_message: 'VERDICT: APPROVE\nREVIEWED: 1234567..abcdef0\n- [high] missing guard - a.mjs:1 - add check\n- [low] bold label - a.mjs:2 - strip stars',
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
  assert.equal(rows[1].meta.tests, 'pass');

  assert.equal(rows[2].action, 'unit:done');
  assert.equal(rows[3].action, 'review');
  assert.equal(rows[3].meta.verdict, 'APPROVE');
  assert.equal(rows[3].meta.range, '1234567..abcdef0');
  assert.deepEqual(rows[3].meta.findings, { high: 1, low: 1 });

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
    tool_input: { command: 'orca orchestration send --from term_rev_99 --type worker_done --subject "Approve" --body "VERDICT: APPROVE\nREVIEWED: 1234567..abcdef0" --task-id task_1 --dispatch-id ctx_abc123 --outcome succeeded' },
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
    tool_name: 'Agent',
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
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const parentRepo = join(root, 'parent-proj');
  mkdirSync(parentRepo, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: parentRepo });

  const postAgent = JSON.parse(readFileSync(join(ROOT, 'adapters/claude/fixtures/PostToolUse-Agent.json'), 'utf8'));
  const subStop = JSON.parse(readFileSync(join(ROOT, 'adapters/claude/fixtures/SubagentStop.json'), 'utf8'));
  assert.equal(runHook('claude', { ...postAgent, cwd: wt }, { cwd: wt, env }).status, 0);
  assert.equal(runHook('claude', { ...subStop, cwd: wt }, { cwd: wt, env }).status, 0);

  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 's1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: "echo 'orca orchestration worker-start --agent claude' && printf 'gh pr create'" },
    tool_response: 'https://github.com/org/repo/pull/999',
  }, { cwd: wt, env }).status, 0);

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

  assert.equal(runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: 'agy-p1',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { type_name: 'self', model: 'flash', prompt: 'Read prompts/agents/reviewer.md' },
  }, { cwd: wt, env }).status, 0);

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
  const metrics = throughputMeasure.compute({}, { forever: { 'action-ledger': rows } });
  const dispatchMetric = metrics.find(m => m.suffix === 'dispatch');
  assert.ok(dispatchMetric);
  assert.equal(dispatchMetric.value, 2);
});

test('ignores worker-start --help, heredoc bodies, and failed or --dry-run gh pr create', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const cmds = [
    { command: 'orca orchestration worker-start --help', response: 'Usage: orca orchestration worker-start [options]' },
    { command: "cat <<'EOF' > /tmp/spec.md\norca orchestration worker-start --agent claude\norca orchestration send --type worker_done --from term_1 --body 'COMMIT: abc1234'\ngh pr create --title x\nEOF", response: '' },
    { command: 'gh pr create --title "feat: x" --body "y"', response: 'GraphQL: pull request already exists' },
    { command: 'gh pr create --dry-run --title "feat: x" --body "PR #123"', response: 'Would create PR #123' },
  ];
  for (const c of cmds) {
    const r = runHook('claude', {
      hook_event_name: 'PostToolUse',
      session_id: 's-ignore',
      cwd: wt,
      tool_name: 'Bash',
      tool_input: { command: c.command },
      tool_response: c.response,
    }, { cwd: wt, env });
    assert.equal(r.status, 0);
  }
  assert.equal(readActions({ project: proj, bank }).length, 0);
});

test('worker_done reads --body-file, handles literal \\n, falls back to ORCA_TERMINAL_HANDLE role-map, and skips review for non-reviewers', (t) => {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  writeRoleEntry('term_rev_env', 'reviewer', { bank });
  writeRoleEntry('term_lead_1', 'lead', { bank });
  const bodyFile = join(root, 'done-body.txt');
  writeFileSync(bodyFile, 'COMMIT: deadbeef\nTESTS: pass\n');

  const r1 = runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: 'w-rev-1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: {
      command: 'orca orchestration send --type worker_done --subject "Done" --body "VERDICT: APPROVE\\nREVIEWED: 1234567..abcdef0\\n- [high] bug 1\\n- [medium] bug 2\\n- [high] bug 3" --task-id t1 --dispatch-id ctx_1 --outcome succeeded',
    },
    tool_response: '{"ok":true}',
  }, { cwd: wt, env: { ...env, ORCA_TERMINAL_HANDLE: 'term_rev_env' } });
  assert.equal(r1.status, 0);

  const r2 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'w-lead-1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: {
      command: `orca orchestration send --from term_lead_1 --type worker_done --subject "VERDICT: APPROVE" --body-file ${bodyFile} --task-id t2 --dispatch-id ctx_2 --outcome succeeded`,
    },
    tool_response: '{"ok":true}',
  }, { cwd: wt, env });
  assert.equal(r2.status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role]), [
    ['unit:done', 'reviewer'],
    ['review', 'reviewer'],
    ['unit:done', 'lead'],
  ]);
  assert.equal(rows[1].meta.verdict, 'APPROVE');
  assert.equal(rows[1].meta.range, '1234567..abcdef0');
  assert.deepEqual(rows[1].meta.findings, { high: 2, medium: 1 });
  assert.equal(rows[2].meta.commit, 'deadbeef');
  assert.equal(rows[2].meta.tests, 'pass');
});

test('verdict normalization maps aliases, handles bold **VERDICT:**, and stores null + verdict_raw for unknown values', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const cases = [
    { msg: '**VERDICT:** APPROVE\nREVIEWED: 1111111..2222222', verdict: 'APPROVE', raw: undefined },
    { msg: 'VERDICT: REQUEST_CHANGES\nREVIEWED: 1111111..2222222', verdict: 'CHANGES', raw: undefined },
    { msg: 'VERDICT: PASS\nREVIEWED: 1111111..2222222', verdict: 'APPROVE', raw: undefined },
    { msg: 'VERDICT: ISSUES\nREVIEWED: 1111111..2222222', verdict: 'CHANGES', raw: undefined },
    { msg: 'VERDICT: APPROVE.\nREVIEWED: 1111111..2222222', verdict: 'APPROVE', raw: undefined },
    { msg: 'VERDICT: BLOCKED\nREVIEWED: 1111111..2222222', verdict: null, raw: 'BLOCKED' },
    { msg: 'VERDICT: LGTM\nREVIEWED: 1111111..2222222', verdict: null, raw: 'LGTM' },
  ];
  for (const c of cases) {
    const r = runHook('claude', {
      hook_event_name: 'SubagentStop',
      session_id: 'parent-v',
      cwd: wt,
      agent_id: `rev-v-${cases.indexOf(c)}`,
      agent_type: 'reviewer',
      last_assistant_message: c.msg,
    }, { cwd: wt, env });
    assert.equal(r.status, 0);
  }
  const reviews = readActions({ project: proj, bank }).filter(r => r.action === 'review');
  assert.equal(reviews.length, cases.length);
  for (let i = 0; i < cases.length; i++) {
    assert.equal(reviews[i].meta.verdict, cases[i].verdict);
    assert.equal(reviews[i].meta.verdict_raw, cases[i].raw);
  }
});

test('orca worker-start registers role-map from spec, falls back to worker-show when terminal omitted, and falls back to ? when the task spec is unreachable', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const specLead = join(root, 'lead-spec.md');
  writeFileSync(specLead, 'Read prompts/commands/lead/SKILL.md and act as that role.\n');

  const r1 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-reg-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent antigravity --worktree path:${wt} --spec "Read prompts/agents/implementer.md" --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_reg1', terminal: 'term_reg_impl' } }),
  }, { cwd: repo, env });
  assert.equal(r1.status, 0);
  const implEntry = readRoleEntry('term_reg_impl', bank);
  assert.equal(implEntry?.role, 'implementer');
  assert.equal(implEntry?.mode, 'worker');

  const binDir = join(root, 'fake-bin');
  mkdirSync(binDir, { recursive: true });
  const fakeOrca = join(binDir, 'orca');
  writeFileSync(fakeOrca, `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$3" = "--dispatch" ] && [ "$4" = "ctx_reg2" ]; then
  printf '{"ok":true,"result":{"dispatchId":"ctx_reg2","terminal":"term_reg_lead"}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const r2 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-reg-2',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent claude --worktree path:${wt} --spec-file ${specLead} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_reg2' } }),
  }, { cwd: repo, env: { ...env, PATH: `${binDir}:${/** @type {NodeJS.ProcessEnv} */ (env).PATH || ''}` } });
  assert.equal(r2.status, 0);
  const leadEntry = readRoleEntry('term_reg_lead', bank);
  assert.equal(leadEntry?.role, 'lead');
  assert.equal(leadEntry?.mode, 'main');

  const r3 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-reg-3',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --run run_r --task task_123 --retry-of ctx_old --agent opencode --worktree path:${wt} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_reg3', terminal: 'term_reg_task' } }),
  }, { cwd: repo, env: { ...env, PATH: '/usr/bin:/bin' } });
  assert.equal(r3.status, 0);
  assert.equal(readRoleEntry('term_reg_task', bank), null);

  const r4 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-reg-4',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --worktree path:${wt} --spec "Read prompts/agents/not-a-role.md" --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_reg4', terminal: 'term_reg_unknown' } }),
  }, { cwd: repo, env });
  assert.equal(r4.status, 0);
  assert.equal(readRoleEntry('term_reg_unknown', bank), null);

  const r5 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-reg-5',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent claude --worktree path:${wt} --spec "Read /abs/worker.md before anything else.\n/lead feat-ledger" --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_reg5', terminal: 'term_reg_lead_slash' } }),
  }, { cwd: repo, env });
  assert.equal(r5.status, 0);
  const leadSlashEntry = readRoleEntry('term_reg_lead_slash', bank);
  assert.equal(leadSlashEntry?.role, 'lead');
  assert.equal(leadSlashEntry?.mode, 'main');

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.meta?.dispatch_id, r.role, r.actor ?? null]), [
    ['ctx_reg1', 'implementer', 'term_reg_impl'],
    ['ctx_reg2', 'lead', 'term_reg_lead'],
    ['ctx_reg3', '?', 'term_reg_task'],
    ['ctx_reg4', '?', 'term_reg_unknown'],
    ['ctx_reg5', 'lead', 'term_reg_lead_slash'],
  ]);
});

test('orca worker-start with --task --retry-of reads the task spec via orca and records role at depth 1 and depth 2', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const binDir = join(root, 'fake-bin-retry');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$3" = "--dispatch" ] && [ "$4" = "ctx_lead_retry" ]; then
  printf '{"ok":true,"result":{"dispatchId":"ctx_lead_retry","taskId":"task_retry_lead","runId":"run_retry","terminal":"term_retry_lead"}}\\n'
  exit 0
fi
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$3" = "--dispatch" ] && [ "$4" = "ctx_child_retry" ]; then
  printf '{"ok":true,"result":{"dispatchId":"ctx_child_retry","taskId":"task_retry_child","runId":"run_retry","terminal":"term_retry_child"}}\\n'
  exit 0
fi
if [ "$1" = "orchestration" ] && [ "$2" = "task-list" ] && [ "$3" = "--run" ] && [ "$4" = "run_retry" ]; then
  printf '{"ok":true,"result":{"runId":"run_retry","tasks":[{"id":"task_retry_lead","dispatch_id":"ctx_lead_retry","assignee_handle":"term_retry_lead","spec":"Read worker.md before anything else.\\\\nRead prompts/commands/lead/SKILL.md and follow it.\\\\n/lead feat-ledger"},{"id":"task_retry_child","dispatch_id":"ctx_child_retry","assignee_handle":"term_retry_child","spec":"Read worker.md before anything else.\\\\nRead prompts/agents/implementer.md and act as that role."}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const retryEnv = { ...env, PATH: `${binDir}:${/** @type {NodeJS.ProcessEnv} */ (env).PATH || ''}` };
  /** @param {string} task @param {string} retryOf @param {string} dispatchId */
  const start = (task, retryOf, dispatchId) => runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-retry-role',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --run run_retry --task ${task} --retry-of ${retryOf} --agent opencode --worktree path:${wt} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId, terminal: dispatchId === 'ctx_lead_retry' ? 'term_retry_lead' : 'term_retry_child' } }),
  }, { cwd: repo, env: retryEnv });

  const r1 = start('task_retry_lead', 'ctx_lead_orig', 'ctx_lead_retry');
  assert.equal(r1.status, 0);
  const r2 = start('task_retry_child', 'ctx_child_orig', 'ctx_child_retry');
  assert.equal(r2.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.deepEqual(rows.map(r => [r.meta?.dispatch_id, r.role, r.cli]), [
    ['ctx_lead_retry', 'lead', 'opencode'],
    ['ctx_child_retry', 'implementer', 'opencode'],
  ]);
  assert.equal(readRoleEntry('term_retry_lead', bank)?.role, 'lead');
  assert.equal(readRoleEntry('term_retry_child', bank)?.role, 'implementer');
});
test('orca worker-start with --spec-file - heredoc and piped heredoc resolves role and registers role-map', (t) => {
  const { bank, repo, wt, proj, env } = makeSandbox(t);

  const r1 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-hd-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: {
      command: `orca orchestration worker-start --agent antigravity --worktree path:${wt} --spec-file - --json <<'EOF'\nRead worker.md before anything else.\nRead prompts/agents/reviewer.md and act as that role.\nEOF`,
    },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_hd1', terminal: 'term_hd_rev' } }),
  }, { cwd: repo, env });
  assert.equal(r1.status, 0);
  const revEntry = readRoleEntry('term_hd_rev', bank);
  assert.equal(revEntry?.role, 'reviewer');
  assert.equal(revEntry?.mode, 'worker');

  const r2 = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-hd-2',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: {
      command: `cat <<'EOF' | orca orchestration worker-start --agent claude --worktree path:${wt} --spec-file - --json\nRead prompts/agents/implementer.md and act as that role.\nEOF`,
    },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_hd2', terminal: 'term_hd_impl' } }),
  }, { cwd: repo, env });
  assert.equal(r2.status, 0);
  const implEntry = readRoleEntry('term_hd_impl', bank);
  assert.equal(implEntry?.role, 'implementer');
  assert.equal(implEntry?.mode, 'worker');

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.meta?.dispatch_id, r.role, r.actor ?? null]), [
    ['ctx_hd1', 'reviewer', 'term_hd_rev'],
    ['ctx_hd2', 'implementer', 'term_hd_impl'],
  ]);
});

test('orca worker-start records the first role marker of the spec: a reviewer spec naming prompts/commands/lead/SKILL.md is a reviewer', (t) => {
  const { bank, repo, wt, proj, env } = makeSandbox(t);
  const r = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-rev-lead-mention',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: {
      command: `orca orchestration worker-start --agent claude --worktree path:${wt} --spec "Read prompts/agents/reviewer.md and act as that role.\nDo not touch prompts/commands/lead/SKILL.md." --json`,
    },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_rev_mention', terminal: 'term_rev_mention' } }),
  }, { cwd: repo, env });
  assert.equal(r.status, 0);
  const entry = readRoleEntry('term_rev_mention', bank);
  assert.equal(entry?.role, 'reviewer');
  const rows = readActions({ project: proj, bank });
  assert.equal(rows.at(-1)?.role, 'reviewer');
});

test('orca worker-start in a for-loop with unresolved variable --spec-file recovers role via orca fallback and writes role-map', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const binDir = join(root, 'fake-orca-loop');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$3" = "--dispatch" ] && [ "$4" = "ctx_loop1" ]; then
  printf '{"ok":true,"result":{"dispatchId":"ctx_loop1","taskId":"task_loop1","runId":"run_loop1","terminal":"term_loop_1"}}\\n'
  exit 0
fi
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$3" = "--dispatch" ] && [ "$4" = "ctx_loop2" ]; then
  printf '{"ok":true,"result":{"dispatchId":"ctx_loop2","taskId":"task_loop2","runId":"run_loop1","terminal":"term_loop_2"}}\\n'
  exit 0
fi
if [ "$1" = "orchestration" ] && [ "$2" = "task-list" ] && [ "$3" = "--run" ] && [ "$4" = "run_loop1" ]; then
  printf '{"ok":true,"result":{"runId":"run_loop1","tasks":[{"id":"task_loop1","dispatch_id":"ctx_loop1","assignee_handle":"term_loop_1","spec":"Read worker.md\\\\nRead prompts/agents/researcher.md and act as that role."},{"id":"task_loop2","dispatch_id":"ctx_loop2","assignee_handle":"term_loop_2","spec":"Read worker.md\\\\nRead prompts/agents/implementer.md and act as that role."}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });

  const r = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-loop-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: {
      command: `for b in global-00 global-01; do orca orchestration worker-start --agent claude --worktree path:${wt} --spec-file /tmp/kaudit/spec-$b.md --json; done`,
    },
    tool_response: [
      JSON.stringify({ ok: true, result: { dispatchId: 'ctx_loop1', terminal: 'term_loop_1' } }),
      JSON.stringify({ ok: true, result: { dispatchId: 'ctx_loop2', terminal: 'term_loop_2' } }),
    ].join('\n'),
  }, { cwd: repo, env: { ...env, PATH: `${binDir}:${/** @type {NodeJS.ProcessEnv} */ (env).PATH || ''}` } });
  assert.equal(r.status, 0);

  const e1 = readRoleEntry('term_loop_1', bank);
  assert.equal(e1?.role, 'researcher');
  assert.equal(e1?.mode, 'worker');

  const e2 = readRoleEntry('term_loop_2', bank);
  assert.equal(e2?.role, 'implementer');
  assert.equal(e2?.mode, 'worker');

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(row => [row.meta?.dispatch_id, row.role, row.actor ?? null]), [
    ['ctx_loop1', 'researcher', 'term_loop_1'],
    ['ctx_loop2', 'implementer', 'term_loop_2'],
  ]);
});

test('orca worker-start on an unclaimed branch takes the item from a single open item id named in the spec', (t) => {
  const { bank, repo, proj, env } = makeSandbox(t);
  const plain = join(repo, '..', 'wt-plain');
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'scratch', plain], { cwd: repo });
  writeFileSync(join(bank, 'work', proj, 'backlog', 'other-item.md'), '# Other\n');
  /** @param {string} spec @param {string} dispatchId */
  const start = (spec, dispatchId) => runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-item',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent antigravity --worktree path:${plain} --spec "${spec}" --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId, terminal: `term_${dispatchId}` } }),
  }, { cwd: repo, env });
  start('Read prompts/agents/implementer.md. Work on feat-ledger.', 'ctx_one');
  start('Read prompts/agents/implementer.md. Work on feat-ledger and other-item.', 'ctx_two');
  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.find(r => r.meta?.dispatch_id === 'ctx_one')?.item, 'feat-ledger');
  assert.equal(rows.find(r => r.meta?.dispatch_id === 'ctx_two')?.item, '');
});

test('orca worker-start takes the item from the dispatcher branch and from a backlog path or recovered spec', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const plain = join(root, 'wt-plain2');
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'scratch2', plain], { cwd: repo });
  /** @param {string} cwd @param {string} flags @param {string} dispatchId @param {NodeJS.ProcessEnv} [runEnv] */
  const start = (cwd, flags, dispatchId, runEnv = env) => runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-item2',
    cwd,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent antigravity --worktree path:${plain} ${flags} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId, terminal: `term_${dispatchId}` } }),
  }, { cwd, env: runEnv });
  start(wt, '--spec "Read prompts/agents/implementer.md."', 'ctx_cwd');
  start(repo, '--spec "Read prompts/agents/implementer.md. See work/demo-proj/backlog/feat-ledger.md"', 'ctx_path');
  const binDir = join(root, 'fake-bin2');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$2" = "worker-show" ]; then
  printf '{"ok":true,"result":{"dispatchId":"ctx_rec","terminal":"term_rec","spec":"Read prompts/agents/implementer.md. Item feat-ledger."}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  start(repo, '--spec-file "$f"', 'ctx_rec', { ...env, PATH: `${binDir}:${process.env.PATH}` });
  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.find(r => r.meta?.dispatch_id === 'ctx_cwd')?.item, 'feat-ledger');
  assert.equal(rows.find(r => r.meta?.dispatch_id === 'ctx_path')?.item, 'feat-ledger');
  assert.equal(rows.find(r => r.meta?.dispatch_id === 'ctx_rec')?.item, 'feat-ledger');
});

test('orca worker-start with filtered output recovers dispatch_id from worker-list and writes the dispatch row', (t) => {
  const { root, bank, repo, wt, proj, env } = makeSandbox(t);
  const binDir = join(root, 'fake-bin-recover');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-list" ]; then
  printf '{"ok":true,"result":{"workers":[{"dispatchId":"ctx_other","state":"ready","workspace":"w::/elsewhere"},{"dispatchId":"ctx_new","state":"ready","terminal":"term_new_1","workspace":"w::${wt}"},{"dispatchId":"ctx_old","state":"succeeded","workspace":"w::${wt}"}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const r = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-recover-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent claude --model sonnet --worktree path:${wt} --spec "Read prompts/agents/implementer.md" --json | grep -c xyz` },
    tool_response: '0',
  }, { cwd: repo, env: { ...env, PATH: `${binDir}:${process.env.PATH}` } });
  assert.equal(r.status, 0);
  const rows = readActions({ project: proj, bank }).filter(x => x.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].meta.dispatch_id, 'ctx_new');
  assert.equal(rows[0].meta.target_cli, 'claude');
});

test('orca worker-start with --worktree current and filtered output recovers dispatch_id from worker-list', (t) => {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const binDir = join(root, 'fake-bin-recover-current');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-list" ]; then
  printf '{"ok":true,"result":{"workers":[{"dispatchId":"ctx_other","state":"ready","workspace":"w::/elsewhere"},{"dispatchId":"ctx_cur_1","state":"ready","terminal":"term_cur_1","workspace":"w::${wt}"}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const r = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-recover-current-1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: 'orca orchestration worker-start --agent claude --model sonnet --worktree current --spec "Read prompts/agents/implementer.md" --json | grep -c xyz' },
    tool_response: '0',
  }, { cwd: wt, env: { ...env, PATH: `${binDir}:${process.env.PATH}` } });
  assert.equal(r.status, 0);
  const rows = readActions({ project: proj, bank }).filter(x => x.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].meta.dispatch_id, 'ctx_cur_1');
  assert.equal(rows[0].actor, 'term_cur_1');
  assert.equal(rows[0].branch, 'feat-ledger');
  assert.equal(rows[0].item, 'feat-ledger');
  assert.equal(rows[0].role, 'implementer');
  assert.equal(readRoleEntry('term_cur_1', bank)?.role, 'implementer');
});

test('orca worker-start with --worktree current resolves to cwd even when a current subdirectory exists', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const nested = join(wt, 'current');
  mkdirSync(nested, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'nested-branch'], { cwd: nested });
  const r = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-current-direct-1',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: 'orca orchestration worker-start --agent claude --model sonnet --worktree current --spec "Read prompts/agents/reviewer.md" --json' },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_cur_direct', terminal: 'term_cur_2' } }),
  }, { cwd: wt, env });
  assert.equal(r.status, 0);
  const rows = readActions({ project: proj, bank }).filter(x => x.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].meta.dispatch_id, 'ctx_cur_direct');
  assert.equal(rows[0].branch, 'feat-ledger');
  assert.equal(rows[0].item, 'feat-ledger');
  assert.equal(rows[0].role, 'reviewer');
  assert.equal(readRoleEntry('term_cur_2', bank)?.role, 'reviewer');
});

test('claude SubagentStart records dispatch, PostToolUse appends enriched dispatch, and SubagentStop inherits enriched role and item', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  assert.equal(runHook('claude', {
    hook_event_name: 'SubagentStart',
    session_id: 'parent-ss-1',
    cwd: wt,
    agent_id: 'child-ss-1',
    agent_type: 'general-purpose',
  }, { cwd: wt, env }).status, 0);

  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'parent-ss-1',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { subagent_type: 'general-purpose', model: 'sonnet', effort: 'high', prompt: 'Read prompts/agents/implementer.md' },
    tool_response: { agentId: 'child-ss-1', resolvedModel: 'claude-sonnet-4-6', status: 'completed' },
  }, { cwd: wt, env }).status, 0);

  execFileSync('git', ['checkout', '-q', '-b', 'unclaimed-branch'], { cwd: wt });
  assert.equal(runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-ss-1',
    cwd: wt,
    agent_id: 'child-ss-1',
    agent_type: 'general-purpose',
    last_assistant_message: 'Done.\nCOMMIT: abc1234\nTESTS: pass',
  }, { cwd: wt, env }).status, 0);

  const rows = readActions({ project: proj, bank });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].action, 'dispatch');
  assert.equal(rows[0].role, 'subagent');
  assert.equal(rows[0].meta.model, null);
  assert.equal(rows[0].meta.child_session, 'child-ss-1');

  assert.equal(rows[1].action, 'dispatch');
  assert.equal(rows[1].session, 'parent-ss-1');
  assert.equal(rows[1].role, 'implementer');
  assert.equal(rows[1].item, 'feat-ledger');
  assert.equal(rows[1].meta.child_session, 'child-ss-1');
  assert.equal(rows[1].meta.model, 'sonnet');
  assert.equal(rows[1].meta.resolved_model, 'claude-sonnet-4-6');
  assert.equal(rows[1].meta.effort, 'high');

  assert.equal(rows[2].action, 'unit:done');
  assert.equal(rows[2].session, 'parent-ss-1');
  assert.equal(rows[2].role, 'implementer');
  assert.equal(rows[2].item, 'feat-ledger');
  assert.equal(rows[2].meta.child_session, 'child-ss-1');
  assert.equal(rows[2].meta.status, 'stopped');
});

test('matchSubagentDispatch legacy fallback ignores child_session dispatches and ? actors', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'parent-conc-1',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { subagent_type: 'implementer', model: 'sonnet', prompt: 'do work' },
    tool_response: { agentId: 'child-with-id', status: 'async_launched' },
  }, { cwd: wt, env: { ...env, ORCA_TERMINAL_HANDLE: 'term_conc_1' } }).status, 0);

  assert.equal(runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-conc-1',
    cwd: wt,
    agent_id: '',
    agent_type: '',
    last_assistant_message: 'Done',
  }, { cwd: wt, env: { ...env, ORCA_TERMINAL_HANDLE: 'term_conc_1' } }).status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => r.action), ['dispatch']);
});

test('matchSubagentDispatch matches null child_session by parent session when actor is ? and does not cross-match other sessions', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  assert.equal(runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: 'parent-sess-a',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { type_name: 'self', prompt: 'Read prompts/agents/reviewer.md and act as that role.' },
  }, { cwd: wt, env }).status, 0);

  assert.equal(runHook('agy', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-sess-other',
    cwd: wt,
    agent_id: 'child-other',
    agent_type: 'self',
    last_assistant_message: 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222',
  }, { cwd: wt, env }).status, 0);

  assert.equal(runHook('agy', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-sess-a',
    cwd: wt,
    agent_id: 'child-a',
    agent_type: 'self',
    last_assistant_message: 'VERDICT: APPROVE (all checks passed)\nREVIEWED: 1111111..2222222',
  }, { cwd: wt, env }).status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role, r.meta?.child_session, r.meta?.verdict ?? null]), [
    ['dispatch', 'reviewer', null, null],
    ['unit:done', 'subagent', 'child-other', null],
    ['unit:done', 'reviewer', 'child-a', null],
    ['review', 'reviewer', 'child-a', 'APPROVE'],
  ]);
});

test('claude SubagentStop of an internal fork (no agent_type, no dispatch row) writes no unit:done; built-in agent types store the generic subagent role', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  assert.equal(runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-fork-1',
    cwd: wt,
    agent_id: 'afork0000000001',
    last_assistant_message: 'summary',
  }, { cwd: wt, env }).status, 0);
  for (const [id, type] of [['abuilt1', 'Explore'], ['abuilt2', 'statusline-setup'], ['abuilt3', 'fork']]) {
    assert.equal(runHook('claude', { hook_event_name: 'SubagentStart', session_id: 'parent-fork-1', cwd: wt, agent_id: id, agent_type: type }, { cwd: wt, env }).status, 0);
    assert.equal(runHook('claude', { hook_event_name: 'SubagentStop', session_id: 'parent-fork-1', cwd: wt, agent_id: id, agent_type: type, last_assistant_message: 'ok' }, { cwd: wt, env }).status, 0);
  }
  assert.equal(runHook('agy', { hook_event_name: 'Stop', session_id: 'agy-child-2', cwd: wt }, { cwd: wt, env }).status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.cli, r.action, r.role, r.meta?.child_session]), [
    ['claude', 'dispatch', 'subagent', 'abuilt1'],
    ['claude', 'unit:done', 'subagent', 'abuilt1'],
    ['claude', 'dispatch', 'subagent', 'abuilt2'],
    ['claude', 'unit:done', 'subagent', 'abuilt2'],
    ['claude', 'dispatch', 'subagent', 'abuilt3'],
    ['claude', 'unit:done', 'subagent', 'abuilt3'],
    ['agy', 'unit:done', '?', 'agy-child-2'],
  ]);
});

test('PreToolUse Bash writes spawning marker only for real orca orchestration worker-start', (t) => {
  const { bank, wt, env } = makeSandbox(t);
  const marker = join(bank, '.cache', 'role-map-spawning');

  const ignored = [
    { tool_name: 'Agent', tool_input: { prompt: 'orca orchestration worker-start' } },
    { tool_name: 'Bash', tool_input: { command: 'ls -la' } },
    { tool_name: 'Bash', tool_input: { command: 'orca orchestration worker-start --help' } },
    { tool_name: 'Bash', tool_input: { command: 'orca orchestration worker-start --dry-run --agent claude --worktree current' } },
  ];
  for (const ev of ignored) {
    assert.equal(runHook('claude', { hook_event_name: 'PreToolUse', session_id: 'pre-ign', cwd: wt, ...ev }, { cwd: wt, env }).status, 0);
    assert.equal(existsSync(marker), false, `should not write marker for ${JSON.stringify(ev)}`);
  }

  const r = runHook('claude', {
    hook_event_name: 'PreToolUse',
    session_id: 'pre-ws',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: { command: 'FOO=1 orca orchestration worker-start --agent claude --worktree current --spec "Read prompts/agents/implementer.md"' },
  }, { cwd: wt, env });
  assert.equal(r.status, 0);
  assert.equal(existsSync(marker), true);
  assert.ok(Number.isFinite(Date.parse(readFileSync(marker, 'utf8').trim())));
});

test('G4: worker-start attributes item from backlog key on unclaimed branch, worker_done recovers role/item without role-map, and subagent attributes item from prompt', (t) => {
  const { root, bank, repo, proj, env } = makeSandbox(t);
  writeFileSync(join(bank, 'work', proj, 'backlog', 'lbf-137-g4-ledger-role-attribution.md'), '# LBF-137\n');

  const binDir = join(root, 'fake-bin');
  mkdirSync(binDir, { recursive: true });
  const orcaStub = join(binDir, 'orca');
  writeFileSync(orcaStub, `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ]; then
  printf '{"ok":true,"result":{"terminal":"term_missing_rm","spec":"Read prompts/agents/reviewer.md\\\\nReview LBF-137"}}'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const stubEnv = { ...env, PATH: `${binDir}:${process.env.PATH || ''}` };

  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'lead-main-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent agy --worktree current --spec "Read prompts/agents/implementer.md\\nImplement LBF-137" --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_key_1', terminal: 'term_key_1' } }),
  }, { cwd: repo, env: stubEnv }).status, 0);

  assert.equal(readRoleEntry('term_key_1', bank)?.item, 'lbf-137-g4-ledger-role-attribution');

  assert.equal(runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: 'impl-key-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration send --from term_key_1 --type worker_done --subject "Done" --body "COMMIT: deadbeef\\nTESTS: pass" --dispatch-id ctx_key_1 --outcome succeeded` },
    tool_response: '{}',
  }, { cwd: repo, env: { ...stubEnv, ORCA_TERMINAL_HANDLE: 'term_key_1' } }).status, 0);

  assert.equal(runHook('opencode', {
    hook_event_name: 'PostToolUse',
    session_id: 'rev-missing-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration send --from term_missing_rm --type worker_done --subject "Review" --body "VERDICT: APPROVE\\nREVIEWED: a..b" --dispatch-id ctx_missing_rm --outcome succeeded` },
    tool_response: '{}',
  }, { cwd: repo, env: stubEnv }).status, 0);

  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'lead-main-1',
    cwd: repo,
    tool_name: 'Agent',
    tool_input: { subagent_type: 'researcher', prompt: 'Investigate LBF-137' },
    tool_response: { agentId: 'sub-item-1', status: 'async_launched' },
  }, { cwd: repo, env: stubEnv }).status, 0);

  assert.equal(runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'lead-main-1',
    cwd: repo,
    agent_id: 'sub-item-1',
    last_assistant_message: 'Found it.',
  }, { cwd: repo, env: stubEnv }).status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role, r.item]), [
    ['dispatch', 'implementer', 'lbf-137-g4-ledger-role-attribution'],
    ['unit:done', 'implementer', 'lbf-137-g4-ledger-role-attribution'],
    ['unit:done', 'reviewer', 'lbf-137-g4-ledger-role-attribution'],
    ['review', 'reviewer', 'lbf-137-g4-ledger-role-attribution'],
    ['dispatch', 'researcher', 'lbf-137-g4-ledger-role-attribution'],
    ['unit:done', 'researcher', 'lbf-137-g4-ledger-role-attribution'],
  ]);
});

test('parseReportFields and review rows count findings_by_kind including other while keeping per-severity counts', (t) => {
  const body = [
    'VERDICT: CHANGES',
    'REVIEWED: 1111111..2222222',
    '- [high][spec] missed goal - a.mjs:1 - fix',
    '- [high][SILENT-FAILURE] swallowed error - a.mjs:2 - throw',
    '- [medium][unknown-kind] weird tag - a.mjs:3 - fix',
    '- [low] no kind tag - a.mjs:4 - fix',
    '- [nit][docs] typo - a.mjs:5 - fix',
  ].join('\n');

  const parsed = parseReportFields(body);
  assert.deepEqual(parsed.findings, { high: 2, medium: 1, low: 1, nit: 1 });
  assert.deepEqual(parsed.findings_by_kind, { spec: 1, 'silent-failure': 1, other: 2, docs: 1 });

  const emptyParsed = parseReportFields('VERDICT: APPROVE\nREVIEWED: 1111111..2222222');
  assert.equal(emptyParsed.findings, null);
  assert.equal(emptyParsed.findings_by_kind, null);

  const { bank, wt, proj, env } = makeSandbox(t);
  assert.equal(runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-kind',
    cwd: wt,
    agent_id: 'child-rev-kind',
    agent_type: 'reviewer',
    last_assistant_message: body,
  }, { cwd: wt, env }).status, 0);

  writeRoleEntry('term_rev_kind', 'reviewer', { bank });
  assert.equal(runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'w-rev-kind',
    cwd: wt,
    tool_name: 'Bash',
    tool_input: {
      command: `orca orchestration send --from term_rev_kind --type worker_done --subject "VERDICT: CHANGES" --body "${body.replace(/\n/g, '\\n')}" --task-id tk --dispatch-id ctx_k --outcome succeeded`,
    },
    tool_response: '{"ok":true}',
  }, { cwd: wt, env: { ...env, ORCA_TERMINAL_HANDLE: 'term_rev_kind' } }).status, 0);

  const reviews = readActions({ project: proj, bank }).filter(r => r.action === 'review');
  assert.equal(reviews.length, 2);
  for (const rev of reviews) {
    assert.deepEqual(rev.meta.findings, { high: 2, medium: 1, low: 1, nit: 1 });
    assert.deepEqual(rev.meta.findings_by_kind, { spec: 1, 'silent-failure': 1, other: 2, docs: 1 });
  }
});

const FAILED_RECEIPT = '{"ok":false,"result":{"dispatchId":"ctx_fail1","taskId":"task_f","runId":"run_f","state":"failed","agent":"antigravity","model":"gemini-4-neon-high","mode":"terminal","failedStage":"terminal_create","lastError":"The native Antigravity account changed."}}';

/** @param {string} repo @param {string} wt @param {string} error */
function failureEvent(repo, wt, error) {
  return {
    hook_event_name: 'PostToolUseFailure',
    session_id: 'disp-fail-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent antigravity --model gemini-4-neon-high --worktree path:${wt} --spec "Read prompts/agents/implementer.md" --json` },
    error,
  };
}

test('failed worker-start records one failed dispatch row keyed by dispatch id, repeated events add none, no retry needed', (t) => {
  const { repo, wt, proj, bank, env } = makeSandbox(t);
  const ev = failureEvent(repo, wt, `Exit code 1\n${FAILED_RECEIPT}\nerror: start_failed: terminal_create: The native Antigravity account changed.`);
  assert.equal(runHook('claude', ev, { cwd: repo, env }).status, 0);
  assert.equal(runHook('claude', ev, { cwd: repo, env }).status, 0);
  const rows = readActions({ project: proj, bank }).filter(x => x.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, 'implementer');
  assert.equal(rows[0].cli, 'agy');
  assert.equal(rows[0].meta.target_cli, 'agy');
  assert.equal(rows[0].meta.model, 'gemini-4-neon-high');
  assert.equal(rows[0].meta.dispatch_id, 'ctx_fail1');
  assert.equal(rows[0].meta.failed, true);
  assert.equal(rows[0].meta.failed_stage, 'terminal_create');
  assert.equal(rows[0].meta.last_error, 'The native Antigravity account changed.');
});

test('failed worker-start without a dispatch id writes nothing and never recovers an id from worker-list', (t) => {
  const { root, repo, wt, proj, bank, env } = makeSandbox(t);
  const binDir = join(root, 'fake-bin-fail');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
printf '{"ok":true,"result":{"workers":[{"dispatchId":"ctx_live","state":"ready","workspace":"w::${wt}"}]}}\\n'
`, { mode: 0o755 });
  const ev = failureEvent(repo, wt, 'Exit code 1\n{"ok":false,"error":{"code":"selector_not_found"}}\nerror: selector_not_found: No workspace matches');
  assert.equal(runHook('claude', ev, { cwd: repo, env: { ...env, PATH: `${binDir}:${process.env.PATH}` } }).status, 0);
  assert.equal(readActions({ project: proj, bank }).filter(x => x.action === 'dispatch').length, 0);
});

test('failed worker-start does not duplicate a dispatch row already written on success, and non-worker-start failures are ignored', (t) => {
  const { repo, wt, proj, bank, env } = makeSandbox(t);
  const okEv = {
    hook_event_name: 'PostToolUse',
    session_id: 'disp-ok-1',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --agent claude --model sonnet --worktree path:${wt} --spec "Read prompts/agents/implementer.md" --json` },
    tool_response: '{"ok":true,"result":{"dispatchId":"ctx_ok1","terminal":"term_ok1","state":"ready"}}',
  };
  assert.equal(runHook('claude', okEv, { cwd: repo, env }).status, 0);
  const ok = readActions({ project: proj, bank }).filter(x => x.action === 'dispatch');
  assert.equal(ok.length, 1);
  assert.equal(ok[0].meta.failed, undefined);
  const dup = failureEvent(repo, wt, '{"ok":false,"result":{"dispatchId":"ctx_ok1","state":"failed","failedStage":"agent_readiness"}}');
  runHook('claude', dup, { cwd: repo, env });
  runHook('claude', { ...dup, tool_input: { command: 'ls /nope' }, error: 'Exit code 2' }, { cwd: repo, env });
  assert.equal(readActions({ project: proj, bank }).filter(x => x.action === 'dispatch').length, 1);
});

/** @param {string} cwd @param {NodeJS.ProcessEnv} env @param {string} session @param {string} child @param {string} msg */
function agyStop(cwd, env, session, child, msg) {
  assert.equal(runHook('agy', {
    hook_event_name: 'SubagentStop',
    session_id: session,
    cwd,
    agent_id: child,
    agent_type: 'self',
    last_assistant_message: msg,
  }, { cwd, env }).status, 0);
}

/** @param {string} cwd @param {NodeJS.ProcessEnv} env @param {string} session @param {string} role */
function agyDispatch(cwd, env, session, role) {
  assert.equal(runHook('agy', {
    hook_event_name: 'PostToolUse',
    session_id: session,
    cwd,
    tool_name: 'Agent',
    tool_input: { type_name: 'self', prompt: `Read prompts/agents/${role}.md and act as that role.` },
  }, { cwd, env }).status, 0);
}

test('repeat stop of one agy reviewer: pause stop then verdict stop leaves one review row with the final verdict and range, both unit:done keep role reviewer', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  agyDispatch(wt, env, 'parent-r1', 'reviewer');
  agyStop(wt, env, 'parent-r1', 'child-r1', 'Waiting for the full test suite...');
  agyStop(wt, env, 'parent-r1', 'child-r1', 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222');
  agyStop(wt, env, 'parent-r1', 'child-r1', 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222');
  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role, r.meta?.verdict ?? null, r.meta?.range ?? null]), [
    ['dispatch', 'reviewer', null, null],
    ['unit:done', 'reviewer', null, null],
    ['unit:done', 'reviewer', null, null],
    ['review', 'reviewer', 'APPROVE', '1111111..2222222'],
    ['unit:done', 'reviewer', null, null],
  ]);
});

test('repeat stop of one pstack thermo-nuclear reviewer subagent keeps role reviewer and leaves one review row with the final verdict and range', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const dispatch = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'parent-tn-1',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { subagent_type: 'pstack:thermo-nuclear-review-subagent', model: 'haiku', prompt: 'review the diff' },
    tool_response: { agentId: 'child-tn-1', status: 'async_launched' },
  }, { cwd: wt, env });
  assert.equal(dispatch.status, 0);
  const stop = /** @param {string} child @param {string} agentType @param {string} msg */ (child, agentType, msg) => runHook('claude', {
    hook_event_name: 'SubagentStop',
    session_id: 'parent-tn-1',
    cwd: wt,
    agent_id: child,
    agent_type: agentType,
    last_assistant_message: msg,
  }, { cwd: wt, env });
  assert.equal(stop('child-tn-1', 'thermo-nuclear-review-subagent', 'Waiting for the full test suite...').status, 0);
  assert.equal(stop('child-tn-1', 'thermo-nuclear-review-subagent', 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222').status, 0);
  assert.equal(stop('child-tn-1', 'thermo-nuclear-review-subagent', 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222').status, 0);
  assert.equal(stop('child-cq-1', 'thermo-nuclear-code-quality-review-subagent', 'VERDICT: CHANGES\nREVIEWED: 2222222..3333333').status, 0);
  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role, r.meta?.verdict ?? null, r.meta?.range ?? null]), [
    ['dispatch', 'reviewer', null, null],
    ['unit:done', 'reviewer', null, null],
    ['unit:done', 'reviewer', null, null],
    ['review', 'reviewer', 'APPROVE', '1111111..2222222'],
    ['unit:done', 'reviewer', null, null],
    ['unit:done', 'reviewer', null, null],
    ['review', 'reviewer', 'CHANGES', '2222222..3333333'],
  ]);
});

test('a later different verdict from the same child is a new review row', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  agyDispatch(wt, env, 'parent-r2', 'reviewer');
  agyStop(wt, env, 'parent-r2', 'child-r2', 'VERDICT: CHANGES\nREVIEWED: 1111111..2222222');
  agyStop(wt, env, 'parent-r2', 'child-r2', 'VERDICT: APPROVE\nREVIEWED: 1111111..3333333');
  const reviews = readActions({ project: proj, bank }).filter(r => r.action === 'review');
  assert.deepEqual(reviews.map(r => [r.meta.verdict, r.meta.range]), [['CHANGES', '1111111..2222222'], ['APPROVE', '1111111..3333333']]);
});

test('a child returning to an earlier verdict on one range is a new review row: CHANGES, APPROVE, CHANGES keeps all three', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  agyDispatch(wt, env, 'parent-r4', 'reviewer');
  agyStop(wt, env, 'parent-r4', 'child-r4', 'VERDICT: CHANGES\nREVIEWED: 1111111..2222222');
  agyStop(wt, env, 'parent-r4', 'child-r4', 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222');
  agyStop(wt, env, 'parent-r4', 'child-r4', 'VERDICT: CHANGES\nREVIEWED: 1111111..2222222');
  agyStop(wt, env, 'parent-r4', 'child-r4', 'VERDICT: CHANGES\nREVIEWED: 1111111..2222222');
  const reviews = readActions({ project: proj, bank }).filter(r => r.action === 'review');
  assert.deepEqual(reviews.map(r => r.meta.verdict), ['CHANGES', 'APPROVE', 'CHANGES']);
});

test('a repeat stop does not take another in-flight subagent dispatch', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  agyDispatch(wt, env, 'parent-r3', 'implementer');
  agyDispatch(wt, env, 'parent-r3', 'reviewer');
  agyStop(wt, env, 'parent-r3', 'child-r3', 'Waiting...');
  agyStop(wt, env, 'parent-r3', 'child-r3', 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222');
  agyStop(wt, env, 'parent-r3', 'child-i3', 'COMMIT: abcdef1\nTESTS: pass');
  const done = readActions({ project: proj, bank }).filter(r => r.action === 'unit:done');
  assert.deepEqual(done.map(r => [r.meta.child_session, r.role]), [['child-r3', 'reviewer'], ['child-r3', 'reviewer'], ['child-i3', 'implementer']]);
});

test('opencode poteto-agent child briefed via prompts/agents/reviewer.md records reviewer role and review row', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const d1 = runHook('opencode', {
    hook_event_name: 'PostToolUse',
    session_id: 'ses_parent_pa',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { agent: 'pstack:poteto-agent', description: 'review', prompt: 'Read prompts/agents/reviewer.md and review the diff.' },
    tool_response: { sessionID: 'ses_rev_pa', status: 'running' },
  }, { cwd: wt, env });
  assert.equal(d1.status, 0);

  const s1 = runHook('opencode', {
    hook_event_name: 'SubagentStop',
    session_id: 'ses_parent_pa',
    cwd: wt,
    agent_id: 'ses_rev_pa',
    agent_type: 'poteto-agent',
    status: 'completed',
    last_assistant_message: 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222',
  }, { cwd: wt, env });
  assert.equal(s1.status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role, r.meta?.verdict ?? null, r.meta?.range ?? null]), [
    ['dispatch', 'reviewer', null, null],
    ['unit:done', 'reviewer', null, null],
    ['review', 'reviewer', 'APPROVE', '1111111..2222222'],
  ]);
});

test('opencode poteto-agent child without role marker in prompt keeps poteto-agent role and writes no review row', (t) => {
  const { bank, wt, proj, env } = makeSandbox(t);
  const d1 = runHook('opencode', {
    hook_event_name: 'PostToolUse',
    session_id: 'ses_parent_pa2',
    cwd: wt,
    tool_name: 'Agent',
    tool_input: { agent: 'poteto-agent', description: 'helper', prompt: 'Check something quick.' },
    tool_response: { sessionID: 'ses_help_pa2', status: 'running' },
  }, { cwd: wt, env });
  assert.equal(d1.status, 0);

  const s1 = runHook('opencode', {
    hook_event_name: 'SubagentStop',
    session_id: 'ses_parent_pa2',
    cwd: wt,
    agent_id: 'ses_help_pa2',
    agent_type: 'poteto-agent',
    status: 'completed',
    last_assistant_message: 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222',
  }, { cwd: wt, env });
  assert.equal(s1.status, 0);

  const rows = readActions({ project: proj, bank });
  assert.deepEqual(rows.map(r => [r.action, r.role]), [
    ['dispatch', 'poteto-agent'],
    ['unit:done', 'poteto-agent'],
  ]);
});

/** A two-step terminal lead launch run by a bot from its own (non-repo) home: `agent launch` first, then `worker-start --terminal`.
 * @param {import('node:test').TestContext} t @param {(specFile: string) => string} startCmd builds the worker-start command in one CLI spelling
 * @param {{ launch?: boolean, launchCommand?: (wt: string) => string, launchResponse?: string, startResponse?: string }} [opts] */
function runTerminalLeadLaunch(t, startCmd, opts = {}) {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const home = join(root, 'bot-home');
  mkdirSync(home, { recursive: true });
  const specFile = join(root, 'lead-spec.md');
  writeFileSync(specFile, 'Read prompts/commands/lead/SKILL.md and act as that role.\n');
  const handle = 'term_tl_1';

  if (opts.launch !== false) {
    const launchCommand = opts.launchCommand
      ? opts.launchCommand(wt)
      : `orca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree path:${wt} --json`;
    const launchResponse = opts.launchResponse
      ?? JSON.stringify({ result: { outcome: { kind: 'terminal', handle }, worktreeId: 'folder:x', receipt: { detail: 'Started a terminal agent, as requested.' } } });
    const launch = runHook('claude', {
      hook_event_name: 'PostToolUse',
      session_id: 'bot-sess-tl',
      cwd: home,
      tool_name: 'Bash',
      tool_input: { command: launchCommand },
      tool_response: launchResponse,
    }, { cwd: home, env });
    assert.equal(launch.status, 0);
  }

  const command = startCmd(specFile);
  const pre = runHook('claude', {
    hook_event_name: 'PreToolUse',
    session_id: 'bot-sess-tl',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command },
  }, { cwd: home, env });
  assert.equal(pre.status, 0);
  assert.equal(existsSync(join(bank, '.cache', 'role-map-spawning')), true);

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-tl',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command },
    tool_response: opts.startResponse ?? JSON.stringify({ ok: true, result: { dispatchId: 'ctx_tl_1', terminal: handle } }),
  }, { cwd: home, env });
  assert.equal(start.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, 'lead');
  assert.equal(rows[0].item, 'feat-ledger');
  assert.equal(rows[0].branch, 'feat-ledger');
  assert.equal(rows[0].actor, handle);
  assert.equal(readRoleEntry(handle, bank)?.role, 'lead');
  return { rows, bank, wt };
}

test('terminal lead worker-start from a bot home: literal orca spelling records one lead dispatch row', (t) => {
  runTerminalLeadLaunch(t, specFile => `orca orchestration worker-start --terminal term_tl_1 --spec-file ${specFile} --json`);
});

test('terminal lead worker-start from a bot home: ${ORCA_CLI_COMMAND:-orca} spelling records one lead dispatch row', (t) => {
  runTerminalLeadLaunch(t, specFile => `"${'${ORCA_CLI_COMMAND:-orca}'}" orchestration worker-start --terminal term_tl_1 --spec-file ${specFile} --json`);
});

test('terminal lead worker-start from a bot home: a variable holding the orca CLI records one lead dispatch row', (t) => {
  runTerminalLeadLaunch(t, specFile => `ORCA_CMD="${'${ORCA_CLI_COMMAND:-orca}'}"\n"$ORCA_CMD" orchestration worker-start --terminal term_tl_1 --spec-file ${specFile} --json`);
});

test('a terminal lead started without --agent/--model takes cli and model from its launch entry, and a launch writes no ledger row', (t) => {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const home = join(root, 'bot-home');
  mkdirSync(home, { recursive: true });
  const specFile = join(root, 'lead-spec.md');
  writeFileSync(specFile, 'Read prompts/commands/lead/SKILL.md and act as that role.\n');

  const launch = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-lm',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `orca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree path:${wt} --json` },
    tool_response: JSON.stringify({ result: { outcome: { kind: 'terminal', handle: 'term_lm_1' }, worktreeId: 'folder:x', receipt: { detail: 'Started a terminal agent, as requested.' } } }),
  }, { cwd: home, env });
  assert.equal(launch.status, 0);
  assert.equal(readActions({ project: proj, bank }).length, 0);
  const entry = readLaunchEntry('term_lm_1', bank);
  assert.equal(entry?.cli, 'opencode');
  assert.equal(entry?.model, 'jet-general/glm-5p3');
  assert.equal(entry?.worktree, wt);

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-lm',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --terminal term_lm_1 --spec-file ${specFile} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_lm_1', terminal: 'term_lm_1' } }),
  }, { cwd: home, env });
  assert.equal(start.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cli, 'opencode');
  assert.equal(rows[0].role, 'lead');
  assert.equal(rows[0].meta.target_cli, 'opencode');
  assert.equal(rows[0].meta.model, 'jet-general/glm-5p3');
});

test('terminal worker-start with filtered output recovers its dispatch id from the launch worktree', (t) => {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const home = join(root, 'bot-home');
  mkdirSync(home, { recursive: true });
  const binDir = join(root, 'fake-bin-launch-rec');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-list" ]; then
  printf '{"ok":true,"result":{"workers":[{"dispatchId":"ctx_other","state":"ready","workspace":"w::/elsewhere"},{"dispatchId":"ctx_launch_rec","state":"ready","terminal":"term_rec_lm","workspace":"w::${wt}"}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const runEnv = { ...env, PATH: `${binDir}:${/** @type {NodeJS.ProcessEnv} */ (process.env).PATH || ''}` };

  const launch = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-rec',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `orca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree ${wt} --json` },
    tool_response: JSON.stringify({ result: { outcome: { kind: 'terminal', handle: 'term_rec_lm' } } }),
  }, { cwd: home, env: runEnv });
  assert.equal(launch.status, 0);

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-rec',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: 'orca orchestration worker-start --terminal term_rec_lm --spec "Read prompts/agents/implementer.md" --json | grep -c xyz' },
    tool_response: '0',
  }, { cwd: home, env: runEnv });
  assert.equal(start.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].meta.dispatch_id, 'ctx_launch_rec');
  assert.equal(rows[0].role, 'implementer');
  assert.equal(rows[0].actor, 'term_rec_lm');
  assert.equal(rows[0].item, 'feat-ledger');
});

test('terminal lead launch with --worktree path:$W resolves the variable and records one lead dispatch row', (t) => {
  runTerminalLeadLaunch(t, specFile => `orca orchestration worker-start --terminal term_tl_1 --spec-file ${specFile} --json`, {
    launchCommand: wt => 'W=' + wt + '\norca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree "path:$W" --json',
  });
});

test('terminal lead launch with a cut reply records the launch entry and one lead dispatch row', (t) => {
  const { bank } = runTerminalLeadLaunch(t, specFile => `orca orchestration worker-start --terminal term_tl_1 --spec-file ${specFile} --json`, {
    launchResponse: '"ok": true, "handle": "term_tl_1"',
  });
  assert.equal(readLaunchEntry('term_tl_1', bank)?.cli, 'opencode');
});

test('terminal lead worker-start with --terminal $H resolves the variable and records one lead dispatch row', (t) => {
  runTerminalLeadLaunch(t, specFile => 'H=term_tl_1\norca orchestration worker-start --terminal "$H" --spec-file ' + specFile + ' --json');
});

test('terminal lead worker-start whose --terminal variable was set in an earlier command finds the launch entry via the reply terminal', (t) => {
  runTerminalLeadLaunch(t, specFile => `orca orchestration worker-start --terminal "$H" --spec-file ${specFile} --json`);
});

test('terminal lead with variable worktree, cut reply and variable handle together records one lead dispatch row', (t) => {
  runTerminalLeadLaunch(t,
    specFile => 'H=term_tl_1\norca orchestration worker-start --terminal "$H" --spec-file ' + specFile + ' --json',
    {
      launchCommand: wt => 'W=' + wt + '\norca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree "path:$W" --json',
      launchResponse: '"ok": true, "handle": "term_tl_1"',
    });
});

test('an untracked --agent variable is treated as unset: the launch entry stores cli "" and no row records a $-bearing cli or model', (t) => {
  const { rows, bank, wt } = runTerminalLeadLaunch(t,
    specFile => `orca orchestration worker-start --terminal term_tl_1 --agent "$A" --spec-file ${specFile} --json`,
    {
      launchCommand: wt => `orca agent launch --agent "$A" --model jet-general/glm-5p3 --surface terminal --worktree path:${wt} --json`,
    });
  const entry = readLaunchEntry('term_tl_1', bank);
  assert.equal(entry?.cli, '');
  assert.equal(entry?.model, 'jet-general/glm-5p3');
  assert.equal(entry?.worktree, wt);
  assert.equal(rows[0].cli.includes('$'), false);
  assert.equal(rows[0].meta.target_cli.includes('$'), false);
  assert.equal(rows[0].meta.model, 'jet-general/glm-5p3');
});

test('terminal worker-start with no launch entry records the row from worker-show worktree and worker-list agent', (t) => {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const home = join(root, 'bot-home');
  mkdirSync(home, { recursive: true });
  const specFile = join(root, 'lead-spec.md');
  writeFileSync(specFile, 'Read prompts/commands/lead/SKILL.md and act as that role.\n');
  const binDir = join(root, 'fake-bin-no-entry');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$4" = "ctx_no_entry" ]; then
  printf '{"ok":true,"result":{"dispatch":{"dispatchId":"ctx_no_entry"},"worker":{"startOptions":{"resolvedWorktreeId":"wt-uuid-1::${wt}","launch":{"effective":{"agent":"opencode","model":null}}}}}}\\n'
  exit 0
fi
if [ "$1" = "orchestration" ] && [ "$2" = "worker-list" ]; then
  printf '{"ok":true,"result":{"workers":[{"dispatchId":"ctx_no_entry","state":"ready","terminal":"term_no_entry","workspace":"w::${wt}"}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const runEnv = { ...env, PATH: `${binDir}:${/** @type {NodeJS.ProcessEnv} */ (process.env).PATH || ''}` };

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-noentry',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --terminal term_no_entry --spec-file ${specFile} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_no_entry', terminal: 'term_no_entry' } }),
  }, { cwd: home, env: runEnv });
  assert.equal(start.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, 'lead');
  assert.equal(rows[0].cli, 'opencode');
  assert.equal(rows[0].meta.target_cli, 'opencode');
  assert.equal(rows[0].meta.model, null);
  assert.equal(rows[0].item, 'feat-ledger');
  assert.equal(rows[0].branch, 'feat-ledger');
  assert.equal(rows[0].actor, 'term_no_entry');
});

/** Launch + worker-start sequence from a bot home with a `--worktree` value built from shell variables.
 * @param {import('node:test').TestContext} t @param {(base: string) => string} launchCommand builds the launch command from the worktree's parent dir @param {string} sessionId */
function runVariableWorktreeLaunch(t, launchCommand, sessionId) {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const home = join(root, 'bot-home');
  mkdirSync(home, { recursive: true });
  const specFile = join(root, 'lead-spec.md');
  writeFileSync(specFile, 'Read prompts/commands/lead/SKILL.md and act as that role.\n');
  const base = wt.slice(0, wt.lastIndexOf('/'));
  const handle = `term_${sessionId}`;

  const launch = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: sessionId,
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: launchCommand(base) },
    tool_response: JSON.stringify({ result: { outcome: { kind: 'terminal', handle }, worktreeId: 'folder:x' } }),
  }, { cwd: home, env });
  assert.equal(launch.status, 0);
  assert.equal(readLaunchEntry(handle, bank)?.worktree, wt);

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: sessionId,
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --terminal ${handle} --spec-file ${specFile} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: `ctx_${sessionId}`, terminal: handle } }),
  }, { cwd: home, env });
  assert.equal(start.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].branch, 'feat-ledger');
  assert.equal(rows[0].item, 'feat-ledger');
  return { bank, wt };
}

test('a launch whose --worktree mixes text with a shell variable records the real path on the entry and the row', (t) => {
  runVariableWorktreeLaunch(t,
    base => `D=${base}\norca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree "path:$D/wt" --json`,
    'sess-wt-mix');
});

test('a launch whose --worktree uses a variable built from another variable records the real path on the entry and the row', (t) => {
  runVariableWorktreeLaunch(t,
    base => `D=${base}\nWT=$D/wt\norca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree "path:$WT" --json`,
    'sess-wt-chain');
});

test('a launch whose resolved worktree path does not exist records the row from the Orca worker-show worktree', (t) => {
  const { root, bank, wt, proj, env } = makeSandbox(t);
  const home = join(root, 'bot-home');
  mkdirSync(home, { recursive: true });
  const specFile = join(root, 'lead-spec.md');
  writeFileSync(specFile, 'Read prompts/commands/lead/SKILL.md and act as that role.\n');
  const base = wt.slice(0, wt.lastIndexOf('/'));
  const binDir = join(root, 'fake-bin-wt-fb');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'orca'), `#!/bin/sh
if [ "$1" = "orchestration" ] && [ "$2" = "worker-show" ] && [ "$4" = "ctx_wt_fb" ]; then
  printf '{"ok":true,"result":{"dispatch":{"dispatchId":"ctx_wt_fb"},"worker":{"startOptions":{"resolvedWorktreeId":"wt-uuid-2::${wt}","launch":{"effective":{"agent":"opencode","model":null}}}}}}\\n'
  exit 0
fi
if [ "$1" = "orchestration" ] && [ "$2" = "worker-list" ]; then
  printf '{"ok":true,"result":{"workers":[{"dispatchId":"ctx_wt_fb","state":"ready","terminal":"term_wt_fb","workspace":"w::${wt}"}]}}\\n'
  exit 0
fi
exit 1
`, { mode: 0o755 });
  const runEnv = { ...env, PATH: `${binDir}:${/** @type {NodeJS.ProcessEnv} */ (process.env).PATH || ''}` };

  const launch = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-wt-fb',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `D=${base}\norca agent launch --agent opencode --model jet-general/glm-5p3 --surface terminal --worktree "path:$D/missing" --json` },
    tool_response: JSON.stringify({ result: { outcome: { kind: 'terminal', handle: 'term_wt_fb' } } }),
  }, { cwd: home, env: runEnv });
  assert.equal(launch.status, 0);

  const start = runHook('claude', {
    hook_event_name: 'PostToolUse',
    session_id: 'bot-sess-wt-fb',
    cwd: home,
    tool_name: 'Bash',
    tool_input: { command: `orca orchestration worker-start --terminal term_wt_fb --spec-file ${specFile} --json` },
    tool_response: JSON.stringify({ ok: true, result: { dispatchId: 'ctx_wt_fb', terminal: 'term_wt_fb' } }),
  }, { cwd: home, env: runEnv });
  assert.equal(start.status, 0);

  const rows = readActions({ project: proj, bank }).filter(r => r.action === 'dispatch');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].branch, 'feat-ledger');
  assert.equal(rows[0].item, 'feat-ledger');
  assert.equal(rows[0].actor, 'term_wt_fb');
});
