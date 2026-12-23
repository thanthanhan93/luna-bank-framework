import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installDependencySkills } from './feature/setup/dependency-install.mjs';
import { seedSystemTdd } from './feature/setup/setup-helpers.mjs';
import { BASE, mkEnv, runEnv, tmp } from './testkit.mjs';

const names = ['9router-web-search', '9router-web-fetch'];
const content = name => `---\nname: ${name}\ndescription: Offline dependency fixture\n---\n# ${name}\n`;
const skillFile = (home, name) => join(home, '.claude/skills', name, 'SKILL.md');
const snapshot = file => ({ content: readFileSync(file, 'utf8'), inode: statSync(file).ino, mtime: statSync(file).mtimeMs });

function environment() {
  const home = tmp('dependency-home-'), stubs = tmp('dependency-stubs-');
  const claude = join(stubs, 'claude');
  writeFileSync(claude, '#!/bin/sh\nexit 0\n');
  chmodSync(claude, 0o755);
  seedSystemTdd(home);
  return { home, env: mkEnv(home, {}, `${stubs}:${BASE}`) };
}

function setup(env) {
  return runEnv(env, 'setup');
}

test('offline installation and setup preserve dependencies through reruns', async () => {
  const { home, env } = environment();
  const destDir = join(home, '.claude/skills');
  const installed = await installDependencySkills({ destDir, fetchFn: /** @type {typeof fetch} */ (/** @type {unknown} */ (async (/** @type {string} */ url) => {
    const name = names.find(n => url.includes(`/${n}/SKILL.md`));
    return { ok: true, status: 200, text: async () => content(name) };
  })) });
  assert.equal(installed.ok, true, installed.errors.join('\n'));
  const first = setup(env);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(lstatSync(join(destDir, '9router-web-tool')).isSymbolicLink());
  const before = names.map(name => snapshot(skillFile(home, name)));
  assert.deepEqual(before.map(x => x.content), names.map(content));

  const second = setup(env);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.deepEqual(names.map(name => snapshot(skillFile(home, name))), before);

  const offline = setup({ ...env, BANK_DEPENDENCY_FETCH: 'fail' });
  assert.equal(offline.status, 0, offline.stdout + offline.stderr);
  assert.match(offline.stdout, /warning.*preserved existing valid version/i);
  assert.deepEqual(names.map(name => snapshot(skillFile(home, name))), before);
});

test('offline setup reports invalid or empty dependencies and continues other steps', () => {
  for (const invalid of ['invalid', 'empty']) {
    const { home, env } = environment();
    const dir = join(home, '.claude/skills', names[0]);
    mkdirSync(dir, { recursive: true });
    if (invalid === 'invalid') writeFileSync(join(dir, 'SKILL.md'), 'invalid');
    const result = setup({ ...env, BANK_DEPENDENCY_FETCH: 'fail' });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /Failed to install dependency skill/i);
    assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink());
    if (invalid === 'invalid') assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), 'invalid');
  }
});
