import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { mkrepo, g } from '../testkit.mjs';
import { repoRoot } from './git.mjs';

test('repoRoot: main checkout root from a repo cwd, empty outside', () => {
  const r = mkrepo('rr');
  assert.equal(repoRoot(r), realpathSync(r));
  assert.equal(repoRoot('/'), '');
});

test('repoRoot: worktree cwd resolves to the main checkout root', () => {
  const r = mkrepo('rr-wt');
  const wt = join(r, '.worktrees', 'feat-x');
  g(r, 'worktree', 'add', '-q', '-b', 'feat-x', wt);
  assert.equal(repoRoot(wt), realpathSync(r));
});
