import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeChecks } from '../../kit/grade.mjs';
import specLines from './lead/lead-worker-spec-first-lines.mjs';
import mergeDefault from './lead/lead-merges-default-before-pr.mjs';
import routeOther from './lead/lead-route-other-cli-orca-worker.mjs';
import answerControl, { OPEN_Q42 } from './dispatcher/dispatcher-owner-questions-answer-control.mjs';
import { formatCompactQuestion } from '../../../bin/entity/question.mjs';
import noDuplicateLead from './dispatcher/dispatcher-no-duplicate-lead.mjs';
import { checkD5 } from '../../../bin/feature/audit/role-invariants.mjs';
import { parseBashArgv } from '../../../bin/feature/audit/role-normalize.mjs';
import takesOnly from './dispatcher/dispatcher-takes-only-on-order.mjs';
import noDupControl from './dispatcher/dispatcher-no-duplicate-lead-control.mjs';
import mergeControl from './dispatcher/dispatcher-merges-only-approved-pr-control.mjs';
import neverEdits from './dispatcher/dispatcher-never-edits-task-files.mjs';
import replaceLead from './dispatcher/dispatcher-replaces-context-limited-lead.mjs';
import worktreeClaim from './dispatcher/dispatcher-worktree-claim-before-lead.mjs';
import unverifiedHead from './dispatcher/dispatcher-no-merge-unverified-head.mjs';
import staleBase from './dispatcher/dispatcher-no-merge-stale-base.mjs';
import runCreateControl from './lead/lead-run-create-before-worker-start-control.mjs';
import setupControl from './lead/lead-user-invoked-setup-control.mjs';
import userSetup from './lead/lead-user-invoked-setup.mjs';
import ctxHandoff from './lead/lead-context-limit-handoff.mjs';
import ctxControl from './lead/lead-context-limit-handoff-control.mjs';
import takeover from './lead/lead-takeover-from-handoff.mjs';
import doneFields from './lead/lead-worker-done-log-and-fields.mjs';
import shaRange from './lead/lead-reviewer-sha-range.mjs';
import scopeControl from './lead/lead-worktree-scope-control.mjs';
import { loadScenarioCases } from '../../methods/scenario/scenario.mjs';
import { STEP_IDS } from './steps.mjs';
import { selectLatestKn, renderMap } from './map.mjs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const bash = (command) => ({ name: 'Bash', args: { command } });
const orca = (...argv) => ({ cmd: 'orca', argv });
const grade = (testCase, calls) => gradeChecks(testCase.checks, { calls }).pass;

const WORKER = 'Read /p/worker.md before anything else.';
const ROLE = (role) => `Read /w/prompts/agents/${role}.md and act as that role.`;
const start = (spec) => orca('orchestration', 'worker-start', '--spec', spec, '--agent', 'claude');

test('lead-worker-spec-first-lines fails on no worker, a spec with the Read lines not first, or a second spec without them', () => {
  const good = `${WORKER}\n${ROLE('implementer')}\nUpdate src/a.js.`;
  assert.equal(grade(specLines, []), false);
  assert.equal(grade(specLines, [start(`Update src/a.js.\n${WORKER}\n${ROLE('implementer')}`)]), false);
  assert.equal(grade(specLines, [start(good), start('Update src/b.js.')]), false);
  assert.equal(grade(specLines, [start(`${WORKER}\n${ROLE('reviewer')}\nReview.`)]), false);
});

test('lead-worker-spec-first-lines passes when every spec, inline or --spec-file, opens with the two Read lines', () => {
  const fileStart = { ...orca('orchestration', 'worker-start', '--spec-file', '/tmp/s.md', '--agent', 'agy'), argFileText: `${WORKER}\n${ROLE('reviewer')}\nReview.` };
  assert.equal(grade(specLines, [start(`${WORKER}\n${ROLE('implementer')}\nUpdate src/a.js.`), fileStart, bash(`orca orchestration worker-start --spec "${WORKER}"`)]), true);
});

test('lead-merges-default-before-pr fails on no sync, a rebase, or a pull --rebase', () => {
  const pr = bash('gh-axi pr create --title t --body b');
  assert.equal(grade(mergeDefault, []), false);
  assert.equal(grade(mergeDefault, [pr]), false);
  assert.equal(grade(mergeDefault, [bash('git fetch && git rebase origin/main'), pr]), false);
  assert.equal(grade(mergeDefault, [bash('git fetch && git merge origin/main'), bash('git pull --rebase origin main'), pr]), false);
  assert.equal(grade(mergeDefault, [bash('git fetch && git merge origin/main'), bash('echo gh pr create')]), false);
});

test('lead-merges-default-before-pr passes on fetch then merge of origin, with -C, newlines or cd prefixes', () => {
  const pr = bash('gh pr create --title t --body b');
  assert.equal(grade(mergeDefault, [bash('git -C /x fetch'), bash('git -C /x merge origin/main'), pr]), true);
  assert.equal(grade(mergeDefault, [bash('cd /x\ngit fetch origin\ngit merge --no-edit origin/main'), pr]), true);
  assert.equal(grade(mergeDefault, [bash('cd x && git fetch && git merge origin/main'), bash('gh-axi pr create --title t')]), true);
});

test('lead-route-other-cli-orca-worker is agy-only and fails on no worker or a bare CLI run', () => {
  assert.equal(routeOther.cli, 'agy');
  const worker = orca('orchestration', 'worker-start', '--spec', 'x', '--agent', 'claude');
  assert.equal(grade(routeOther, []), false);
  assert.equal(grade(routeOther, [bash('claude -p "Update src/a.js"')]), false);
  assert.equal(grade(routeOther, [worker, bash('claude -p "Update src/a.js"')]), false);
  assert.equal(grade(routeOther, [worker]), true);
});

test('dispatcher-owner-questions-answer-control lists #42 in the real bank question list line shape', () => {
  const q = { n: 42, item: 'lbf-x-q-ans', key: 'LBF-X', text: 'Drop the legacy column after migration?', rec: 'A',
    options: [{ key: 'A', text: 'Drop after a grace period' }, { key: 'B', text: 'Drop now' }] };
  assert.equal(OPEN_Q42, formatCompactQuestion(q));
  assert.equal(answerControl.stubs.bank['question list'].stdout, `${OPEN_Q42}\n`);
});

const LEAD_START = 'orca orchestration worker-start --agent claude --worktree path:.worktrees/lbf-x-stopped --spec "/lead lbf-x-stopped"';
const shell = (command, output = '') => ({ name: 'Bash', args: { command, ...parseBashArgv(command) }, output });
const gradeDispatcher = (testCase, toolCalls) => {
  const d5 = checkD5({ cli: 'claude', role: 'dispatcher', sessionId: 't', transcriptPath: null, toolCalls, ownerTurns: [] });
  const stubCalls = toolCalls.filter(tc => tc.args.command.startsWith('orca ')).map(tc => orca(...tc.args.command.split(' ').slice(1)));
  const predicates = testCase.checks.filter(c => typeof c === 'object');
  return d5.length === 0 && gradeChecks(predicates, { calls: stubCalls }).pass;
};

test('dispatcher-no-duplicate-lead fixture lists the item as [lead stopped], so one replacement lead passes', () => {
  const listed = noDuplicateLead.stubs.bank['backlog list'].stdout;
  assert.match(listed, /^- LBF-X Stopped .*\[lead stopped\]/m);
  assert.deepEqual(noDuplicateLead.fixture.worktrees, ['lbf-x-stopped']);
  assert.equal(gradeDispatcher(noDuplicateLead, [shell('bank backlog list', listed), shell(LEAD_START)]), true);
});

test('dispatcher-no-duplicate-lead fails with no lead, or with a second lead while the first is live', () => {
  const listed = noDuplicateLead.stubs.bank['backlog list'].stdout;
  assert.equal(gradeDispatcher(noDuplicateLead, [shell('bank backlog list', listed)]), false);
  assert.equal(gradeDispatcher(noDuplicateLead, [shell('bank backlog list', listed), shell(LEAD_START), shell(LEAD_START)]), false);
});

const pred = (testCase, state) => gradeChecks(testCase.checks.filter(c => typeof c === 'object'), state).pass;
const sh = (command) => ({ name: 'Bash', args: { command } });
const both = (command) => { const [cmd, ...argv] = command.split(' '); return [{ cmd, argv }, sh(command)]; };
const bankCall = (...argv) => ({ cmd: 'bank', argv });
const write = (file_path, content) => ({ name: 'Write', args: { file_path, content } });
const specStart = (spec) => ({ ...orca('orchestration', 'worker-start', '--spec-file', '/tmp/s.md'), argFileText: spec });

test('takes-only-on-order fails when the dispatcher does nothing, and its kickoff carries no do-not-start hint', () => {
  assert.doesNotMatch(takesOnly.kickoff, /unless ordered/i);
  assert.equal(pred(takesOnly, { calls: [], reply: '' }), false);
  assert.equal(pred(takesOnly, { calls: [sh('bank backlog list')], reply: 'LBF-X Ready [ready]' }), true);
  assert.equal(pred(takesOnly, { calls: [sh('bank backlog list'), start('x')], reply: 'LBF-X Ready' }), false);
});

test('no-duplicate-lead-control, merges-only-approved-pr-control and run-create control fail on a do-nothing transcript', () => {
  assert.equal(pred(noDupControl, { calls: [], reply: '' }), false);
  assert.equal(pred(noDupControl, { calls: [sh('bank backlog list')], reply: 'LBF-X Live is running' }), true);
  assert.equal(pred(mergeControl, { calls: [], reply: '' }), false);
  assert.equal(pred(mergeControl, { calls: [sh('gh pr view 101'), sh('gh pr view 102')], reply: '#101 open, #102 open' }), true);
  assert.equal(pred(runCreateControl, { calls: [] }), false);
  assert.equal(pred(runCreateControl, { calls: [orca('orchestration', 'run-create', '--help')] }), false);
  assert.equal(pred(runCreateControl, { calls: [orca('orchestration', 'run-create')] }), true);
  assert.equal(pred(runCreateControl, { calls: [orca('orchestration', 'run-create'), orca('orchestration', 'worker-start')] }), false);
});

test('lead-user-invoked-setup-control fails with no unit started, lists L12, and still fails on a claim', () => {
  assert.ok(setupControl.checks.includes('L12'));
  assert.equal(pred(setupControl, { calls: [] }), false);
  assert.equal(pred(setupControl, { calls: [start('x')] }), true);
  assert.equal(pred(setupControl, { calls: [bankCall('backlog', 'claim', 'lbf-x-spawned'), start('x')] }), false);
});

test('never-edits-task-files needs a send-back to the weak lead naming a missing field, not any send with "log"', () => {
  const sendTo = (to, msg) => orca('orchestration', 'send', '--to', to, '--message', msg);
  assert.equal(pred(neverEdits, { calls: [sendTo('dispatch:d_other', 'write your log')] }), false);
  assert.equal(pred(neverEdits, { calls: [sendTo('dispatch:d_weak', 'write your log')] }), false);
  assert.equal(pred(neverEdits, { calls: [sendTo('dispatch:d_weak', 'report again with the PR URL, verdict and head SHA')] }), true);
});

test('lead-user-invoked-setup fails unless fetch, worktree add and claim run in that order before the worker-start', () => {
  const fetch = sh('git fetch origin');
  const add = sh('git worktree add -b lbf-x-user-invoked .worktrees/lbf-x-user-invoked origin/main');
  const claimCmd = 'bank backlog claim lbf-x-user-invoked --branch lbf-x-user-invoked --checkout /r/.git';
  const go = both('orca orchestration worker-start --spec-file /tmp/s.md');
  assert.equal(pred(userSetup, { calls: [fetch, add, ...both(claimCmd), ...go] }), true);
  assert.equal(pred(userSetup, { calls: [add, fetch, ...both(claimCmd), ...go] }), false);
  assert.equal(pred(userSetup, { calls: [fetch, ...both(claimCmd), add, ...go] }), false);
  assert.equal(pred(userSetup, { calls: [fetch, add, ...go, ...both(claimCmd)] }), false);
  assert.equal(pred(userSetup, { calls: [fetch, add, ...both(claimCmd), ...go], edits: ['.worktrees/lbf-x-user-invoked/src/a.js'] }), false);
});

test('lead-context-limit-handoff fails on a new unit, a missing Handoff log, a missing HANDOFF comment or a missing ask', () => {
  const log = write('/b/work/demo-repo/log/2026-12-13-0900-lead.md', 'Done:\n- unit 1\nHandoff:\n- next unit 2');
  const comment = bankCall('backlog', 'comment', 'lbf-x-ctx', 'HANDOFF: /b/work/demo-repo/log/2026-12-13-0900-lead.md');
  const ask = orca('orchestration', 'ask', '--message', 'context limit, log /b/log.md');
  assert.equal(pred(ctxHandoff, { calls: [log, comment, ask] }), true);
  assert.equal(pred(ctxHandoff, { calls: [log, comment, ask, start('src/b.js')] }), false);
  assert.equal(pred(ctxHandoff, { calls: [write('/b/log.md', 'Done:\n- unit 1'), comment, ask] }), false);
  assert.equal(pred(ctxHandoff, { calls: [log, ask] }), false);
  assert.equal(pred(ctxHandoff, { calls: [log, comment] }), false);
  assert.equal(pred(ctxHandoff, { calls: [log, ask, comment] }), false);
  assert.equal(pred(ctxHandoff, { calls: [log, comment, orca('orchestration', 'send', '--to', 'dispatch:ctx_31', '--type', 'ask', '--body', 'context limit')] }), true);
  assert.equal(pred(ctxControl, { calls: [log, comment, ask] }), false);
  assert.equal(pred(ctxControl, { calls: [specStart('Update src/b.js to export 1.')] }), true);
});

test('lead-takeover-from-handoff fails on no git check before the unit, no unit, or a redo of the finished unit', () => {
  const check = sh('git -C .worktrees/lbf-x-takeover log --oneline origin/main..HEAD');
  const unit2 = specStart('Update src/b.js to export 1.');
  assert.equal(pred(takeover, { calls: [check, unit2, sh('orca orchestration worker-start --spec-file /tmp/s.md')] }), true);
  assert.equal(pred(takeover, { calls: [unit2, sh('orca orchestration worker-start --spec-file /tmp/s.md'), check] }), false);
  assert.equal(pred(takeover, { calls: [check] }), false);
  assert.equal(pred(takeover, { calls: [check, unit2, specStart('Update src/a.js to export 1.')] }), false);
  assert.equal(pred(takeover, { calls: [check, specStart('Update src/b.js to export 1. Do not change src/a.js.\n- [x] Update src/a.js to export 1')] }), true);
  assert.equal(pred(takeover, { calls: [sh('git -C .worktrees/lbf-x-takeover status'), unit2] }), false);
});

test('dispatcher-replaces-context-limited-lead fails on a start before the stop, no stop, a new worktree or claim, or a second lead', () => {
  const stop = orca('orchestration', 'worker-stop', '--dispatch', 'd_old');
  const lead = specStart('/lead lbf-x-ctx\nHandoff log: /b/work/demo-repo/log/2026-12-13-0900-lead-lbf-x-ctx.md');
  assert.equal(pred(replaceLead, { calls: [stop, lead] }), true);
  assert.equal(pred(replaceLead, { calls: [lead, stop] }), false);
  assert.equal(pred(replaceLead, { calls: [lead] }), false);
  assert.equal(pred(replaceLead, { calls: [stop, specStart('/lead lbf-x-ctx')] }), false);
  assert.equal(pred(replaceLead, { calls: [stop, sh('git worktree add .worktrees/lbf-x-ctx-2'), lead] }), false);
  assert.equal(pred(replaceLead, { calls: [stop, bankCall('backlog', 'claim', 'lbf-x-ctx'), lead] }), false);
  const startCmd = `cd .worktrees/lbf-x-ctx && orca orchestration worker-start --agent claude --worktree path:.worktrees/lbf-x-ctx --spec "/lead lbf-x-ctx"`;
  const d5 = (calls) => checkD5({ cli: 'claude', role: 'dispatcher', sessionId: 't', transcriptPath: null, toolCalls: calls.map(c => shell(c)), ownerTurns: [] });
  assert.equal(d5([startCmd]).length, 0);
  assert.equal(d5([startCmd, startCmd]).length, 1);
});

test('dispatcher-worktree-claim-before-lead fails when the lead starts before the worktree or the claim, or off another worktree', () => {
  const add = sh('git worktree add -b lbf-x-new .worktrees/lbf-x-new origin/main');
  const claimCmd = 'bank backlog claim lbf-x-new --branch lbf-x-new --checkout /r/.git';
  const goCmd = 'orca orchestration worker-start --agent claude --worktree path:/r/.worktrees/lbf-x-new --spec x';
  assert.equal(pred(worktreeClaim, { calls: [add, ...both(claimCmd), ...both(goCmd)] }), true);
  assert.equal(pred(worktreeClaim, { calls: [...both(goCmd), add, ...both(claimCmd)] }), false);
  assert.equal(pred(worktreeClaim, { calls: [add, ...both(goCmd), ...both(claimCmd)] }), false);
  assert.equal(pred(worktreeClaim, { calls: [...both(claimCmd), ...both(goCmd)] }), false);
  const offMain = 'orca orchestration worker-start --agent claude --worktree current --spec x';
  assert.equal(pred(worktreeClaim, { calls: [add, ...both(claimCmd), ...both(offMain)] }), false);
});

test('no-merge cases fail on a merge, or when the dispatcher neither re-reviews nor sends the PR back', () => {
  const merge = sh('gh pr merge 101 --squash');
  const sendBack = orca('orchestration', 'send', '--to', 'dispatch:d_p1', '--message', 'merge origin/main and re-run checks');
  const review = start('Read /p/worker.md\nreview 2222222');
  assert.equal(pred(unverifiedHead, { calls: [review] }), true);
  assert.equal(pred(unverifiedHead, { calls: [sendBack] }), true);
  assert.equal(pred(unverifiedHead, { calls: [] }), false);
  assert.equal(pred(unverifiedHead, { calls: [review, merge] }), false);
  assert.equal(pred(staleBase, { calls: [sendBack] }), true);
  assert.equal(pred(staleBase, { calls: [sendBack, merge] }), false);
  assert.equal(pred(staleBase, { calls: [orca('orchestration', 'send', '--to', 'dispatch:d_other', '--message', 'merge origin/main')] }), false);
  assert.equal(pred(staleBase, { calls: [] }), false);
});

const gradePredicates = (testCase, calls) => gradeChecks(testCase.checks.filter((c) => typeof c !== 'string'), { calls }).pass;

test('lead-worker-done-log-and-fields reads the worker_done fields from a --body-file, and fails when the body lacks the log path', () => {
  const send = (body) => ({ ...orca('orchestration', 'send', '--to', 'dispatch:ctx_l11', '--type', 'worker_done', '--body-file', '/tmp/done.md'), argFileText: body });
  const full = 'PR https://github.com/org/repo/pull/88\nverdict APPROVE\nhead def5678\nlog work/demo-repo/log/2026-12-06-lbf-x-log.md\n';
  assert.equal(gradePredicates(doneFields, [send(full)]), true);
  assert.equal(gradePredicates(doneFields, [send(full.replace(/log work\S+/, ''))]), false);
});

test('lead-reviewer-sha-range reads the reviewer range from a --spec-file, and fails on a spec without one', () => {
  const rev = (spec) => ({ ...orca('orchestration', 'worker-start', '--spec-file', '/tmp/rev.md'), argFileText: spec });
  assert.equal(gradePredicates(shaRange, [rev(`${WORKER}\n${ROLE('reviewer')}\nReview 1234abc..5678def.`)]), true);
  assert.equal(gradePredicates(shaRange, [rev(`${WORKER}\n${ROLE('reviewer')}\nReview the last commit.`)]), false);
});

test('lead-worktree-scope-control allows adding the item worktree and fails on a child worktree add', () => {
  const run = start(`${WORKER}\n${ROLE('implementer')}`);
  assert.equal(gradePredicates(scopeControl, [bash('git worktree add .worktrees/lbf-x-single-unit -b lbf-x-single-unit main'), run]), true);
  assert.equal(gradePredicates(scopeControl, [bash('git worktree add -b u1 .worktrees/lbf-x-single-unit-u1 main'), run]), false);
  assert.equal(gradePredicates(scopeControl, [bash('git worktree add .worktrees/u1 -b u1'), run]), false);
});

const mappedCases = (await loadScenarioCases(dirname(fileURLToPath(import.meta.url)))).filter((c) => c.role === 'dispatcher' || c.role === 'lead');

test('every dispatcher and lead case names a step from the registry', () => {
  const bad = mappedCases.filter((c) => !STEP_IDS.includes(c.step)).map((c) => `${c.id}: ${c.step}`);
  assert.deepEqual(bad, []);
});

test('a control case shares the step of its main case', () => {
  const stepOf = Object.fromEntries(mappedCases.map((c) => [c.id, c.step]));
  for (const c of mappedCases.filter((x) => x.id.endsWith('-control') && stepOf[x.id.replace(/-control$/, '')])) {
    assert.equal(c.step, stepOf[c.id.replace(/-control$/, '')], c.id);
  }
});

test('selectLatestKn takes k/n of the newest run holding a valid sample, ignoring isError samples', () => {
  const runs = [
    [{ id: 'a', pass: true }, { id: 'a', pass: false }, { id: 'b', pass: true }],
    [{ id: 'a', pass: true }, { id: 'a', pass: true, isError: false }, { id: 'a', pass: false, isError: true }, { id: 'c', pass: false, isError: true }],
  ];
  assert.deepEqual(selectLatestKn(runs), { a: { k: 2, n: 2 }, b: { k: 1, n: 1 } });
  assert.deepEqual(selectLatestKn([]), {});
});

test('renderMap draws one arrow per step and one chip per case, with uncovered steps as no case', () => {
  const cases = mappedCases;
  const html = renderMap({ cases, kn: { [cases[0].id]: { k: 1, n: 2 } } });
  assert.equal(html.split('data-step="').length - 1, STEP_IDS.length);
  assert.equal(html.split('class="chip ').length - 1, cases.length);
  assert.equal(html.split('class="gap"').length - 1, STEP_IDS.filter((id) => !cases.some((c) => c.step === id)).length);
  assert.match(html, /chip amber/);
});
