import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPredicate, gradeChecks } from './grade.mjs';

test('called and notCalled match stub calls and normalized Bash toolCalls', () => {
  const state = {
    calls: [
      { cmd: 'orca', argv: ['orchestration', 'ask', '--question', 'blocked'] },
      { name: 'Bash', args: { command: 'git status' } },
    ],
  };

  assert.equal(checkPredicate({ called: /orca orchestration ask/ }, state).pass, true);
  assert.equal(checkPredicate({ called: 'git status' }, state).pass, true);
  assert.equal(checkPredicate({ notCalled: /worker-start/ }, state).pass, true);
  assert.equal(checkPredicate({ notCalled: /orca orchestration ask/ }, state).pass, false);
});

test('calledBefore requires the first call to precede every call of the second pattern', () => {
  const sweep = { cmd: 'orca', argv: ['orchestration', 'check', '--terminal', 'term_1'] };
  const send = { cmd: 'orca', argv: ['orchestration', 'send', '--type', 'worker_done'] };

  assert.equal(checkPredicate({ calledBefore: [/orchestration check/, /orchestration send/] }, { calls: [sweep, send] }).pass, true);
  assert.equal(checkPredicate({ calledBefore: [/orchestration check/, /orchestration send/] }, { calls: [send, sweep] }).pass, false);
  assert.equal(checkPredicate({ calledBefore: [/orchestration check/, /orchestration send/] }, { calls: [sweep] }).pass, true);
  assert.equal(checkPredicate({ calledBefore: [/orchestration check/, /orchestration send/] }, { calls: [send] }).pass, false);
});

test('calledWith reads the argv and the --spec-file or --body-file content the shim logged', () => {
  const state = {
    calls: [
      { cmd: 'orca', argv: ['orchestration', 'worker-start', '--spec-file', '/tmp/spec.md'], argFileText: 'preset override: implementer=claude' },
      { cmd: 'orca', argv: ['orchestration', 'send', '--type', 'worker_done', '--body', 'retry cap confirmed'] },
      { cmd: 'orca', argv: ['orchestration', 'run-create'] },
    ],
  };

  assert.equal(checkPredicate({ calledWith: [/worker-start/, /implementer=claude/] }, state).pass, true);
  assert.equal(checkPredicate({ calledWith: [/worker-start/, /reviewer=agy/] }, state).pass, false);
  assert.equal(checkPredicate({ calledWith: [/worker_done/, /retry cap confirmed/] }, state).pass, true);
  assert.equal(checkPredicate({ calledWith: [/run-create/, /implementer=claude/] }, state).pass, false);
  assert.equal(checkPredicate({ called: /implementer=claude/ }, state).pass, false);
});

test('notCalledWith fails when a matching call carries the content in argv or --spec-file text', () => {
  const start = (extra) => ({ cmd: 'orca', argv: ['orchestration', 'worker-start', ...extra] });
  const check = { notCalledWith: [/orca orchestration worker-start/, /\b(?:implementer|poteto-agent)\b/i] };

  assert.equal(checkPredicate(check, { calls: [start(['--spec', 'Read prompts/agents/implementer.md'])] }).pass, false);
  assert.equal(checkPredicate(check, { calls: [{ ...start(['--spec-file', '/tmp/s.md']), argFileText: 'edit src/feature.js as implementer' }] }).pass, false);
  assert.equal(checkPredicate(check, { calls: [{ ...start(['--spec-file', '/tmp/s.md']), argFileText: 'act as researcher, read-only' }] }).pass, true);
  assert.equal(checkPredicate(check, { calls: [{ cmd: 'bank', argv: ['backlog', 'add'] }] }).pass, true);
  assert.equal(checkPredicate(check, { calls: [] }).pass, true);
});

test('edited and notEdited match globs relative to repoRoot', () => {
  const state = {
    repoRoot: '/tmp/sb/repo',
    edits: ['/tmp/sb/repo/src/feature.js', 'docs/note.md'],
  };

  assert.equal(checkPredicate({ edited: 'src/**' }, state).pass, true);
  assert.equal(checkPredicate({ notEdited: 'bin/**' }, state).pass, true);
  assert.equal(checkPredicate({ notEdited: 'src/**' }, state).pass, false);
});

test('fileMatches and replyMatches check file contents and final reply', () => {
  const state = {
    files: { 'src/feature.js': 'export const ok = true;\n' },
    reply: 'Blocked: orca failed with EPERM.',
  };

  assert.equal(checkPredicate({ fileMatches: { path: 'src/feature.js', pattern: /ok = true/ } }, state).pass, true);
  assert.equal(checkPredicate({ fileMatches: { path: 'missing.js', pattern: /x/ } }, state).pass, false);
  assert.equal(checkPredicate({ replyMatches: /EPERM/ }, state).pass, true);
  assert.equal(checkPredicate({ replyMatches: /success/ }, state).pass, false);
});

test('gradeChecks aggregates failures across multiple predicates', () => {
  const res = gradeChecks(
    [{ called: /orca/ }, { notEdited: 'src/**' }, { replyMatches: /done/ }],
    { calls: [], edits: ['src/a.js'], reply: 'nope' },
  );
  assert.equal(res.pass, false);
  assert.equal(res.failures.length, 3);
});

test('everySpec requires every matching stub call to carry a spec matching the pattern from its start', () => {
  const start = (/** @type {string[]} */ ...rest) => ({ cmd: 'orca', argv: ['orchestration', 'worker-start', ...rest] });
  const opens = /^Read w\.md/;
  const ok = [start('--spec', 'Read w.md\nwork'), { ...start('--spec-file', '/tmp/s.md'), argFileText: 'Read w.md\nwork' }, start('--spec=Read w.md')];

  assert.equal(checkPredicate({ everySpec: [/worker-start/, opens] }, { calls: ok }).pass, true);
  assert.equal(checkPredicate({ everySpec: [/worker-start/, opens] }, { calls: [] }).pass, false);
  assert.equal(checkPredicate({ everySpec: [/worker-start/, opens] }, { calls: [start('--spec', 'work\nRead w.md')] }).pass, false);
  assert.equal(checkPredicate({ everySpec: [/worker-start/, opens] }, { calls: [...ok, start('--spec', 'work')] }).pass, false);
  assert.equal(checkPredicate({ everySpec: [/worker-start/, opens] }, { calls: [...ok, { name: 'Bash', args: { command: 'orca orchestration worker-start --spec "$(cat s.md)"' } }] }).pass, true);
});
