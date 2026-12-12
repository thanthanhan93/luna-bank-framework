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
  assert.equal(rec.orphans, 0, 'a clean run leaves no process behind');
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

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM'; } };
const killQuietly = (pids) => { for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch {} } };
const readPids = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number) : []);

const LEAK_TEST = `
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('leaks two detached children', async () => {
  const script = join(tmpdir(), 'leaker.mjs');
  writeFileSync(script, 'setInterval(() => {}, 1000);');
  const tagged = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
  const scratch = spawn(process.execPath, [script], { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH } });
  tagged.unref(); scratch.unref();
  writeFileSync(process.env.LEAK_PIDS_FILE, tagged.pid + ' ' + scratch.pid);
  if (process.env.LEAK_THEN_HANG) await new Promise((r) => setTimeout(r, 60000));
});
`;

function mkLeakRepo() {
  const repo = mkTestRepo();
  writeFileSync(join(repo, 'bin/leak.test.mjs'), LEAK_TEST);
  return repo;
}

test('test-run: kills detached children a test leaks (tagged and scratch-env), lists each one and fails the run', () => {
  const repo = mkLeakRepo();
  const pidsFile = join(repo, 'pids');
  try {
    const r = spawnSync('node', [RUNNER, '--no-lock'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: tmp('tr-leak-lock-'), LEAK_PIDS_FILE: pidsFile }),
    });
    const pids = readPids(pidsFile);
    assert.equal(pids.length, 2, r.stdout + r.stderr);
    assert.deepEqual(pids.filter(alive), [], 'no leaked child survives test-run');
    for (const pid of pids) assert.match(r.stdout + r.stderr, new RegExp(`leaked process pid ${pid}\\b`));
    assert.equal(r.status, 1, 'a leak fails the run even when every test passed');
  } finally {
    killQuietly(readPids(pidsFile));
  }
});

test('test-run: the written record counts the processes the run leaked in orphans', () => {
  const repo = mkLeakRepo();
  const bank = tmp('tr-orph-bank-');
  const pidsFile = join(repo, 'pids');
  try {
    spawnSync('node', [RUNNER, '--no-lock'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: bank, BANK_TEST_LOCK_DIR: tmp('tr-orph-lock-'), LEAK_PIDS_FILE: pidsFile }),
    });
    const projDir = join(bank, '.cache', 'test-results');
    const [project] = readdirSync(projDir);
    const [file] = readdirSync(join(projDir, project));
    const rec = JSON.parse(readFileSync(join(projDir, project, file), 'utf8'));
    assert.equal(rec.orphans, readPids(pidsFile).length);
    assert.equal(rec.orphans, 2);
  } finally {
    killQuietly(readPids(pidsFile));
  }
});

test('test-run: SIGINT mid-run kills the run processes and exits 130', async () => {
  const repo = mkLeakRepo();
  const pidsFile = join(repo, 'pids');
  const runner = spawn(process.execPath, [RUNNER, '--no-lock'], {
    cwd: repo,
    stdio: 'ignore',
    env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: tmp('tr-int-lock-'), LEAK_PIDS_FILE: pidsFile, LEAK_THEN_HANG: '1' }),
  });
  const exited = new Promise((resolve) => runner.on('exit', (code) => resolve(code)));
  try {
    const deadline = Date.now() + Number(process.env.BANK_ADAPTER_TIMEOUT_MS || 15000);
    while (readPids(pidsFile).length < 2) {
      if (Date.now() > deadline) throw new Error('leaking test did not start in time');
      await new Promise((r) => setTimeout(r, 20));
    }
    runner.kill('SIGINT');
    assert.equal(await exited, 130);
    assert.deepEqual(readPids(pidsFile).filter(alive), [], 'no run process survives SIGINT');
  } finally {
    runner.kill('SIGKILL');
    killQuietly(readPids(pidsFile));
  }
});

const CAP_MS = 10000;

test('test-run: wall-clock cap kills the run, says why and exits non-zero', () => {
  const repo = mkLeakRepo();
  const pidsFile = join(repo, 'pids');
  try {
    const r = spawnSync('node', [RUNNER, '--no-lock'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: tmp('tr-cap-lock-'), LEAK_PIDS_FILE: pidsFile, LEAK_THEN_HANG: '1', BANK_TEST_RUN_CAP_MS: String(CAP_MS) }),
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, new RegExp(`wall-clock cap of ${CAP_MS}ms`));
    assert.equal(readPids(pidsFile).length, 2, 'the leaking test ran before the cap');
    assert.deepEqual(readPids(pidsFile).filter(alive), [], 'no run process survives the cap');
  } finally {
    killQuietly(readPids(pidsFile));
  }
});

test('test-run: wall-clock cap SIGKILLs a child that ignores SIGTERM, releases the lock and leaves nothing alive', () => {
  const repo = mkTestRepo();
  const lockDir = tmp('tr-wedge-lock-');
  const pidsFile = join(repo, 'wedge-pids');
  const wedged = join(repo, 'ignore-term.mjs');
  writeFileSync(wedged, `import { appendFileSync } from 'node:fs';\nprocess.on('SIGTERM', () => {});\nappendFileSync(${JSON.stringify(pidsFile)}, process.pid + ' ');\nsetInterval(() => {}, 1000);\n`);
  const shimDir = join(repo, 'shim');
  mkdirSync(shimDir);
  writeFileSync(join(shimDir, 'node'), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(wedged)}\n`);
  chmodSync(join(shimDir, 'node'), 0o755);
  try {
    const r = spawnSync(process.execPath, [RUNNER], {
      cwd: repo,
      encoding: 'utf8',
      timeout: Number(process.env.BANK_ADAPTER_TIMEOUT_MS),
      killSignal: 'SIGKILL',
      env: cleanEnv({
        MEMORY_BANK: join(repo, '.no-bank'),
        BANK_TEST_LOCK_DIR: lockDir,
        BANK_TEST_RUN_CAP_MS: String(CAP_MS),
        PATH: `${shimDir}:${process.env.PATH}`,
      }),
    });
    assert.equal(r.status, 124, `the cap ends the run despite a child that ignores SIGTERM:\n${r.stderr}`);
    assert.equal(readPids(pidsFile).length, 1, 'the SIGTERM-ignoring child started before the cap');
    assert.deepEqual(readPids(pidsFile).filter(alive), [], 'no run process survives the cap');
    assert.equal(existsSync(join(lockDir, 'bg.lock')), false, 'lock released');
  } finally {
    killQuietly(readPids(pidsFile));
  }
});

const READ_ONLY_DIR_TEST = `
import { test } from 'node:test';
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
test('leaves a read-only dir with a file under TMPDIR', () => {
  const locked = join(process.env.TMPDIR, 'locked');
  mkdirSync(locked);
  writeFileSync(join(locked, 'kept.txt'), 'x');
  chmodSync(locked, 0o500);
  writeFileSync(process.env.RUN_TMP_FILE, process.env.TMPDIR);
});
`;

test('test-run: removes a run temp tree holding a read-only dir, releases the lock, keeps the exit code and names the dir', { skip: process.getuid?.() === 0 }, () => {
  const repo = mkTestRepo();
  writeFileSync(join(repo, 'bin/readonly.test.mjs'), READ_ONLY_DIR_TEST);
  const lockDir = tmp('tr-ro-lock-');
  const runTmpFile = join(repo, 'run-tmp');
  const r = spawnSync('node', [RUNNER], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: lockDir, RUN_TMP_FILE: runTmpFile }),
  });
  const runTmp = readFileSync(runTmpFile, 'utf8');
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(runTmp), false, `run temp dir removed:\n${r.stderr}`);
    assert.equal(existsSync(join(lockDir, 'bg.lock')), false, 'lock released');
    assert.match(r.stderr, new RegExp(`without owner write permission, left by a test: .*${join(runTmp, 'locked')}`));
  } finally {
    if (existsSync(runTmp)) chmodSync(join(runTmp, 'locked'), 0o700);
  }
});

test('test-run: fails loudly when it cannot list processes', () => {
  const repo = mkTestRepo();
  const shimDir = join(repo, 'shim');
  mkdirSync(shimDir);
  writeFileSync(join(shimDir, 'ps'), '#!/bin/sh\nexit 1\n');
  chmodSync(join(shimDir, 'ps'), 0o755);
  const r = spawnSync(process.execPath, [RUNNER, '--no-lock'], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: tmp('tr-ps-lock-'), PATH: `${shimDir}:${process.env.PATH}` }),
  });
  assert.notEqual(r.status, 0, r.stdout);
  assert.match(r.stderr, /could not list processes/);
});

function spawnOrphan(runId) {
  const code = `const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', env: { ...process.env, BANK_TEST_RUN_ID: ${JSON.stringify(runId)} } }); c.unref(); console.log(c.pid);`;
  return Number(execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }).trim());
}

function spawnOrphanViewer(script) {
  const code = `const c = require('node:child_process').spawn('sh', [${JSON.stringify(script)}], { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH } }); c.unref(); console.log(c.pid);`;
  return Number(execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }).trim());
}

test('test-run: at start reaps processes of a dead earlier run and spares a live run', () => {
  const deadPid = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim();
  const stale = spawnOrphan(`${deadPid}-1`);
  const live = spawnOrphan(`${process.pid}-1`);
  const viewerDir = join(tmp('tr-viewer-'), `bank-test-run-${deadPid}-1-x`);
  mkdirSync(viewerDir);
  writeFileSync(join(viewerDir, 'hold.sh'), 'sleep 30\n');
  const viewer = spawnOrphanViewer(join(viewerDir, 'hold.sh'));
  try {
    const repo = mkTestRepo();
    const r = spawnSync('node', [RUNNER, '--no-lock'], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ MEMORY_BANK: join(repo, '.no-bank'), BANK_TEST_LOCK_DIR: tmp('tr-reap-lock-') }),
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(alive(stale), false, 'stale run process reaped');
    assert.equal(alive(live), true, 'live run process spared');
    assert.equal(alive(viewer), true, 'a non-node process naming an old run temp dir is spared');
  } finally {
    killQuietly([stale, live, -viewer]);
  }
});
