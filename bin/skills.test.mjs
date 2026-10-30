import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, lstatSync, readlinkSync, realpathSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './testkit.mjs';
import * as P from './paths.mjs';
const { HOME, ROOT } = P;
import * as S from './skills.mjs';

const mkSkill = (bank, name, withMd = true) => {
  const d = join(bank, 'skills', 'global', name);
  mkdirSync(d, { recursive: true });
  if (withMd) writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
  return d;
};

test('skillsHome: CLAUDE_CONFIG_DIR wins, else home/.claude/skills', () => {
  assert.equal(S.skillsHome({ CLAUDE_CONFIG_DIR: '/x/cfg' }, '/h'), '/x/cfg/skills');
  assert.equal(S.skillsHome({}, '/h'), '/h/.claude/skills');
  assert.equal(S.skillsHome({ CLAUDE_CONFIG_DIR: '' }, '/h'), '/h/.claude/skills');
});

test('paths exports SKILL_DESC_MAX === 250, SYSTEM_SKILLS_DIR === join(HOME,.agents,skills), FRAMEWORK_SKILLS_DIR === join(ROOT,agent-skills)', () => {
  assert.equal(P.SKILL_DESC_MAX, 250);
  assert.equal(P.SYSTEM_SKILLS_DIR, join(HOME, '.agents', 'skills'));
  assert.equal(P.FRAMEWORK_SKILLS_DIR, join(ROOT, 'agent-skills'));
});

test('syncSkills creates a missing link to the bank skill dir', () => {
  const bank = tmp(), dest = tmp(), d = mkSkill(bank, 'a');
  assert.deepEqual(S.syncSkills(bank, dest), [`created ${join(dest, 'a')}`]);
  assert.ok(lstatSync(join(dest, 'a')).isSymbolicLink());
  assert.equal(realpathSync(join(dest, 'a')), realpathSync(d));
});

test('syncSkills second run returns [] and changes nothing', () => {
  const bank = tmp(), dest = tmp(); mkSkill(bank, 'a');
  S.syncSkills(bank, dest);
  const before = readlinkSync(join(dest, 'a'));
  assert.deepEqual(S.syncSkills(bank, dest), []);
  assert.equal(readlinkSync(join(dest, 'a')), before);
});

test('syncSkills pre-existing identical link (EEXIST race) yields no line', () => {
  const bank = tmp(), dest = tmp(), d = mkSkill(bank, 'a');
  symlinkSync(realpathSync(d), join(dest, 'a'));
  assert.deepEqual(S.syncSkills(bank, dest), []);
});

test('syncSkills leaves a foreign real dir untouched and prints conflict', () => {
  const bank = tmp(), dest = tmp(); mkSkill(bank, 'a');
  mkdirSync(join(dest, 'a')); writeFileSync(join(dest, 'a', 'SKILL.md'), 'mine');
  assert.deepEqual(S.syncSkills(bank, dest), [`conflict ${join(dest, 'a')}`]);
  assert.ok(lstatSync(join(dest, 'a')).isDirectory());
});

test('syncSkills leaves a foreign symlink untouched and prints conflict', () => {
  const bank = tmp(), dest = tmp(), other = tmp(); mkSkill(bank, 'a');
  symlinkSync(other, join(dest, 'a'));
  assert.deepEqual(S.syncSkills(bank, dest), [`conflict ${join(dest, 'a')}`]);
  assert.equal(readlinkSync(join(dest, 'a')), other);
});

test('syncSkills removes our dangling link', () => {
  const bank = tmp(), dest = tmp(), d = mkSkill(bank, 'a');
  S.syncSkills(bank, dest);
  rmSync(d, { recursive: true });
  assert.deepEqual(S.syncSkills(bank, dest), [`removed ${join(dest, 'a')}`]);
  assert.ok(!existsSync(join(dest, 'a')) && !(() => { try { lstatSync(join(dest, 'a')); return true; } catch { return false; } })());
});

test('syncSkills keeps a foreign dangling link', () => {
  const bank = tmp(), dest = tmp(); mkSkill(bank, 'a');
  symlinkSync(join(tmp(), 'gone'), join(dest, 'zz'));
  const out = S.syncSkills(bank, dest);
  assert.ok(!out.some(l => l.startsWith('removed')));
  assert.ok(lstatSync(join(dest, 'zz')).isSymbolicLink());
});

test('syncSkills skips a folder without SKILL.md', () => {
  const bank = tmp(), dest = tmp(); mkSkill(bank, 'nomd', false);
  assert.deepEqual(S.syncSkills(bank, dest), []);
  assert.ok(!existsSync(join(dest, 'nomd')));
});

test('syncSkills prunes our dangling link when skills/global is gone', () => {
  const bank = tmp(), dest = tmp(); mkSkill(bank, 'a');
  S.syncSkills(bank, dest);
  rmSync(join(bank, 'skills'), { recursive: true });
  assert.deepEqual(S.syncSkills(bank, dest), [`removed ${join(dest, 'a')}`]);
});

test('syncSkills no skills dir and no dest: returns [] and does not create dest', () => {
  const bank = tmp(), dest = join(tmp(), 'nope', 'skills');
  assert.deepEqual(S.syncSkills(bank, dest), []);
  assert.ok(!existsSync(dest));
});

test('isOurs follows a symlinked bank', () => {
  const real = tmp(), dest = tmp(), via = join(tmp(), 'bankln'), d = mkSkill(real, 'a');
  symlinkSync(real, via);
  symlinkSync(realpathSync(d), join(dest, 'a'));
  assert.equal(S.isOurs(join(dest, 'a'), via), true);
  assert.equal(S.isOurs(join(dest, 'a'), tmp()), false);
  mkdirSync(join(dest, 'dir'));
  assert.equal(S.isOurs(join(dest, 'dir'), via), false);
});
