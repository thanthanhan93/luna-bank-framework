// Old-ref worktree checkout and git show helper. Used by: eval/methods/probe/probe.mjs, eval/methods/trigger/trigger.mjs.
import { existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

function localMmdd(date = new Date()) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}${d}`;
}

export function createOldCheckout(repoRoot = process.cwd(), ref = 'origin/main', { mmdd = localMmdd() } = {}) {
  const worktreesDir = join(repoRoot, '.worktrees');
  mkdirSync(worktreesDir, { recursive: true });
  const relPath = `.worktrees/fw-old-${mmdd}-${randomUUID().slice(0, 8)}`;
  const absPath = join(repoRoot, relPath);

  const timeout = Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000;
  if (existsSync(absPath)) {
    execFileSync('git', ['worktree', 'remove', '--force', relPath], { cwd: repoRoot, stdio: 'ignore', timeout });
  }
  execFileSync('git', ['worktree', 'add', '--detach', relPath, ref], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], timeout });

  return {
    path: absPath,
    relPath,
    remove() {
      execFileSync('git', ['worktree', 'remove', '--force', relPath], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], timeout });
    },
  };
}

export function readOldFile(repoRoot = process.cwd(), filePath, ref = 'origin/main') {
  try {
    return execFileSync('git', ['show', `${ref}:${filePath}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000,
    });
  } catch {
    return null;
  }
}
