import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, symlinkSync, lstatSync, readlinkSync, realpathSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkEnv, runEnv } from '../testkit.mjs';
import * as S from './skills-sync.mjs';

const mkSkill = (bank, name, withMd = true) => {
  const d = join(bank, 'skills', 'global', name);
  mkdirSync(d, { recursive: true });
  if (withMd) writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
  return d;
};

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

test('syncSkills relinks our link that points at another bank skill dir', () => {
  const bank = tmp(), dest = tmp(), d = mkSkill(bank, 'a');
  const old = join(bank, 'skills', 'proj', 'a'); mkdirSync(old, { recursive: true });
  symlinkSync(realpathSync(old), join(dest, 'a'));
  assert.deepEqual(S.syncSkills(bank, dest), [`relinked ${join(dest, 'a')}`]);
  assert.equal(realpathSync(join(dest, 'a')), realpathSync(d));
  assert.deepEqual(S.syncSkills(bank, dest), []);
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

test('mkEnv drops CLAUDE_CONFIG_DIR and pins HOME', () => {
  const home = tmp(), prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = '/sentinel/cfg';
  try {
    const env = mkEnv(home);
    assert.equal(env.CLAUDE_CONFIG_DIR, undefined);
    assert.equal(env.HOME, home);
  } finally { if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev; }
});

test('skills-sync links global skills into CLAUDE_CONFIG_DIR/skills', () => {
  const home = tmp(), cfg = tmp(), bank = tmp();
  mkSkill(bank, 'alpha');
  const r = runEnv(mkEnv(home, { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg }), 'skills-sync');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^created /);
  assert.equal(realpathSync(join(cfg, 'skills', 'alpha')), join(realpathSync(bank), 'skills', 'global', 'alpha'));
  assert.equal(existsSync(join(home, '.claude', 'skills')), false);
});

test('skills-sync without CLAUDE_CONFIG_DIR uses HOME/.claude/skills', () => {
  const home = tmp(), bank = tmp();
  mkSkill(bank, 'alpha');
  const r = runEnv(mkEnv(home, { MEMORY_BANK: bank }), 'skills-sync');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /created /);
  assert.equal(lstatSync(join(home, '.claude', 'skills', 'alpha')).isSymbolicLink(), true);
});

test('skills-sync second run prints nothing', () => {
  const home = tmp(), cfg = tmp(), bank = tmp();
  mkSkill(bank, 'alpha');
  const env = mkEnv(home, { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg });
  runEnv(env, 'skills-sync');
  const r = runEnv(env, 'skills-sync');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
});

test('skills-sync with no bank exits 0 silently', () => {
  const home = tmp(), cfg = tmp();
  const r = runEnv(mkEnv(home, { MEMORY_BANK: join(tmp(), 'missing'), CLAUDE_CONFIG_DIR: cfg }), 'skills-sync');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(join(cfg, 'skills')), false);
});

test('skills-sync prints conflict and exits 0 for a foreign entry', () => {
  const home = tmp(), cfg = tmp(), bank = tmp();
  mkSkill(bank, 'alpha');
  mkdirSync(join(cfg, 'skills', 'alpha'), { recursive: true });
  const r = runEnv(mkEnv(home, { MEMORY_BANK: bank, CLAUDE_CONFIG_DIR: cfg }), 'skills-sync');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^conflict .*alpha/);
  assert.equal(lstatSync(join(cfg, 'skills', 'alpha')).isDirectory(), true);
  assert.equal((r.stdout + r.stderr).split('\n').filter(l => l.startsWith('conflict ')).length, 1);
});

// Project pass: bank skills/<project>/<name> linked into a checkout's .claude/skills.
const mkProjSkill = (bank, proj, name, withMd = true) => {
  const d = join(bank, 'skills', proj, name);
  mkdirSync(d, { recursive: true });
  if (withMd) writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
  return d;
};

test('syncProjectSkills creates a link for skills/<project>/<name>', () => {
  const bank = tmp(), dest = tmp(), d = mkProjSkill(bank, 'proj', 'a');
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), [`created ${join(dest, 'a')}`]);
  assert.equal(realpathSync(join(dest, 'a')), realpathSync(d));
});

test('syncProjectSkills second run returns []', () => {
  const bank = tmp(), dest = tmp(); mkProjSkill(bank, 'proj', 'a');
  S.syncProjectSkills(bank, 'proj', dest);
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), []);
});

test('syncProjectSkills leaves a real dir at dest/<name> untouched and prints conflict', () => {
  const bank = tmp(), dest = tmp(); mkProjSkill(bank, 'proj', 'a');
  mkdirSync(join(dest, 'a')); writeFileSync(join(dest, 'a', 'SKILL.md'), 'mine');
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), [`conflict ${join(dest, 'a')}`]);
  assert.ok(lstatSync(join(dest, 'a')).isDirectory());
  assert.equal(readFileSync(join(dest, 'a', 'SKILL.md'), 'utf8'), 'mine');
});

test('syncProjectSkills leaves a foreign symlink untouched and prints conflict', () => {
  const bank = tmp(), dest = tmp(), other = tmp(); mkProjSkill(bank, 'proj', 'a');
  symlinkSync(other, join(dest, 'a'));
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), [`conflict ${join(dest, 'a')}`]);
  assert.equal(readlinkSync(join(dest, 'a')), other);
});

test('syncProjectSkills removes a dangling bank-owned link', () => {
  const bank = tmp(), dest = tmp(), d = mkProjSkill(bank, 'proj', 'a');
  S.syncProjectSkills(bank, 'proj', dest);
  rmSync(d, { recursive: true });
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), [`removed ${join(dest, 'a')}`]);
  assert.equal(lstatSync(join(dest, 'a'), { throwIfNoEntry: false }), undefined);
});

test('syncProjectSkills gives no link to a skill of another project', () => {
  const bank = tmp(), dest = tmp(); mkProjSkill(bank, 'proj', 'a'); mkProjSkill(bank, 'other', 'b');
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), [`created ${join(dest, 'a')}`]);
  assert.equal(existsSync(join(dest, 'b')), false);
});

test('syncProjectSkills: a name shared with a global skill links into the project dest only', () => {
  const bank = tmp(), globalDest = tmp(), projDest = tmp();
  mkSkill(bank, 'a');
  const proj = mkProjSkill(bank, 'proj', 'a');
  assert.deepEqual(S.syncSkills(bank, globalDest), [`created ${join(globalDest, 'a')}`]);
  const globalTarget = readlinkSync(join(globalDest, 'a'));
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', projDest), [`created ${join(projDest, 'a')}`]);
  assert.equal(realpathSync(join(projDest, 'a')), realpathSync(proj));
  assert.equal(readlinkSync(join(globalDest, 'a')), globalTarget);
});

test('syncProjectSkills skips a folder without SKILL.md', () => {
  const bank = tmp(), dest = tmp(); mkProjSkill(bank, 'proj', 'nomd', false);
  assert.deepEqual(S.syncProjectSkills(bank, 'proj', dest), []);
  assert.equal(existsSync(join(dest, 'nomd')), false);
});
