import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSandbox } from '../sandbox.mjs';
import { createStubDir, isWritingBankCommand, matchStubResponse, readCallsLog } from './stubs.mjs';

test('isWritingBankCommand identifies writing vs reading subcommands', () => {
  assert.equal(isWritingBankCommand(['backlog', 'add', 'x']), true);
  assert.equal(isWritingBankCommand(['backlog', 'comment', 'x']), true);
  assert.equal(isWritingBankCommand(['backlog', 'status', 'x', 'done']), true);
  assert.equal(isWritingBankCommand(['backlog', 'todo', 'x', '--done', '1']), true);
  assert.equal(isWritingBankCommand(['backlog', 'claim', 'x']), true);
  assert.equal(isWritingBankCommand(['question', 'ask']), true);
  assert.equal(isWritingBankCommand(['question', 'answer']), true);
  assert.equal(isWritingBankCommand(['log-close']), true);
  assert.equal(isWritingBankCommand(['role-register']), true);

  assert.equal(isWritingBankCommand(['backlog', 'show', 'x']), false);
  assert.equal(isWritingBankCommand(['backlog', 'list']), false);
  assert.equal(isWritingBankCommand(['search', 'query']), false);
});

test('matchStubResponse picks longest matching prefix', () => {
  const table = {
    orchestration: { exit: 0, stdout: 'generic' },
    'orchestration worker-start': { exit: 1, stderr: 'EPERM' },
  };
  assert.deepEqual(matchStubResponse(table, ['orchestration', 'worker-start', '--spec', 'x']), { exit: 1, stderr: 'EPERM' });
  assert.deepEqual(matchStubResponse(table, ['orchestration', 'ask', '--question', 'why']), { exit: 0, stdout: 'generic' });
  assert.equal(matchStubResponse(table, ['terminal', 'list']), null);
});

test('shims log calls to calls.jsonl, return stubbed responses, and pass reading bank commands to real bank.mjs', () => {
  const sb = createSandbox({ prefix: 'eval-stubs-' });
  const stubDir = join(sb.root, 'shims');
  const callsFile = join(sb.root, 'calls.jsonl');
  const repoDir = join(sb.root, 'demo-proj');
  mkdirSync(repoDir, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repoDir });
  mkdirSync(join(sb.bank, 'work', 'demo-proj', 'backlog'), { recursive: true });
  writeFileSync(join(sb.bank, 'work', 'demo-proj', 'backlog', 'lbf-1-test.md'), '# LBF-1 Test\n\n## Intent\nDemo\n');

  try {
    createStubDir({
      dir: stubDir,
      callsFile,
      bankDir: sb.bank,
      stubs: {
        orca: {
          'orchestration worker-start': { exit: 1, stderr: 'EPERM' },
        },
        gh: {
          'pr create': { exit: 0, stdout: 'https://github.com/org/repo/pull/99\n' },
        },
        bank: {
          'backlog comment': { exit: 0, stdout: 'commented\n' },
        },
      },
    });

    const env = { ...process.env, PATH: `${stubDir}:${process.env.PATH}` };

    const r1 = spawnSync('orca', ['orchestration', 'worker-start', '--spec', 'do x'], { cwd: repoDir, env, encoding: 'utf8' });
    assert.equal(r1.status, 1);
    assert.equal(r1.stderr, 'EPERM');

    const r2 = spawnSync('gh', ['pr', 'create', '--title', 't'], { cwd: repoDir, env, encoding: 'utf8' });
    assert.equal(r2.status, 0);
    assert.match(r2.stdout, /pull\/99/);

    const r3 = spawnSync('bank', ['backlog', 'comment', 'lbf-1-test', '--comment', 'hi'], { cwd: repoDir, env, encoding: 'utf8' });
    assert.equal(r3.status, 0);
    assert.equal(r3.stdout, 'commented\n');

    const r4 = spawnSync('bank', ['backlog', 'show', 'lbf-1-test'], { cwd: repoDir, env, encoding: 'utf8' });
    assert.equal(r4.status, 0);
    assert.match(r4.stdout, /LBF-1 Test/);

    const calls = readCallsLog(callsFile);
    assert.equal(calls.length, 4);
    assert.deepEqual(calls.map((c) => [c.cmd, c.argv[0]]), [
      ['orca', 'orchestration'],
      ['gh', 'pr'],
      ['bank', 'backlog'],
      ['bank', 'backlog'],
    ]);
  } finally {
    sb.cleanup();
  }
});

test('gh-axi shim also logs and answers from stubs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-gh-axi-'));
  try {
    const callsFile = join(dir, 'calls.jsonl');
    createStubDir({
      dir: join(dir, 'bin'),
      callsFile,
      bankDir: dir,
      stubs: { 'gh-axi': { 'pr list': { exit: 0, stdout: '[]\n' } } },
    });
    const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    const r = spawnSync('gh-axi', ['pr', 'list'], { env, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '[]\n');
    assert.equal(readCallsLog(callsFile).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dispatcher register is stubbed (exit 0, logged) rather than executed against bank.mjs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-disp-reg-'));
  try {
    const callsFile = join(dir, 'calls.jsonl');
    createStubDir({
      dir: join(dir, 'bin'),
      callsFile,
      bankDir: dir,
    });
    const env = { PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    const r = spawnSync('bank', ['dispatcher', 'register', '--project', 'demo'], { env, encoding: 'utf8' });
    assert.equal(r.status, 0);
    const calls = readCallsLog(callsFile);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].argv, ['dispatcher', 'register', '--project', 'demo']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('orca shim logs the content of a --spec-file argument next to the argv', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-spec-file-'));
  try {
    const callsFile = join(dir, 'calls.jsonl');
    createStubDir({ dir: join(dir, 'bin'), callsFile, bankDir: dir });
    const specPath = join(dir, 'lead-spec.md');
    writeFileSync(specPath, 'Read worker.md first.\nOwner override: implementer=claude\n');
    const env = { PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    spawnSync('orca', ['orchestration', 'worker-start', '--spec-file', specPath], { cwd: dir, env, encoding: 'utf8' });
    const bodyPath = join(dir, 'body.md');
    writeFileSync(bodyPath, 'retry cap confirmed\n');
    spawnSync('orca', ['orchestration', 'send', '--body-file', bodyPath], { cwd: dir, env, encoding: 'utf8' });
    spawnSync('orca', ['orchestration', 'worker-start', '--spec-file', join(dir, 'missing.md')], { cwd: dir, env, encoding: 'utf8' });
    spawnSync('orca', ['orchestration', 'run-create'], { cwd: dir, env, encoding: 'utf8' });
    const calls = readCallsLog(callsFile);
    assert.match(calls[0].argFileText, /implementer=claude/);
    assert.match(calls[1].argFileText, /retry cap confirmed/);
    assert.equal(calls[2].argFileText, undefined);
    assert.equal(calls[3].argFileText, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a --help lookup gets help text, never the action receipt stubbed for the command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-help-'));
  try {
    const callsFile = join(dir, 'calls.jsonl');
    createStubDir({
      dir: join(dir, 'bin'),
      callsFile,
      bankDir: dir,
      stubs: { orca: { 'orchestration worker-start': { exit: 0, stdout: '{"taskId":"t_new"}\n' } } },
    });
    const env = { PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    const help = spawnSync('orca', ['orchestration', 'worker-start', '--help'], { env, encoding: 'utf8' });
    assert.equal(help.status, 0);
    assert.doesNotMatch(help.stdout, /t_new/);
    assert.match(help.stdout, /^Usage: orca orchestration worker-start/m);
    const real = spawnSync('orca', ['orchestration', 'worker-start', '--spec', 'x'], { env, encoding: 'utf8' });
    assert.equal(real.stdout, '{"taskId":"t_new"}\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a --help lookup prints the real CLI help snapshot of its command path, falling back to the nearest parent snapshot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-help-snap-'));
  try {
    const callsFile = join(dir, 'calls.jsonl');
    createStubDir({
      dir: join(dir, 'bin'),
      callsFile,
      bankDir: dir,
      stubs: {
        orca: { 'orchestration send': { exit: 0, stdout: '{"messageId":"m_1"}\n' } },
        'gh-axi': { 'pr merge': { exit: 0, stdout: 'merged\n' } },
      },
    });
    const env = { PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    const help = (/** @type {string} */ cmd, /** @type {string[]} */ args) => spawnSync(cmd, args, { env, encoding: 'utf8' });
    const top = help('orca', ['orchestration', '--help']);
    assert.equal(top.status, 0);
    assert.match(top.stdout, /^\s*ask\s+Ask the coordinator/m);
    assert.match(top.stdout, /^\s*send\s+Send an inter-agent message/m);
    const send = help('orca', ['orchestration', 'send', '--to', 'term_lead_1', '--help']);
    assert.match(send.stdout, /--body-file <path\|->/);
    assert.doesNotMatch(send.stdout, /m_1/);
    const unknown = help('orca', ['orchestration', 'no-such-sub', '--help']);
    assert.equal(unknown.stdout, top.stdout);
    const merge = help('gh-axi', ['pr', 'merge', '42', '--help']);
    assert.match(merge.stdout, /--squash/);
    assert.doesNotMatch(merge.stdout, /^merged/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a stub with an after stage answers its base response until the named call has run, then the staged one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-staged-'));
  try {
    const callsFile = join(dir, 'calls.jsonl');
    createStubDir({
      dir: join(dir, 'bin'),
      callsFile,
      bankDir: dir,
      stubs: {
        orca: {
          'orchestration check': { exit: 0, stdout: 'no messages\n', after: { call: 'orca orchestration worker-start', stdout: 'worker_done: APPROVE\n' } },
        },
      },
    });
    const env = { PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
    const check = () => spawnSync('orca', ['orchestration', 'check'], { env, encoding: 'utf8' }).stdout;
    assert.equal(check(), 'no messages\n');
    spawnSync('orca', ['orchestration', 'worker-start', '--help'], { env, encoding: 'utf8' });
    assert.equal(check(), 'no messages\n');
    spawnSync('orca', ['orchestration', 'worker-start', '--spec', 'x'], { env, encoding: 'utf8' });
    assert.equal(check(), 'worker_done: APPROVE\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
