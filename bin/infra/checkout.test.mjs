import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
