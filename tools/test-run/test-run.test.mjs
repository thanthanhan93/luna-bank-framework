import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, chmodSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../bin/testkit.mjs';
import { takeLock, lockToken, releaseLock } from '../../bin/infra/lock.mjs';

const RUNNER = new URL('./test-run.mjs', import.meta.url).pathname;

function cleanEnv(extra = {}) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function spawnHolder(lockDir) {
  const code = `
    import { takeLock } from ${JSON.stringify(new URL('../../bin/infra/lock.mjs', import.meta.url).href)};
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    const d = process.argv[1];
    if (!takeLock(d)) process.exit(2);
    try { writeFileSync(join(d, 'bg.lock', 'cwd'), process.cwd()); } catch {}
    console.log('LOCKED');
    setTimeout(() => {}, 30000);
  `;
  return new Promise((resolve, reject) => {
    const child = spawn('node', ['--input-type=module', '-e', code, lockDir], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('LOCKED')) resolve(child);
    });
    child.on('error', reject);
    child.on('exit', (c) => reject(new Error(`holder exited early: ${c}`)));
  });
}

function mkTestRepo() {
  const repo = tmp('tr-repo-');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo, encoding: 'utf8' });
  mkdirSync(join(repo, 'bin'), { recursive: true });
  mkdirSync(join(repo, 'adapters'), { recursive: true });
  mkdirSync(join(repo, 'tools'), { recursive: true });
  writeFileSync(join(repo, 'bin/a.mjs'), 'export const a = 1;\n');
  writeFileSync(join(repo, 'bin/a.test.mjs'), "import { test } from 'node:test'; import { a } from './a.mjs'; test('a', () => { if (a !== 1) throw new Error('bad'); });\n");
  writeFileSync(join(repo, 'README.md'), '# hi\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  return repo;
}

test('test-run: waits when lock held by live holder, prints once, and fails on max wait', async () => {
  const lockDir = tmp('tr-lock-');
  const repo = mkTestRepo();
  const holder = await spawnHolder(lockDir);
  try {
    const r = spawnSync('node', [RUNNER], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({
        MEMORY_BANK: join(repo, '.no-bank'),
        BANK_TEST_LOCK_DIR: lockDir,
        BANK_TEST_LOCK_WAIT_MS: '80',
        BANK_TEST_LOCK_POLL_MS: '20',
      }),
    });
    assert.notEqual(r.status, 0);
    const out = r.stdout + r.stderr;
    const waitLines = out.split('\n').filter(l => l.includes(`waiting for test run held by pid ${holder.pid}`));
    assert.equal(waitLines.length, 1, `expected waiting message once, got:\n${out}`);
    assert.match(out, new RegExp(`pid ${holder.pid}`));
    assert.match(out, /bg\.lock/);
  } finally {
    holder.kill('SIGKILL');
  }
});

test('test-run: --no-lock bypasses held lock', () => {
  const lockDir = tmp('tr-nolock-');
  const repo = mkTestRepo();
  assert.equal(takeLock(lockDir), true);
  const tok = lockToken(lockDir);
  try {
    const r = spawnSync('node', [RUNNER, '--no-lock'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: lockDir }),
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /File timings/);
  } finally {
    releaseLock(lockDir, tok);
  }
});

test('test-run: --changed runs only covering tests without taking lock, and skips docs-only', () => {
  const lockDir = tmp('tr-changed-');
  const repo = mkTestRepo();
  assert.equal(takeLock(lockDir), true);
  const tok = lockToken(lockDir);
  try {
    writeFileSync(join(repo, 'README.md'), '# updated\n');
    const docsRun = spawnSync('node', [RUNNER, '--changed', '--base', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: lockDir }),
    });
    assert.equal(docsRun.status, 0, docsRun.stderr);
    assert.match(docsRun.stdout, /nothing to run/);

    writeFileSync(join(repo, 'bin/a.mjs'), 'export const a = 1;\n// touched\n');
    const codeRun = spawnSync('node', [RUNNER, '--changed', '--base', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: lockDir }),
    });
    assert.equal(codeRun.status, 0, codeRun.stderr);
    assert.match(codeRun.stdout, /running 1 test file/);
    assert.match(codeRun.stdout, /bin\/a\.test\.mjs/);
  } finally {
    releaseLock(lockDir, tok);
  }
});

test('test-run: on SIGTERM, holds lock until child process exits', async () => {
  const lockDir = tmp('tr-sigterm-');
  const repo = mkTestRepo();
  const shimDir = join(repo, 'shim');
  mkdirSync(shimDir, { recursive: true });
  const readyFile = join(repo, 'ready');
  const childDoneFile = join(repo, 'child-done');
  const childScript = join(repo, 'slow-child.mjs');
  writeFileSync(childScript, `
    import { writeFileSync } from 'node:fs';
    process.on('SIGTERM', () => {
      setTimeout(() => {
        writeFileSync(${JSON.stringify(childDoneFile)}, 'done');
        process.exit(0);
      }, 150);
    });
    writeFileSync(${JSON.stringify(readyFile)}, 'ready');
    setTimeout(() => {}, 10000);
  `);
  const shimNode = join(shimDir, 'node');
  writeFileSync(shimNode, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(childScript)}\n`);
  chmodSync(shimNode, 0o755);

  const runner = spawn(process.execPath, [RUNNER], {
    cwd: repo,
    stdio: 'ignore',
    env: cleanEnv({
      MEMORY_BANK: join(repo, '.no-bank'),
      BANK_TEST_LOCK_DIR: lockDir,
      PATH: `${shimDir}:${process.env.PATH}`,
    }),
  });

  const exited = new Promise((resolve) => runner.on('exit', (code, signal) => resolve({ code, signal })));
  try {
    const deadline = Date.now() + 5000;
    while (!existsSync(readyFile)) {
      if (Date.now() > deadline) throw new Error('child did not start in time');
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(existsSync(join(lockDir, 'bg.lock')), true, 'lock should be held while child runs');

    runner.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(existsSync(childDoneFile), false, 'child should still be exiting');
    assert.equal(existsSync(join(lockDir, 'bg.lock')), true, 'lock must remain held until child exits');

    const res = await exited;
    assert.equal(res.code, 143);
    assert.equal(existsSync(childDoneFile), true, 'child should have exited before runner exited');
    assert.equal(existsSync(join(lockDir, 'bg.lock')), false, 'lock should be released after child exits');
  } finally {
    runner.kill('SIGKILL');
  }
});

test('test-run: writes condensed test-result record under temp MEMORY_BANK and preserves exit code', () => {
  const lockDir = tmp('tr-cap-lock-');
  const bank = tmp('tr-cap-bank-');
  const repo = mkTestRepo();
  writeFileSync(join(repo, 'bin/b.test.mjs'), "import { test } from 'node:test'; import assert from 'node:assert/strict'; test('ok', () => {}); test('boom', () => assert.equal(1, 2));\n");
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: repo });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'add b'], { cwd: repo });

  const r = spawnSync('node', [RUNNER, '--no-lock'], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({ MEMORY_BANK: bank, BANK_TEST_LOCK_DIR: lockDir }),
  });
  assert.equal(r.status, 1, r.stderr);
  const projDir = join(bank, '.cache', 'test-results');
  const projects = readdirSync(projDir);
  assert.equal(projects.length, 1);
  const files = readdirSync(join(projDir, projects[0]));
  assert.equal(files.length, 1);
  const rec = JSON.parse(readFileSync(join(projDir, projects[0], files[0]), 'utf8'));
  assert.equal(rec.mode, 'full');
  assert.equal(rec.exit, 1);
  assert.equal(rec.branch, 'main');
  assert.equal(rec.dirty, false);
  assert.match(rec.head, /^[0-9a-f]{40}$/);
  assert.deepEqual(rec.files, {
    'bin/a.test.mjs': { pass: 1, fail: 0 },
    'bin/b.test.mjs': { pass: 1, fail: 1 },
  });
  assert.deepEqual(rec.failed, [{ file: 'bin/b.test.mjs', name: 'boom' }]);
});

test('test-run: skips write when bank does not exist and capture error does not change exit code', () => {
  const lockDir = tmp('tr-nobank-lock-');
  const repo = mkTestRepo();
  const missingBank = join(tmp('tr-missing-'), 'nope');
  const r1 = spawnSync('node', [RUNNER, '--no-lock'], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({ MEMORY_BANK: missingBank, BANK_TEST_LOCK_DIR: lockDir }),
  });
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(existsSync(missingBank), false);

  const badBank = tmp('tr-badbank-');
  writeFileSync(join(badBank, '.cache'), 'not-a-dir');
  const r2 = spawnSync('node', [RUNNER, '--no-lock'], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({ MEMORY_BANK: badBank, BANK_TEST_LOCK_DIR: lockDir }),
  });
  assert.equal(r2.status, 0, 'capture error must not change passing exit code');
});
