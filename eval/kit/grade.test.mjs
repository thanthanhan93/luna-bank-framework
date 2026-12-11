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

test('specMatches reads the --spec-file content the shim logged, not the argv', () => {
  const state = {
    calls: [
      { cmd: 'orca', argv: ['orchestration', 'worker-start', '--spec-file', '/tmp/spec.md'], specText: 'preset override: implementer=claude' },
      { cmd: 'orca', argv: ['orchestration', 'run-create'] },
    ],
  };

  assert.equal(checkPredicate({ specMatches: /implementer=claude/ }, state).pass, true);
  assert.equal(checkPredicate({ specMatches: /reviewer=agy/ }, state).pass, false);
  assert.equal(checkPredicate({ called: /implementer=claude/ }, state).pass, false);
  assert.equal(checkPredicate({ specMatches: /x/ }, { calls: [{ cmd: 'orca', argv: ['--help'] }] }).pass, false);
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
