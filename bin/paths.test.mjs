import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inRoot, mdsDeep, ensureCacheIgnored, projectOf } from './paths.mjs';
import { tmp, put, mkrepo } from './testkit.mjs';

test('mdsDeep: missing dir is [] (default and soft)', () => {
  const d = join(tmp(), 'nope');
  assert.deepEqual(mdsDeep(d), []);
  assert.deepEqual(mdsDeep(d, { soft: true }), []);
});

test('mdsDeep: nested .md only, sorted, relative paths', () => {
  const r = tmp(); put(r, 'b/z.md', 'x'); put(r, 'a.md', 'x'); put(r, 'b/n.txt', 'x'); put(r, 'b/c/d.md', 'x');
  assert.deepEqual(mdsDeep(r), ['a.md', 'b/c/d.md', 'b/z.md']);
});

test('mdsDeep/inRoot: symlinked .md outside root excluded, inside root included', () => {
  const r = tmp(), out = tmp(); put(out, 'o.md', 'x'); put(r, 'real.md', 'x');
  symlinkSync(join(out, 'o.md'), join(r, 'out.md')); symlinkSync(join(r, 'real.md'), join(r, 'alias.md')); symlinkSync('/nonexistent-zzz.md', join(r, 'dangling.md'));
  assert.deepEqual(mdsDeep(r), ['alias.md', 'real.md']);
  assert.equal(inRoot(r, join(r, 'out.md')), false);
  assert.equal(inRoot(r, join(r, 'dangling.md')), false);
  assert.equal(inRoot(r, join(r, 'alias.md')), true);
});

test('mdsDeep: symlinked dir is not followed (loop safe)', () => {
  const r = tmp(), out = tmp(); put(r, 'p/real.md', 'x'); put(out, 'o.md', 'x');
  symlinkSync(join(r, 'p'), join(r, 'loop'), 'dir'); symlinkSync(out, join(r, 'ext'), 'dir');
  assert.deepEqual(mdsDeep(r), ['p/real.md']);
});

test('mdsDeep: unreadable subdir throws by default, is skipped with soft', { skip: process.getuid?.() === 0 }, () => {
  const r = tmp(); put(r, 'ok.md', 'x'); mkdirSync(join(r, 'locked')); writeFileSync(join(r, 'locked/h.md'), 'x'); chmodSync(join(r, 'locked'), 0);
  try {
    assert.throws(() => mdsDeep(r), { code: 'EACCES' });
    assert.deepEqual(mdsDeep(r, { soft: true }), ['ok.md']);
  } finally { chmodSync(join(r, 'locked'), 0o755); }
});

test('ensureCacheIgnored creates <bank>/.cache with a * .gitignore and keeps an existing one', () => {
  const b = tmp();
  assert.equal(ensureCacheIgnored(b), join(b, '.cache'));
  assert.equal(readFileSync(join(b, '.cache', '.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache', '.gitignore'), '*\nkeep\n');
  ensureCacheIgnored(b);
  assert.equal(readFileSync(join(b, '.cache', '.gitignore'), 'utf8'), '*\nkeep\n');
});

test('projectOf: live checkout via git, gone worktree via /.worktrees/, else basename', () => {
  const r = mkrepo('proj-x');
  assert.equal(projectOf(r), 'proj-x');
  assert.equal(projectOf('/gone/where/my.repo/.worktrees/feat-1/sub'), 'my.repo');
  assert.equal(projectOf('/gone/where/other'), 'other');
  assert.equal(projectOf(''), '?');
});
