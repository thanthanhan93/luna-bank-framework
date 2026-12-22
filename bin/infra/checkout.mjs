// Old-ref worktree checkout and git show helper. Used by: eval/methods/probe/probe.mjs, eval/methods/trigger/trigger.mjs.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { gitLongMs, gitMs } from './git.mjs';

function localMmdd(date = new Date()) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}${d}`;
}

/** @param {string} repoRoot @param {string} relPath @param {string} absPath @param {number} timeout */
function cleanupPartialCheckout(repoRoot, relPath, absPath, timeout) {
  try {
    execFileSync('git', ['worktree', 'remove', '--force', relPath], { cwd: repoRoot, stdio: 'ignore', timeout });
  } catch {}
  try {
    if (existsSync(absPath)) rmSync(absPath, { recursive: true, force: true });
  } catch {}
  try {
    execFileSync('git', ['worktree', 'prune'], { cwd: repoRoot, stdio: 'ignore', timeout });
  } catch {}
}

export function createOldCheckout(repoRoot = process.cwd(), ref = 'origin/main', { mmdd = localMmdd(), timeout = gitLongMs() } = {}) {
  const worktreesDir = join(repoRoot, '.worktrees');
  mkdirSync(worktreesDir, { recursive: true });
  const relPath = `.worktrees/fw-old-${mmdd}-${randomUUID().slice(0, 8)}`;
  const absPath = join(repoRoot, relPath);

  if (existsSync(absPath)) {
    execFileSync('git', ['worktree', 'remove', '--force', relPath], { cwd: repoRoot, stdio: 'ignore', timeout });
  }
  try {
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', relPath, ref], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
    });
  } catch (err) {
    cleanupPartialCheckout(repoRoot, relPath, absPath, timeout);
    throw err;
  }

  return {
    path: absPath,
    relPath,
    remove() {
      execFileSync('git', ['worktree', 'remove', '--force', relPath], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], timeout });
    },
  };
}

/** @param {string} repoRoot @param {string} filePath @param {string} [ref] */
export function readOldFile(repoRoot = process.cwd(), filePath = '', ref = 'origin/main') {
  try {
    return execFileSync('git', ['show', `${ref}:${filePath}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: gitMs(),
    });
  } catch {
    return null;
  }
}
