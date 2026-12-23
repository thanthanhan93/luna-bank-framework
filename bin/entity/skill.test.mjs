import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, realpathSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import {
  SKILL_DESC_MAX, SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, ARCHIVE_SKILLS_DIR,
  skillsHome, projectSkillsHome, skillsRoot, skillsDir, skillFile, skillRel, isOurs, lintSkills, skillsWarnings, readSettings, enabledPluginRoots,
  skillIndexLine, firstDescLine, fullDesc, readSkillOverrides, frameworkSkills, skillLines,
  learnedSkillItem, learnedSkills, matchCommand, commandText, runsCommand, matchCommandProblem,
} from './skill.mjs';

/** @param {string} bank @param {string} name */
const mkSkill = (bank, name) => {
  const d = join(bank, 'skills', 'global', name);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
  return d;
};

/** @param {string} fw @param {string} rel */
const mkFw = (fw, rel) => {
  const d = join(fw, rel);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'SKILL.md'), `---\nname: x\ndescription: d\n---\nbody\n`);
};

test('skillsHome: CLAUDE_CONFIG_DIR wins, else home/.claude/skills', () => {
  assert.equal(skillsHome({ CLAUDE_CONFIG_DIR: '/x/cfg' }, '/h'), '/x/cfg/skills');
  assert.equal(skillsHome({}, '/h'), '/h/.claude/skills');
  assert.equal(skillsHome({ CLAUDE_CONFIG_DIR: '' }, '/h'), '/h/.claude/skills');
});

test('projectSkillsHome: checkout/.claude/skills, independent of CLAUDE_CONFIG_DIR', () => {
  assert.equal(projectSkillsHome('/c/repo'), '/c/repo/.claude/skills');
});

test('skillsHome and readSkillOverrides: the injected env decides, process.env CLAUDE_CONFIG_DIR is ignored', () => {
  const prev = process.env.CLAUDE_CONFIG_DIR, home = tmp(), cwd = tmp();
  mkdirSync(join(home, '.claude'), { recursive: true });
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ skillOverrides: { h: 'off' } }));
  process.env.CLAUDE_CONFIG_DIR = '/sentinel';
  try {
    assert.equal(skillsHome({}, '/h'), '/h/.claude/skills');
    assert.equal(skillsHome({ CLAUDE_CONFIG_DIR: '/x/cfg' }, '/h'), '/x/cfg/skills');
    assert.deepEqual(readSkillOverrides({}, home, cwd), { h: 'off' });
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev;
  }
});

test('readSkillOverrides: CLAUDE_CONFIG_DIR in the injected env is the user settings dir', () => {
  const d = tmp();
  writeFileSync(join(d, 'settings.json'), JSON.stringify({ skillOverrides: { z: 'off' } }));
  assert.deepEqual(readSkillOverrides({ CLAUDE_CONFIG_DIR: d }, tmp(), tmp()), { z: 'off' });
});

test('path joins: skillsRoot, skillsDir, skillFile, skillRel', () => {
  assert.equal(skillsRoot('/b'), '/b/skills');
  assert.equal(skillsDir('p', '/b'), '/b/skills/p');
  assert.equal(skillFile('/d', 'n'), '/d/n/SKILL.md');
  assert.equal(skillRel('global', 'n'), 'skills/global/n/SKILL.md');
});

test('isOurs: symlink into <bank>/skills/ (live or dangling) is ours; others are not', () => {
  const bank = tmp(), dest = tmp(), d = mkSkill(bank, 'a');
  symlinkSync(d, join(dest, 'a'));
  symlinkSync(join(bank, 'skills', 'global', 'gone'), join(dest, 'gone'));
  symlinkSync(tmp(), join(dest, 'foreign'));
  mkdirSync(join(dest, 'dir'));
  assert.equal(isOurs(join(dest, 'a'), bank), true);
  assert.equal(isOurs(join(dest, 'gone'), bank), true);
  assert.equal(isOurs(join(dest, 'foreign'), bank), false);
  assert.equal(isOurs(join(dest, 'dir'), bank), false);
  assert.equal(isOurs(join(dest, 'missing'), bank), false);
});

test('isOurs follows a symlinked bank', () => {
  const real = tmp(), dest = tmp(), via = join(tmp(), 'bankln'), d = mkSkill(real, 'a');
  symlinkSync(real, via);
  symlinkSync(realpathSync(d), join(dest, 'a'));
  assert.equal(isOurs(join(dest, 'a'), via), true);
  assert.equal(isOurs(join(dest, 'a'), tmp()), false);
  mkdirSync(join(dest, 'dir'));
  assert.equal(isOurs(join(dest, 'dir'), via), false);
});

test('skillIndexLine: clips only the description, keeps the path whole', () => {
  assert.equal(skillIndexLine('n', 'short', '/f/SKILL.md'), '- n: short (/f/SKILL.md)');
  const line = skillIndexLine('n', 'x'.repeat(SKILL_DESC_MAX + 50), '/f/SKILL.md');
  assert.ok(line.endsWith(' (/f/SKILL.md)'));
  assert.ok(line.length < SKILL_DESC_MAX + 50);
});

test('firstDescLine: inline, quoted, folded block, missing', () => {
  assert.equal(firstDescLine('---\nname: a\ndescription: Hello there\n---\n'), 'Hello there');
  assert.equal(firstDescLine('---\ndescription: "Quoted one"\n---\n'), 'Quoted one');
  assert.equal(firstDescLine('---\ndescription: >\n  First folded.\n  Second.\n---\n'), 'First folded.');
  assert.equal(firstDescLine('---\nname: a\n---\n'), '');
  assert.equal(firstDescLine('no frontmatter'), '');
});

/** @param {string | null} md */
const lintSkill = (md, name = 'a', scope = 'global') => {
  const bank = tmp(), d = join(bank, 'skills', scope, name);
  mkdirSync(d, { recursive: true });
  if (md !== null) writeFileSync(join(d, 'SKILL.md'), md);
  return lintSkills(bank, [scope]);
};
const SK = (o = {}) => { const f = { name: 'a', description: '"d"', source: 'user 2026-10-31 "q"', created: '2026-10-31', ...o }; return `---\n${Object.entries(f).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nbody\n`; };

test('lintSkills: valid skill gives no errors', () => {
  assert.deepEqual(lintSkill(SK()), []);
});

test('lintSkills: description of exactly 250 chars is accepted; 251 is rejected', () => {
  assert.deepEqual(lintSkill(SK({ description: `"${'x'.repeat(250)}"` })), []);
  assert.deepEqual(lintSkill(SK({ description: `"${'x'.repeat(251)}"` })), [`skills/global/a/SKILL.md: description is 251 chars (max 250)`]);
});

const NOT_QUOTED = 'skills/global/a/SKILL.md: description must be one line in double quotes, with no " or \\ inside';
for (const [label, d] of [['bare with a colon', 'Running x: do y'], ['single-quoted', "'Running x'"], ['block scalar', '>\n  one\n  two'],
  ['inner double quote', '"say "hi" now"'], ['backslash', '"C:\\x"']]) test(`lintSkills: description ${label} is an error`, () => {
  assert.deepEqual(lintSkill(SK({ description: d })), [NOT_QUOTED]);
});

test('lintSkills: no frontmatter', () => {
  assert.deepEqual(lintSkill('body only\n'), ['skills/global/a/SKILL.md: missing frontmatter']);
});

test('lintSkills: missing SKILL.md', () => {
  assert.deepEqual(lintSkill(null), ['skills/global/a/SKILL.md: missing SKILL.md']);
});

test('lintSkills: SKILL.md that exists but cannot be read is unreadable, not missing', () => {
  const bank = tmp(), d = join(bank, 'skills', 'global', 'a');
  mkdirSync(join(d, 'SKILL.md'), { recursive: true });
  assert.deepEqual(lintSkills(bank, ['global']), ['skills/global/a/SKILL.md: unreadable SKILL.md']);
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
  assert.deepEqual(lintSkills(tmp(), ['global', 'p']), []);
});

/** @param {string} bank @param {number[]} descs */
const mkDest = (bank, descs) => {
  const dest = join(bank, 'listing');
  descs.forEach((n, i) => { const d = join(dest, `s${i}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'SKILL.md'), `---\nname: s${i}\ndescription: ${'x'.repeat(n)}\n---\nbody\n`); });
  return dest;
};

const fwDirs = (/** @type {string} */ d) => /** @type {string[]} */ (/** @type {unknown} */ (d));

/** @param {string} dest @param {string} name @param {string} extra */
const addSkill = (dest, name, extra = '') => {
  mkdirSync(join(dest, name), { recursive: true });
  writeFileSync(join(dest, name, 'SKILL.md'), `---\nname: ${name}\ndescription: dd\n${extra}---\nbody\n`);
};

test('skillsWarnings: total over budget warns with total, budget, source and remedy', () => {
  const bank = tmp();
  const w = skillsWarnings({ bank, dest: mkDest(bank, [6000, 6001]), system: tmp(), framework: fwDirs(tmp()), budget: '12000' });
  assert.equal(w.length, 1);
  assert.match(w[0], /listed skills total 12013 chars .* > budget 12000 \(SLASH_COMMAND_TOOL_CHAR_BUDGET in the Claude settings env\)/);
  for (const s of ['set SLASH_COMMAND_TOOL_CHAR_BUDGET in the settings env to at least 12013', 'skillOverrides']) assert.ok(w[0].includes(s), s);
});

test('skillsWarnings: unset budget uses the harness fallback 8000 and says so', () => {
  const bank = tmp();
  const w = skillsWarnings({ bank, dest: mkDest(bank, [4000, 4000]), system: tmp(), framework: fwDirs(tmp()) });
  assert.equal(w.length, 1);
  assert.match(w[0], /total 8012 chars .* > budget 8000 \(SLASH_COMMAND_TOOL_CHAR_BUDGET is unset in the Claude settings env, so the harness fallback 8000\)/);
  assert.deepEqual(skillsWarnings({ bank, dest: mkDest(bank, [3988, 4000]), system: tmp(), framework: fwDirs(tmp()) }), []);
});

test('skillsWarnings counts every skill the harness lists, not only bank skills', () => {
  const bank = tmp(), outside = tmp(), dest = mkDest(bank, [100]);
  mkdirSync(join(outside, 'ext')); writeFileSync(join(outside, 'ext', 'SKILL.md'), `---\nname: ext\ndescription: ${'x'.repeat(15000)}\n---\nbody\n`);
  symlinkSync(join(outside, 'ext'), join(dest, 'ext'));
  assert.deepEqual(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), budget: '100000' }), []);
  assert.match(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), budget: '15000' })[0], /total 15113 chars/);
});

test('skillsWarnings counts framework skills once and enabled plugin skills and commands', () => {
  const bank = tmp(), dest = tmp(), fw = tmp(), pl = tmp();
  addSkill(fw, 'fw');
  symlinkSync(join(fw, 'fw'), join(dest, 'fw'));
  addSkill(join(pl, 'skills'), 'ps');
  mkdirSync(join(pl, 'commands')); writeFileSync(join(pl, 'commands', 'pc.md'), '---\ndescription: dd\n---\nbody\n');
  const plugins = { roots: [{ name: 'p', root: pl }], missing: ['gone@m'] };
  const w = skillsWarnings({ bank, dest, system: tmp(), framework: [fw], budget: '1', plugins });
  assert.match(w[0], /total 28 chars/);
  assert.ok(w[0].includes('not counted: plugin gone@m'));
});

test('skillsWarnings is silent at exactly the budget', () => {
  const bank = tmp();
  assert.deepEqual(skillsWarnings({ bank, dest: mkDest(bank, [10000, 10000]), system: tmp(), framework: fwDirs(tmp()), budget: '20012' }), []);
});

test('skillsWarnings counts symlinked skills and skips entries without SKILL.md', () => {
  const bank = tmp(), dest = mkDest(bank, [10000]), real = join(bank, 'real-skills');
  mkdirSync(join(real, 'ln'), { recursive: true }); writeFileSync(join(real, 'ln', 'SKILL.md'), `---\nname: ln\ndescription: ${'x'.repeat(10001)}\n---\n`);
  symlinkSync(join(real, 'ln'), join(dest, 'ln'));
  mkdirSync(join(dest, 'empty'));
  assert.match(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), budget: '20000' })[0], /total 20013 chars/);
});

test('skillsWarnings counts a block-scalar description in full', () => {
  const bank = tmp(), dest = mkDest(bank, [10000]), d = join(dest, 'blk');
  mkdirSync(d); writeFileSync(join(d, 'SKILL.md'), `---\nname: blk\ndescription: >-\n  ${'x'.repeat(5000)}\n\n  ${'y'.repeat(5001)}\n---\nbody\n`);
  assert.match(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), budget: '20000' })[0], /total 20015 chars/);
});

test('skillsWarnings skips skills with disable-model-invocation: true', () => {
  const bank = tmp(), dest = mkDest(bank, [10000, 10000]), d = join(dest, 'off');
  mkdirSync(d); writeFileSync(join(d, 'SKILL.md'), `---\nname: off\ndescription: ${'x'.repeat(500)}\ndisable-model-invocation: true\n---\nbody\n`);
  assert.deepEqual(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), budget: '20012' }), []);
});

test('skillsWarnings: override off drops a skill, name-only drops its description', () => {
  const bank = tmp(), dest = mkDest(bank, [10000, 10000, 10000]);
  assert.equal(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), budget: '20012' }).length, 1);
  assert.deepEqual(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), overrides: { s0: 'off', s1: 'name-only' }, budget: '20012' }), []);
  assert.equal(skillsWarnings({ bank, dest, system: tmp(), framework: fwDirs(tmp()), overrides: { s0: 'on' }, budget: '20012' }).length, 1);
});

test('readSkillOverrides merges user, project and local settings, later wins', () => {
  const home = tmp(), cwd = tmp();
  mkdirSync(join(home, '.claude'), { recursive: true }); mkdirSync(join(cwd, '.claude'), { recursive: true });
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ skillOverrides: { a: 'off', b: 'off' } }));
  writeFileSync(join(cwd, '.claude', 'settings.local.json'), JSON.stringify({ skillOverrides: { b: 'on', c: 'name-only' } }));
  assert.deepEqual(readSkillOverrides({}, home, cwd), { a: 'off', b: 'on', c: 'name-only' });
});

test('readSkillOverrides reports a malformed settings file on stderr and skips it', () => {
  const home = tmp(), cwd = tmp(), file = join(cwd, '.claude', 'settings.json');
  mkdirSync(join(cwd, '.claude'), { recursive: true });
  writeFileSync(file, '{not json');
  const orig = process.stderr.write;
  let captured = '';
  process.stderr.write = s => { captured += String(s); return true; };
  let out;
  try { out = readSkillOverrides({}, home, cwd); } finally { process.stderr.write = orig; }
  assert.deepEqual(out, {});
  assert.ok(captured.includes(file), captured);
});

test('skillsWarnings flags a learned skill named like a system skill', () => {
  const bank = tmp(), system = tmp(); mkSkill(bank, 'dup');
  mkdirSync(join(system, 'dup'));
  assert.deepEqual(skillsWarnings({ bank, dest: tmp(), system, framework: fwDirs(tmp()) }), ['skills/global/dup: same name as a system or framework skill']);
});

test('skillsWarnings collision check covers only the scopes passed', () => {
  const bank = tmp(), system = tmp(); mkSkill(bank, 'dup');
  mkdirSync(join(bank, 'skills', 'other', 'dup'), { recursive: true });
  mkdirSync(join(system, 'dup'));
  assert.deepEqual(skillsWarnings({ bank, dest: tmp(), system, framework: fwDirs(tmp()), scopes: ['global'] }), ['skills/global/dup: same name as a system or framework skill']);
});

test('skillsWarnings flags a learned skill named like a framework skill', () => {
  const bank = tmp(), framework = tmp(); mkSkill(bank, 'dup');
  mkFw(framework, 'grp/dup');
  assert.deepEqual(skillsWarnings({ bank, dest: tmp(), system: tmp(), framework: fwDirs(framework) }), ['skills/global/dup: same name as a system or framework skill']);
});

test('frameworkSkills lists leaf skills only: no group folders, no walk into a skill root', () => {
  const fw = tmp();
  for (const r of ['g1/a', 'g2/b', 'c']) mkFw(fw, r);
  mkdirSync(join(fw, 'g1/a/agents'), { recursive: true }); writeFileSync(join(fw, 'g1/a/agents/x.md'), 'x');
  mkFw(fw, 'g1/a/agents/inner');
  assert.deepEqual(frameworkSkills(fwDirs(fw)).map(([n, d]) => [n, d]).sort(), [['a', join(fw, 'g1/a')], ['b', join(fw, 'g2/b')], ['c', join(fw, 'c')]]);
});

test('skillLines lists a nested framework skill with owner framework', () => {
  const fw = tmp(); mkFw(fw, 'grp/nested');
  const out = skillLines({ frameworkDir: fw, skillsHome: tmp(), systemDir: tmp() }, tmp(), ['p']);
  assert.deepEqual(out, [`nested | framework | ${join(fw, 'grp/nested/SKILL.md')} | d`]);
});

test('skillLines excludes skillsHome and systemDir symlinks pointing into ARCHIVE_SKILLS_DIR', () => {
  assert.ok(SYSTEM_SKILLS_DIR.endsWith(join('/', '.agents', 'skills')));
  assert.ok(ARCHIVE_SKILLS_DIR.endsWith(join('/', 'prompts', 'archive', 'agent-skills')));
  const fw = tmp(), home = tmp(), sys = tmp();
  const archived = join(ARCHIVE_SKILLS_DIR, 'orchestration', 'orchestrate');
  symlinkSync(archived, join(home, 'orchestrate'));
  symlinkSync(archived, join(sys, 'orchestrate-sys'));
  const out = skillLines({ frameworkDir: fw, skillsHome: home, systemDir: sys }, tmp(), ['p']);
  assert.deepEqual(out, []);
});

test('real agent-skills and commands: top level holds only group/command folders, leaf names are unique', () => {
  for (const e of readdirSync(FRAMEWORK_SKILLS_DIR, { withFileTypes: true })) {
    assert.ok(e.isDirectory(), `${e.name}: not a folder`);
    assert.ok(!existsSync(join(FRAMEWORK_SKILLS_DIR, e.name, 'SKILL.md')), `${e.name}: group folder holds SKILL.md`);
  }
  const names = frameworkSkills().map(([n]) => n);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  for (const cmd of ['curate', 'shot']) assert.ok(names.includes(cmd), `command discovered: ${cmd}`);
  for (const archived of ['pr', 'coordinator', 'orchestrate', 'orca-dispatch', 'writing-plans', 'pick-model', 'implementer-brief', 'delegate-to-subagent']) {
    assert.ok(!names.includes(archived), `archived skill must not be discovered: ${archived}`);
  }
  const listed = skillLines({ frameworkDir: [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR], skillsHome: tmp(), systemDir: tmp() }, tmp(), ['p']);
  for (const cmd of ['curate']) assert.ok(listed.some(l => l.startsWith(`${cmd} | framework |`)), `skillLines includes ${cmd}`);
  for (const archived of ['pr', 'coordinator', 'orchestrate', 'orca-dispatch', 'writing-plans', 'pick-model', 'implementer-brief', 'delegate-to-subagent']) {
    assert.ok(!listed.some(l => l.startsWith(`${archived} |`)), `archived skill must not appear in skillLines: ${archived}`);
  }
});

test('skillsWarnings silent with no skills dir', () => {
  assert.deepEqual(skillsWarnings({ bank: tmp(), dest: join(tmp(), 'missing'), system: join(tmp(), 'm1'), framework: fwDirs(join(tmp(), 'm2')) }), []);
});

test('framework skill 9router-web-tool exists and defines web search/fetch dispatch', () => {
  const p = join(FRAMEWORK_SKILLS_DIR, 'utility', '9router-web-tool', 'SKILL.md');
  assert.ok(existsSync(p), 'SKILL.md exists');
  const t = readFileSync(p, 'utf8');
  assert.match(t, /^name:\s*9router-web-tool$/m);
  const desc = fullDesc(t);
  assert.ok(desc.length > 0 && desc.length <= SKILL_DESC_MAX);
  assert.match(t, /9router-web-search/);
  assert.match(t, /9router-web-fetch/);
});


test('skillsWarnings: an unreadable skills dir is a warning, not a silent skip of the budget check', () => {
  const dest = join(tmp(), 'not-a-dir');
  writeFileSync(dest, 'x');
  const w = skillsWarnings({ bank: tmp(), dest, system: tmp(), framework: fwDirs(tmp()) });
  assert.equal(w.length, 1);
  assert.match(w[0], /cannot read/);
  assert.ok(w[0].includes(dest));
});

test('learnedSkillItem, learnedSkills, and lintSkills default scopes', () => {
  const bank = tmp();
  mkSkill(bank, 'alpha');
  mkdirSync(join(bank, 'skills', 'global', 'empty'), { recursive: true });
  mkdirSync(join(bank, 'skills', 'global', 'nofm'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'global', 'nofm', 'SKILL.md'), 'plain body\n');

  assert.equal(learnedSkillItem('alpha', bank), 'skills/global/alpha');
  assert.equal(learnedSkillItem('missing', bank), '');
  assert.equal(learnedSkillItem('bad/name', bank), '');
  assert.equal(learnedSkillItem(/** @type {string} */ (/** @type {unknown} */ (123)), bank), '');

  const list = learnedSkills(bank);
  assert.deepEqual(list.map(x => [x.scope, x.name, x.fm.name]), [['global', 'alpha', 'alpha']]);

  assert.ok(lintSkills(bank).some(e => e.includes('empty/SKILL.md: missing SKILL.md')));

  const orig = process.stderr.write;
  let captured = '';
  process.stderr.write = s => { captured += String(s); return true; };
  try { readSkillOverrides({}, tmp(), tmp()); } finally { process.stderr.write = orig; }
  assert.equal(captured, '');
});

test('matchCommand, commandText, runsCommand, matchCommandProblem', () => {
  assert.equal(matchCommand(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (null))), null);
  assert.equal(matchCommand({ 'match-command': '' }), null);
  assert.equal(matchCommand({ 'match-command': 123 }), null);
  const re = /** @type {RegExp} */ (matchCommand({ 'match-command': '^git\\s+push' }));
  assert.equal(re.flags, 'm');
  assert.equal(runsCommand(re, 'echo ok\ngit push origin main'), true);
  assert.equal(runsCommand(re, 'echo "git push"'), false);
  assert.equal(commandText('echo "hi" \'there\''), 'echo "" ""');
  assert.equal(commandText('cat <<EOF\ngit push\nEOF'), 'cat <<EOF');

  assert.equal(matchCommandProblem({}), '');
  assert.equal(matchCommandProblem({ 'match-command': 'ok' }), '');
  assert.match(matchCommandProblem({ 'match-command': '' }), /one quoted regex/);
  assert.match(matchCommandProblem({ 'match-command': 'a\nb' }), /one quoted regex/);
  assert.match(matchCommandProblem({ 'match-command': 123 }), /one quoted regex/);
  assert.match(matchCommandProblem({ 'match-command': '[' }), /not a valid regex/);
});

test('frameworkSkills depth limit (5 ok, 6 skipped) and skillLines sorting/filtering', () => {
  const fw = tmp(), cmd = tmp(), home = tmp(), sys = tmp(), bank = tmp();
  mkFw(fw, 'd1/d2/d3/d4/d5/ok5');
  mkFw(fw, 'd1/d2/d3/d4/d5/d6/too-deep');
  const fwFound = frameworkSkills(fwDirs(fw)).map(([n]) => n);
  assert.deepEqual(fwFound, ['ok5']);

  mkFw(cmd, 'my-cmd');
  mkSkill(bank, 'b-skill');
  mkdirSync(join(bank, 'skills', 'proj', 'p-skill'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'proj', 'p-skill', 'SKILL.md'), '---\nname: p-skill\ndescription: pd\n---\n');
  mkdirSync(join(bank, 'skills', 'other', 'o-skill'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'other', 'o-skill', 'SKILL.md'), '---\nname: o-skill\ndescription: od\n---\n');
  mkSkill(bank, 'same');
  mkdirSync(join(bank, 'skills', 'proj', 'same'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'proj', 'same', 'SKILL.md'), '---\nname: same\ndescription: sp\n---\n');
  mkSkill(bank, 'z-global');
  mkdirSync(join(bank, 'skills', 'proj', 'a-proj-only'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'proj', 'a-proj-only', 'SKILL.md'), '---\nname: a-proj-only\ndescription: ap\n---\n');
  mkFw(fw, 'same');
  mkFw(fw, 'a-fw');
  mkFw(fw, 'zzz-fw');
  mkdirSync(join(sys, 'same'), { recursive: true });
  writeFileSync(join(sys, 'same', 'SKILL.md'), '---\nname: same\ndescription: ss\n---\n');
  symlinkSync(join(bank, 'skills', 'other', 'o-skill'), join(home, 'o-skill'));
  symlinkSync(join(fw, 'same'), join(home, 'same-fw-link'));
  mkdirSync(join(home, 'home-sys'), { recursive: true });
  writeFileSync(join(home, 'home-sys', 'SKILL.md'), '---\nname: home-sys\ndescription: hs\n---\n');
  mkdirSync(join(sys, 'aaa-sys'), { recursive: true });
  writeFileSync(join(sys, 'aaa-sys', 'SKILL.md'), '---\nname: aaa-sys\ndescription: as\n---\n');

  const lines = skillLines({ frameworkDir: fw, commandsDir: cmd, skillsHome: home, systemDir: sys }, bank, ['global', 'proj']);
  assert.equal(lines.some(l => l.startsWith('o-skill |')), false);
  assert.equal(lines.some(l => l.startsWith('my-cmd | framework |')), true);
  assert.equal(lines.some(l => l.startsWith('home-sys | system |') && l.includes('/SKILL.md |')), true);
  assert.equal(lines.some(l => l.startsWith('aaa-sys | system |') && l.includes('/SKILL.md |')), true);
  const sameOwners = lines.filter(l => l.startsWith('same |')).map(l => l.split(' | ')[1]);
  assert.deepEqual(sameOwners, ['bank:global', 'bank:proj', 'framework', 'system']);
  const bankNames = lines.filter(l => l.includes(' | bank:')).map(l => l.split(' | ')[0]);
  assert.deepEqual(bankNames, ['a-proj-only', 'b-skill', 'p-skill', 'same', 'same', 'z-global']);
  const fwNames = lines.filter(l => l.includes(' | framework |')).map(l => l.split(' | ')[0]);
  assert.deepEqual(fwNames, ['a-fw', 'my-cmd', 'ok5', 'same', 'zzz-fw']);
  const sysNames = lines.filter(l => l.includes(' | system |')).map(l => l.split(' | ')[0]);
  assert.deepEqual(sysNames, ['aaa-sys', 'home-sys', 'same']);
  const allOwners = lines.map(l => l.split(' | ')[1].split(':')[0]);
  assert.deepEqual(allOwners, ['bank', 'bank', 'bank', 'bank', 'bank', 'bank', 'framework', 'framework', 'framework', 'framework', 'framework', 'system', 'system', 'system']);
  const inBankLines = skillLines({ frameworkDir: tmp(), skillsHome: join(bank, 'skills', 'other'), systemDir: tmp() }, bank, ['global', 'proj']);
  assert.equal(inBankLines.some(l => l.startsWith('o-skill |')), false);
});

test('skillLines lists bank skills of every passed scope', () => {
  const bank = tmp();
  mkSkill(bank, 'alpha');
  mkdirSync(join(bank, 'skills', 'proj', 'p-skill'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'proj', 'p-skill', 'SKILL.md'), '---\nname: p-skill\ndescription: pd\n---\n');
  mkdirSync(join(bank, 'skills', 'other', 'o-skill'), { recursive: true });
  writeFileSync(join(bank, 'skills', 'other', 'o-skill', 'SKILL.md'), '---\nname: o-skill\ndescription: od\n---\n');
  const owners = (/** @type {string[]} */ scopes) => skillLines({ frameworkDir: tmp(), skillsHome: tmp(), systemDir: tmp() }, bank, scopes)
    .filter(l => l.includes(' | bank:')).map(l => l.split(' | ')[1]);
  assert.deepEqual(owners(['global', 'proj', 'other']), ['bank:global', 'bank:other', 'bank:proj']);
  assert.deepEqual(owners(['global', 'proj']), ['bank:global', 'bank:proj']);
});

test('readSettings and enabledPluginRoots: budget env and enabled plugins come from the settings files, later wins', () => {
  const home = tmp(), cwd = tmp(), plug = tmp();
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true }); mkdirSync(join(cwd, '.claude'), { recursive: true });
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ env: { SLASH_COMMAND_TOOL_CHAR_BUDGET: '1', K: 'v' }, enabledPlugins: { 'a@m': true, 'b@m': true, 'c@m': false } }));
  writeFileSync(join(cwd, '.claude', 'settings.local.json'), JSON.stringify({ env: { SLASH_COMMAND_TOOL_CHAR_BUDGET: '60000' } }));
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'a@m': [{ installPath: plug }], 'c@m': [{ installPath: plug }] } }));
  const st = readSettings({}, home, cwd);
  assert.equal(st.env.SLASH_COMMAND_TOOL_CHAR_BUDGET, '60000');
  assert.equal(st.env.K, 'v');
  assert.deepEqual(enabledPluginRoots(st), { roots: [{ name: 'a', root: plug }], missing: ['b@m'] });
});
