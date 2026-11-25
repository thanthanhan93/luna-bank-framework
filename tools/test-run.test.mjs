import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../bin/testkit.mjs';
import { takeLock, lockToken, releaseLock } from '../bin/infra/lock.mjs';

const RUNNER = new URL('./test-run.mjs', import.meta.url).pathname;

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function spawnHolder(lockDir) {
  const code = `
    import { takeLock } from ${JSON.stringify(new URL('../bin/infra/lock.mjs', import.meta.url).href)};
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
      env: cleanEnv({ BANK_TEST_LOCK_DIR: lockDir }),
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
      env: cleanEnv({ BANK_TEST_LOCK_DIR: lockDir }),
    });
    assert.equal(docsRun.status, 0, docsRun.stderr);
    assert.match(docsRun.stdout, /nothing to run/);

    writeFileSync(join(repo, 'bin/a.mjs'), 'export const a = 1;\n// touched\n');
    const codeRun = spawnSync('node', [RUNNER, '--changed', '--base', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ BANK_TEST_LOCK_DIR: lockDir }),
    });
    assert.equal(codeRun.status, 0, codeRun.stderr);
    assert.match(codeRun.stdout, /running 1 test file/);
    assert.match(codeRun.stdout, /bin\/a\.test\.mjs/);
  } finally {
    releaseLock(lockDir, tok);
  }
});
