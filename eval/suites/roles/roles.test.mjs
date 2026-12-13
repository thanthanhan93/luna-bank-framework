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
