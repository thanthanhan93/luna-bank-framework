import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, lstatSync, readlinkSync, realpathSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkEnv, runEnv } from './testkit.mjs';
import * as P from './paths.mjs';
import { HOME, ROOT } from './infra/roots.mjs';
import * as S from './skills.mjs';
import * as L from './skills-lint.mjs';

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

test('isOurs follows a symlinked bank', () => {
  const real = tmp(), dest = tmp(), via = join(tmp(), 'bankln'), d = mkSkill(real, 'a');
  symlinkSync(real, via);
  symlinkSync(realpathSync(d), join(dest, 'a'));
  assert.equal(S.isOurs(join(dest, 'a'), via), true);
  assert.equal(S.isOurs(join(dest, 'a'), tmp()), false);
  mkdirSync(join(dest, 'dir'));
  assert.equal(S.isOurs(join(dest, 'dir'), via), false);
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

const lintSkill = (md, name = 'a', scope = 'global') => {
  const bank = tmp(), d = join(bank, 'skills', scope, name);
  mkdirSync(d, { recursive: true });
  if (md !== null) writeFileSync(join(d, 'SKILL.md'), md);
  return L.lintSkills(bank, [scope]);
};
const SK = (o = {}) => { const f = { name: 'a', description: 'd', source: 'user 2026-10-31 "q"', created: '2026-10-31', ...o }; return `---\n${Object.entries(f).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nbody\n`; };

test('lintSkills: valid skill gives no errors', () => {
  assert.deepEqual(lintSkill(SK()), []);
});

test('lintSkills: description of exactly SKILL_DESC_MAX chars is accepted', () => {
  assert.deepEqual(lintSkill(SK({ description: 'x'.repeat(P.SKILL_DESC_MAX) })), []);
});

test('lintSkills: description over SKILL_DESC_MAX is an error', () => {
  assert.deepEqual(lintSkill(SK({ description: 'x'.repeat(P.SKILL_DESC_MAX + 1) })), [`skills/global/a/SKILL.md: description is ${P.SKILL_DESC_MAX + 1} chars (max ${P.SKILL_DESC_MAX})`]);
});

test('lintSkills: no frontmatter', () => {
  assert.deepEqual(lintSkill('body only\n'), ['skills/global/a/SKILL.md: missing frontmatter']);
});

test('lintSkills: missing SKILL.md', () => {
  assert.deepEqual(lintSkill(null), ['skills/global/a/SKILL.md: missing SKILL.md']);
});

test('lintSkills: SKILL.md that exists but cannot be read is unreadable, not missing', () => {
  const bank = tmp(), d = join(bank, 'skills', 'global', 'a');
  mkdirSync(join(d, 'SKILL.md'), { recursive: true }); // a directory: readFileSync throws, load() returns null
  assert.deepEqual(L.lintSkills(bank, ['global']), ['skills/global/a/SKILL.md: unreadable SKILL.md']);
});

for (const k of ['name', 'description', 'source', 'created']) test(`lintSkills: missing field '${k}'`, () => {
  assert.deepEqual(lintSkill(SK({ [k]: null })), [`skills/global/a/SKILL.md: missing frontmatter field '${k}'`]);
});

test('lintSkills: name differs from folder', () => {
  assert.deepEqual(lintSkill(SK({ name: 'b' })), ["skills/global/a/SKILL.md: name 'b' does not match folder 'a'"]);
});

test('lintSkills: no name pattern, only folder equality', () => {
  assert.deepEqual(lintSkill(SK({ name: 'Weird_Name' }), 'Weird_Name'), []);
});

test('lintSkills: url source is an error', () => {
  assert.deepEqual(lintSkill(SK({ source: 'https://example.com/x' })), ['skills/global/a/SKILL.md: source must be external evidence, not a url']);
});

test('lintSkills: project scope path prefix', () => {
  assert.deepEqual(lintSkill('x\n', 'a', 'proj'), ['skills/proj/a/SKILL.md: missing frontmatter']);
});

test('lintSkills: absent skills dir gives no errors', () => {
  assert.deepEqual(L.lintSkills(tmp(), ['global', 'p']), []);
});

const mkDest = (descs) => {
  const dest = tmp();
  descs.forEach((n, i) => { const d = join(dest, `s${i}`); mkdirSync(d); writeFileSync(join(d, 'SKILL.md'), `---\nname: s${i}\ndescription: ${'x'.repeat(n)}\n---\nbody\n`); });
  return dest;
};

test('skillBudgetChars defaults to 8000', () => {
  assert.equal(L.skillBudgetChars(), 8000);
});

test('skillsWarnings warns when descriptions pass the budget', () => {
  const w = L.skillsWarnings({ bank: tmp(), dest: mkDest([4000, 4001]), system: tmp(), framework: tmp() });
  assert.equal(w.length, 1);
  assert.match(w[0], /descriptions total 8001 chars > budget 8000/);
  for (const s of ['skillListingBudgetFraction', 'skillOverrides', '4 chars/token', 'descriptions only']) assert.ok(w[0].includes(s), s);
});

test('skillsWarnings is silent at exactly the budget', () => {
  assert.deepEqual(L.skillsWarnings({ bank: tmp(), dest: mkDest([4000, 4000]), system: tmp(), framework: tmp() }), []);
});

test('skillsWarnings counts symlinked skills and skips entries without SKILL.md', () => {
  const dest = mkDest([4000]), real = tmp();
  mkdirSync(join(real, 'ln')); writeFileSync(join(real, 'ln', 'SKILL.md'), `---\nname: ln\ndescription: ${'x'.repeat(4001)}\n---\n`);
  symlinkSync(join(real, 'ln'), join(dest, 'ln'));
  mkdirSync(join(dest, 'empty'));
  assert.match(L.skillsWarnings({ bank: tmp(), dest, system: tmp(), framework: tmp() })[0], /total 8001 chars/);
});

test('skillsWarnings flags a learned skill named like a system skill', () => {
  const bank = tmp(), system = tmp(); mkSkill(bank, 'dup');
  mkdirSync(join(system, 'dup'));
  assert.deepEqual(L.skillsWarnings({ bank, dest: tmp(), system, framework: tmp() }), ['skills/global/dup: same name as a system or framework skill']);
});

test('skillsWarnings collision check covers only the scopes passed', () => {
  const bank = tmp(), system = tmp(); mkSkill(bank, 'dup');
  mkdirSync(join(bank, 'skills', 'other', 'dup'), { recursive: true });
  mkdirSync(join(system, 'dup'));
  assert.deepEqual(L.skillsWarnings({ bank, dest: tmp(), system, framework: tmp(), scopes: ['global'] }), ['skills/global/dup: same name as a system or framework skill']);
});

test('skillsWarnings flags a learned skill named like a framework skill', () => {
  const bank = tmp(), framework = tmp(); mkSkill(bank, 'dup');
  mkdirSync(join(framework, 'dup'));
  assert.deepEqual(L.skillsWarnings({ bank, dest: tmp(), system: tmp(), framework }), ['skills/global/dup: same name as a system or framework skill']);
});

test('skillsWarnings silent with no skills dir', () => {
  assert.deepEqual(L.skillsWarnings({ bank: tmp(), dest: join(tmp(), 'missing'), system: join(tmp(), 'm1'), framework: join(tmp(), 'm2') }), []);
});
