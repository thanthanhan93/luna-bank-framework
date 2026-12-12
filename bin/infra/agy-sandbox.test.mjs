import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, realpathSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agySandboxProfile, sandboxed, sandboxAvailable, SANDBOX_EXEC } from './agy-sandbox.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'agy-sandbox-'));
const darwin = process.platform === 'darwin' && existsSync(SANDBOX_EXEC);

test('agySandboxProfile: allows the given dirs by real path, denies other reads and writes', () => {
  const bank = tmp();
  const link = join(tmp(), 'bank-link');
  symlinkSync(bank, link);
  const profile = agySandboxProfile({ readDirs: [link], writeDirs: [join(bank, 'run')], home: '/Users/someone' });
  assert.match(profile, /\(deny file-read\* \(require-not/);
  assert.match(profile, /\(deny file-write\* \(require-not/);
  assert.ok(profile.includes(`(subpath "${realpathSync(bank)}")`), 'read dir resolved through symlink and realpath');
  assert.ok(!profile.includes(`"${link}"`), 'symlink path itself is not used');
  const writeRule = /** @type {string} */ (profile.split('\n').find(l => l.startsWith('(deny file-write*')));
  assert.ok(writeRule.includes(`${realpathSync(bank)}/run`), 'run dir is writable');
  assert.ok(!writeRule.includes(`(subpath "${realpathSync(bank)}")`), 'bank outside the run dir is not writable');
  assert.ok(profile.includes('"/Users/someone/.gemini/antigravity-cli"'), 'agy state dir under the given home');
  assert.ok(!/subpath "\/(private\/)?(etc|tmp|var)"/.test(profile), 'no /etc, /tmp or /var subtree');
});

test('agySandboxProfile: escapes quotes and backslashes in paths', () => {
  const profile = agySandboxProfile({ readDirs: ['/no/such/a"b\\c'], home: '/h' });
  assert.ok(profile.includes('(subpath "/no/such/a\\"b\\\\c")'));
});

test('sandboxed: wraps bin and argv in sandbox-exec -p <profile>', () => {
  assert.deepEqual(sandboxed('agy', ['-p', 'x'], 'PROFILE'), { cmd: SANDBOX_EXEC, args: ['-p', 'PROFILE', 'agy', '-p', 'x'] });
});

test('sandboxAvailable: true only on darwin with sandbox-exec present', () => {
  assert.equal(sandboxAvailable('darwin', () => true), true);
  assert.equal(sandboxAvailable('darwin', () => false), false);
  assert.equal(sandboxAvailable('linux', () => true), false);
});

test('agySandboxProfile under real sandbox-exec: cat reads the allowed dir, not /etc/hosts or another tmp dir', { skip: !darwin && 'needs macOS sandbox-exec' }, () => {
  const allowed = tmp(), other = tmp();
  writeFileSync(join(allowed, 'in.txt'), 'INSIDE');
  writeFileSync(join(other, 'out.txt'), 'OUTSIDE');
  const { cmd, args } = sandboxed('/bin/cat', [], agySandboxProfile({ readDirs: [allowed] }));
  const cat = (/** @type {string} */ f) => spawnSync(cmd, [...args, f], { encoding: 'utf8' });
  const inside = cat(join(allowed, 'in.txt'));
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal(inside.stdout, 'INSIDE');
  for (const f of ['/etc/hosts', join(other, 'out.txt')]) {
    const r = cat(f);
    assert.notEqual(r.status, 0, f);
    assert.equal(r.stdout, '', f);
    assert.match(r.stderr, /Operation not permitted/, f);
  }
});
