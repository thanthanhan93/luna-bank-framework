import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, chmodSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { inRoot } from './roots.mjs';
import { mdsDeep, realOrSelf, underDir } from './fs.mjs';
import { tmp, put, mkrepo } from '../testkit.mjs';

test('git() timeout follows BANK_GIT_TIMEOUT_MS', () => {
  const repo = mkrepo('tm-repo', 'trunk');
  const src = new URL('./git.mjs', import.meta.url).pathname;
  const code = `import(${JSON.stringify(src)}).then(m => process.stdout.write(m.branch(${JSON.stringify(repo)})))`;
  const env = { ...process.env, BANK_GIT_TIMEOUT_MS: '1' };
  assert.equal(spawnSync('node', ['-e', code], { env, encoding: 'utf8' }).stdout, '');
  const env2 = { ...process.env };
  delete env2.BANK_GIT_TIMEOUT_MS;
  assert.equal(spawnSync('node', ['-e', code], { env: env2, encoding: 'utf8' }).stdout, 'trunk');
});

test('gitMs and gitLongMs read their env, else 2000 and 60000', async () => {
  const { gitMs, gitLongMs } = await import('./git.mjs');
  const prevShort = process.env.BANK_GIT_TIMEOUT_MS;
  const prevLong = process.env.BANK_GIT_LONG_TIMEOUT_MS;
  try {
    delete process.env.BANK_GIT_TIMEOUT_MS;
    delete process.env.BANK_GIT_LONG_TIMEOUT_MS;
    assert.equal(gitMs(), 2000);
    assert.equal(gitLongMs(), 60000);
    process.env.BANK_GIT_TIMEOUT_MS = '1500';
    process.env.BANK_GIT_LONG_TIMEOUT_MS = '30000';
    assert.equal(gitMs(), 1500);
    assert.equal(gitLongMs(), 30000);
  } finally {
    if (prevShort === undefined) delete process.env.BANK_GIT_TIMEOUT_MS; else process.env.BANK_GIT_TIMEOUT_MS = prevShort;
    if (prevLong === undefined) delete process.env.BANK_GIT_LONG_TIMEOUT_MS; else process.env.BANK_GIT_LONG_TIMEOUT_MS = prevLong;
  }
});

test('gitMs and gitLongMs: fraction and negative env fall back to 2000 and 60000', async () => {
  const { gitMs, gitLongMs } = await import('./git.mjs');
  const prevShort = process.env.BANK_GIT_TIMEOUT_MS;
  const prevLong = process.env.BANK_GIT_LONG_TIMEOUT_MS;
  try {
    process.env.BANK_GIT_TIMEOUT_MS = '2.5';
    process.env.BANK_GIT_LONG_TIMEOUT_MS = '-1';
    assert.equal(gitMs(), 2000);
    assert.equal(gitLongMs(), 60000);
  } finally {
    if (prevShort === undefined) delete process.env.BANK_GIT_TIMEOUT_MS; else process.env.BANK_GIT_TIMEOUT_MS = prevShort;
    if (prevLong === undefined) delete process.env.BANK_GIT_LONG_TIMEOUT_MS; else process.env.BANK_GIT_LONG_TIMEOUT_MS = prevLong;
  }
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

test('BANK: MEMORY_BANK wins, else the config link, else ~/bank', () => {
  const src = new URL('./roots.mjs', import.meta.url).pathname;
  const code = `import(${JSON.stringify(src)}).then(m => process.stdout.write(m.BANK))`;
  const bankOf = (home, mb) => {
    const env = { ...process.env, HOME: home };
    delete env.MEMORY_BANK;
    if (mb) env.MEMORY_BANK = mb;
    return spawnSync('node', ['-e', code], { env, encoding: 'utf8' }).stdout;
  };
  const linked = tmp(), target = tmp();
  mkdirSync(join(linked, '.config', 'luna-bank'), { recursive: true });
  symlinkSync(target, join(linked, '.config', 'luna-bank', 'bank'));
  assert.equal(bankOf(linked, '/x/mb'), '/x/mb');
  assert.equal(bankOf(linked), realpathSync(target));
  const empty = tmp();
  assert.equal(bankOf(empty), join(realpathSync(empty), 'bank'));
});

test('realOrSelf and underDir resolve missing tails through symlinked ancestors', () => {
  const real = tmp(), linkWrap = tmp(), fwLink = join(linkWrap, 'framework');
  mkdirSync(join(real, 'agent-skills/orchestration'), { recursive: true });
  symlinkSync(real, fwLink);
  const missingThroughLink = join(fwLink, 'agent-skills/orchestration/orchestrate');
  assert.equal(realOrSelf(missingThroughLink), join(realpathSync(real), 'agent-skills/orchestration/orchestrate'));
  assert.equal(underDir(missingThroughLink, join(real, 'agent-skills')), true);
  assert.equal(underDir(join(fwLink, 'other/orchestrate'), join(real, 'agent-skills')), false);
  assert.equal(realOrSelf('/nonexistent-root-zzz/x'), '/nonexistent-root-zzz/x');
});
