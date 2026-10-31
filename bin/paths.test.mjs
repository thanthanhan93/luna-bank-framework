import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { inRoot, mdsDeep, ensureCache } from './paths.mjs';
import { tmp, put, mkrepo } from './testkit.mjs';

test('git() timeout follows BANK_GIT_TIMEOUT_MS', () => {
  const repo = mkrepo('tm-repo', 'trunk');
  const src = new URL('./paths.mjs', import.meta.url).pathname;
  const code = `import(${JSON.stringify(src)}).then(m => process.stdout.write(m.branch(${JSON.stringify(repo)})))`;
  const env = { ...process.env, BANK_GIT_TIMEOUT_MS: '1' };
  assert.equal(spawnSync('node', ['-e', code], { env, encoding: 'utf8' }).stdout, '');
  const env2 = { ...process.env };
  delete env2.BANK_GIT_TIMEOUT_MS;
  assert.equal(spawnSync('node', ['-e', code], { env: env2, encoding: 'utf8' }).stdout, 'trunk');
});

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

test('ensureCache creates .cache and a self-ignoring .gitignore once', () => {
  const b = tmp();
  assert.equal(ensureCache(b), join(b, '.cache'));
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache/.gitignore'), 'custom\n');
  assert.equal(ensureCache(b), join(b, '.cache'));
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), 'custom\n');
});
