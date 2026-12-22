import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createOldCheckout } from './checkout.mjs';

function initTempRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'eval-checkout-'));
  execFileSync('git', ['init'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 'eval@test'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'eval'], { cwd: repo });
  writeFileSync(join(repo, 'f.txt'), 'x\n');
  execFileSync('git', ['add', 'f.txt'], { cwd: repo });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });
  return repo;
}

test('createOldCheckout: a second caller gets its own path and leaves the first caller worktree intact', () => {
  const repo = initTempRepo();
  try {
    const a = createOldCheckout(repo, 'HEAD');
    const b = createOldCheckout(repo, 'HEAD');
    try {
      assert.notEqual(a.relPath, b.relPath);
      assert.ok(existsSync(join(a.path, 'f.txt')), 'first caller worktree removed by second caller');
      assert.ok(existsSync(join(b.path, 'f.txt')));
    } finally {
      a.remove();
      b.remove();
    }
    assert.equal(existsSync(a.path), false);
    assert.equal(existsSync(b.path), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('createOldCheckout: skips repo post-checkout hook', () => {
  const repo = initTempRepo();
  try {
    const marker = join(repo, 'hook-ran');
    const hook = join(repo, '.git', 'hooks', 'post-checkout');
    writeFileSync(hook, `#!/bin/sh\ntouch "${marker}"\n`);
    chmodSync(hook, 0o755);

    const co = createOldCheckout(repo, 'HEAD');
    try {
      assert.equal(existsSync(marker), false, 'post-checkout hook should not run for old-ref checkout');
    } finally {
      co.remove();
    }
    assert.equal(existsSync(co.path), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('createOldCheckout: cleans up partial worktree when git worktree add fails after creating it', () => {
  const repo = initTempRepo();
  const binDir = mkdtempSync(join(tmpdir(), 'eval-git-shim-'));
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const origPath = process.env.PATH;
  try {
    const shim = join(binDir, 'git');
    writeFileSync(
      shim,
      `#!/bin/sh\n"${realGit}" "$@"\nrc=$?\ncase "$*" in\n  *"worktree add"*) exit 1 ;;\nesac\nexit $rc\n`,
    );
    chmodSync(shim, 0o755);
    process.env.PATH = `${binDir}:${origPath}`;

    assert.throws(() => createOldCheckout(repo, 'HEAD'));

    process.env.PATH = origPath;
    const wtDir = join(repo, '.worktrees');
    const leftover = existsSync(wtDir) ? readdirSync(wtDir).filter((n) => n.startsWith('fw-old-')) : [];
    assert.deepEqual(leftover, [], `leftover worktree dirs: ${leftover.join(', ')}`);

    const wtList = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repo, encoding: 'utf8' });
    const count = wtList.split('\n').filter((l) => l.startsWith('worktree ')).length;
    assert.equal(count, 1, `expected only main worktree in list, got:\n${wtList}`);
  } finally {
    process.env.PATH = origPath;
    rmSync(binDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('createOldCheckout: falls back to rmSync and git worktree prune when git worktree remove fails', () => {
  const repo = initTempRepo();
  const binDir = mkdtempSync(join(tmpdir(), 'eval-git-shim-'));
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const origPath = process.env.PATH;
  try {
    const shim = join(binDir, 'git');
    writeFileSync(
      shim,
      `#!/bin/sh\ncase "$*" in\n  *"worktree remove"*) exit 1 ;;\nesac\n"${realGit}" "$@"\nrc=$?\ncase "$*" in\n  *"worktree add"*) exit 1 ;;\nesac\nexit $rc\n`,
    );
    chmodSync(shim, 0o755);
    process.env.PATH = `${binDir}:${origPath}`;

    assert.throws(() => createOldCheckout(repo, 'HEAD'));

    process.env.PATH = origPath;
    const wtDir = join(repo, '.worktrees');
    const leftover = existsSync(wtDir) ? readdirSync(wtDir).filter((n) => n.startsWith('fw-old-')) : [];
    assert.deepEqual(leftover, [], `leftover worktree dirs: ${leftover.join(', ')}`);

    const wtList = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repo, encoding: 'utf8' });
    const count = wtList.split('\n').filter((l) => l.startsWith('worktree ')).length;
    assert.equal(count, 1, `expected only main worktree in list, got:\n${wtList}`);
  } finally {
    process.env.PATH = origPath;
    rmSync(binDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});
