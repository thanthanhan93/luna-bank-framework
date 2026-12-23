import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, runT, put, KN, putIn } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';
import { runFiles } from '../../entity/run.mjs';

const RUN_ID = '20260101-120000-p';
const b = mkbank();
process.env.MEMORY_BANK = b;
const { curateInputs } = await import('./inputs.mjs');

const RULE = (s = '') => `---\nsummary: ${s}\nsource: src/a.ts\n---\nbody\n`;

const clearSkills = () => rmSync(join(b, 'skills'), { force: true, recursive: true });
/**
 * @param {string} root
 * @param {string} rel
 * @param {string} body
 */
const mkSkill = (root, rel, body) => { mkdirSync(join(root, rel), { recursive: true }); writeFileSync(join(root, rel, 'SKILL.md'), body); return join(root, rel); };
/**
 * @param {string} name
 * @param {string} desc
 */
const SK = (name, desc) => `---\nname: ${name}\ndescription: ${desc}\n---\nbody\n`;
/**
 * @param {string} dir
 * @param {Record<string, unknown>} [opts]
 */
const skillsTxt = async (dir, opts) => {
  mkdirSync(dir, { recursive: true });
  await curateInputs({ run: 'r', dir, project: 'p' }, {}, opts);
  return readFileSync(runFiles(dir).skills, 'utf8');
};
const emptyHome = () => ({ skillsHome: join(tmp(), 'none'), systemDir: join(tmp(), 'none'), frameworkDir: join(tmp(), 'none') });

test('curate-inputs: skills.txt lists bank, then framework, then system with owner and path', async () => {
  clearSkills();
  mkSkill(b, 'skills/global/check-cases', SK('check-cases', 'Check cases before narrowing. More.'));
  const frameworkDir = tmp(), systemDir = tmp();
  const fw = mkSkill(frameworkDir, 'fw-skill', SK('fw-skill', 'Framework one.'));
  mkSkill(systemDir, 'sys-skill', SK('sys-skill', 'System one.'));
  const txt = await skillsTxt(join(b, '.cache', 'curate', 'sk1'), { ...emptyHome(), frameworkDir, systemDir });
  assert.equal(txt, [
    'check-cases | bank:global | skills/global/check-cases/SKILL.md | Check cases before narrowing. More.',
    `fw-skill | framework | ${join(fw, 'SKILL.md')} | Framework one.`,
  ].map(l => `${l}\n`).join(''));
});

test('curate-inputs: same name in bank and system gives two lines; project skill owner is bank:<project>', async () => {
  clearSkills();
  mkSkill(b, 'skills/global/dup', SK('dup', 'Bank dup.'));
  mkSkill(b, 'skills/p/proj-skill', SK('proj-skill', 'Project one.'));
  const systemDir = tmp();
  mkSkill(systemDir, 'dup', SK('dup', 'System dup.'));
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk2'), { ...emptyHome(), systemDir })).split('\n').filter(Boolean);
  assert.deepEqual(lines, [
    'dup | bank:global | skills/global/dup/SKILL.md | Bank dup.',
    'proj-skill | bank:p | skills/p/proj-skill/SKILL.md | Project one.',
  ]);
});

test('curate-inputs: skills.txt lists only global and the run project bank skills', async () => {
  clearSkills();
  mkSkill(b, 'skills/global/g1', SK('g1', 'Global.'));
  mkSkill(b, 'skills/p/p1', SK('p1', 'Project.'));
  mkSkill(b, 'skills/otherproj/o1', SK('o1', 'Other.'));
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk-scope'), emptyHome())).split('\n').filter(Boolean);
  assert.deepEqual(lines, [
    'g1 | bank:global | skills/global/g1/SKILL.md | Global.',
    'p1 | bank:p | skills/p/p1/SKILL.md | Project.',
  ]);
});

test('curate-inputs: skillsHome entries classified by realpath (ours skipped, framework, system), deduped with systemDir', async () => {
  clearSkills();
  const bankSkill = mkSkill(b, 'skills/global/mine', SK('mine', 'Mine.'));
  const frameworkDir = tmp(), systemDir = tmp(), home = tmp();
  const fw = mkSkill(frameworkDir, 'fw', SK('fw', 'Fw.'));
  const sy = mkSkill(systemDir, 'sys', SK('sys', 'Sys.'));
  symlinkSync(bankSkill, join(home, 'mine'));
  symlinkSync(fw, join(home, 'fw'));
  symlinkSync(sy, join(home, 'sys-link'));
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk3'), { skillsHome: home, systemDir, frameworkDir })).split('\n').filter(Boolean);
  assert.equal(lines.filter(l => l.startsWith('mine |')).length, 1, lines.join('\n'));
  assert.equal(lines.filter(l => l.includes('| framework |')).length, 1, lines.join('\n'));
  assert.equal(lines.filter(l => l.includes('| system |')).length, 0, lines.join('\n'));
  assert.equal(lines.length, 2, lines.join('\n'));
});

test('curate-inputs: a skillsHome link to a skill nested inside a framework skill is labelled framework', async () => {
  clearSkills();
  const frameworkDir = tmp(), home = tmp();
  mkSkill(frameworkDir, 'outer', SK('outer', 'Outer.'));
  const inner = mkSkill(frameworkDir, 'outer/inner', SK('inner', 'Inner.'));
  symlinkSync(inner, join(home, 'inner'));
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk5'), { skillsHome: home, systemDir: join(tmp(), 'none'), frameworkDir })).split('\n').filter(Boolean);
  assert.deepEqual(lines.filter(l => l.startsWith('inner |')), [`inner | framework | ${join(inner, 'SKILL.md')} | Inner.`]);
});

test('curate-inputs: skills.txt description is the first line of a folded description, empty when missing', async () => {
  clearSkills();
  const frameworkDir = tmp();
  mkSkill(frameworkDir, 'folded', '---\nname: folded\ndescription: >\n  First folded line.\n  Second line.\n---\nbody\n');
  mkSkill(frameworkDir, 'nodesc', '---\nname: nodesc\n---\nbody\n');
  const txt = await skillsTxt(join(b, '.cache', 'curate', 'sk4'), { ...emptyHome(), frameworkDir });
  const lines = txt.split('\n').filter(Boolean);
  assert.match(lines[0], /^folded \| framework \| .*SKILL\.md \| First folded line\.$/);
  assert.match(lines[1], /^nodesc \| framework \| .*SKILL\.md \| $/);
});

test('curate-inputs: writes index.txt, rules.json, skills.txt into the run dir', async () => {
  put(b, 'knowledge/p/note-one.md', KN('note one summary'));
  put(b, 'knowledge/global/g-note.md', KN('global note summary'));
  put(b, 'rules/global/one.md', RULE('global rule summary'));
  put(b, 'rules/p/two.md', '---\nsource: src/a.ts\n---\nbody\n');
  const dir = join(b, '.cache', 'curate', RUN_ID);
  mkdirSync(dir, { recursive: true });
  const skillsDir = tmp();
  mkdirSync(join(skillsDir, 'my-fixture-skill'), { recursive: true });
  writeFileSync(join(skillsDir, 'my-fixture-skill', 'SKILL.md'), '---\nname: my-fixture-skill\ndescription: Use when fixing fixtures.\n---\nbody\n');

  const code = await curateInputs({ run: RUN_ID, dir, project: 'p' }, {}, { ...emptyHome(), systemDir: skillsDir });
  assert.equal(code, 0);
  assert.ok(existsSync(runFiles(dir).index), 'index.txt written');
  assert.ok(existsSync(runFiles(dir).rules), 'rules.json written');
  assert.ok(existsSync(runFiles(dir).skills), 'skills.txt written');

  const index = readFileSync(runFiles(dir).index, 'utf8');
  assert.match(index, /search: node ".*bank\.mjs" search <terms>/);
  assert.match(index, /rg -i <terms> ".*\/knowledge"/);
  assert.ok(index.includes('## p') && index.includes('## global'), 'index covers project + global');
  assert.ok(index.includes('- note-one: note one summary'), index);
  assert.ok(index.includes('- g-note: global note summary'), index);

  /** @type {Array<{ path: string, summary: string }>} */
  const rules = JSON.parse(readFileSync(runFiles(dir).rules, 'utf8'));
  assert.ok(Array.isArray(rules), 'rules.json is an array');
  const paths = rules.map(r => r.path);
  assert.deepEqual(paths, [...paths].sort(), 'rules sorted by path');
  assert.deepEqual(rules.find(r => r.path === 'rules/global/one.md'), { path: 'rules/global/one.md', summary: 'global rule summary' });
  assert.deepEqual(rules.find(r => r.path === 'rules/p/two.md'), { path: 'rules/p/two.md', summary: '' });

  const skills = readFileSync(runFiles(dir).skills, 'utf8').split('\n').filter(Boolean);
  assert.ok(!skills.some(l => l.includes(' | system | ')), skills.join(','));
});

test('curate-inputs: wired through bank curate inputs --run <id>', async () => {
  const RUN2 = '20260101-130000-p';
  const dir = join(b, '.cache', 'curate', RUN2);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'units.json'), JSON.stringify({ project: 'p', run: RUN2 }));
  const res = runT(b, 'curate', 'inputs', '--run', RUN2);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(existsSync(runFiles(dir).index));
  assert.ok(existsSync(runFiles(dir).rules));
  assert.ok(existsSync(runFiles(dir).skills));
  assert.ok(existsSync(runFiles(dir).decisions('rule')), 'decisions-rule.txt written');
});

const clearLedger = () => { rmSync(join(b, 'curate', 'decisions.jsonl'), { force: true }); };
const T = today();
/** @param {Record<string, unknown>} o */
const DEC = (o) => ({ layer: 'rule', target: 'rules/p/x.md', kind: 'new', summary: 's', reason: 'nope', claims: ['a:1:1'], src: 'work/p/log/x.md', run: '20260101-120000-p', date: T, ...o });

test('curate-inputs: writes decisions-rule.txt (layer-filtered, header first)', async () => {
  clearLedger();
  const RUN3 = '20260101-140000-p';
  const dir = join(b, '.cache', 'curate', RUN3);
  mkdirSync(dir, { recursive: true });
  put(b, 'curate/decisions.jsonl', [
    JSON.stringify(DEC({})),
    JSON.stringify(DEC({ target: 'rules/p/y.md', kind: 'skip', skip: 'no-evidence', summary: '', reason: 'no evidence', claims: [] })),
    JSON.stringify(DEC({ layer: 'skill', target: 'skills/global/s.md', summary: 'skill sum' })),
  ].join('\n') + '\n');
  const code = await curateInputs({ run: RUN3, dir, project: 'p' }, {});
  assert.equal(code, 0);
  const ruleTxt = readFileSync(runFiles(dir).decisions('rule'), 'utf8');
  assert.match(ruleTxt, /^# decisions \(layer=rule/m, 'header first');
  assert.match(ruleTxt, /declined-new rules\/p\/x\.md/);
  assert.match(ruleTxt, /skip:no-evidence rules\/p\/y\.md/);
  assert.doesNotMatch(ruleTxt, /skills\/global\/s\.md/);
});

test('curate-inputs: decisions-skill.txt holds skill rows only; header-only file when none', async () => {
  clearLedger();
  const dir = join(b, '.cache', 'curate', 'sk5');
  mkdirSync(dir, { recursive: true });
  await curateInputs({ run: 'sk5', dir, project: 'p' }, {}, emptyHome());
  assert.equal(readFileSync(runFiles(dir).decisions('skill'), 'utf8'), '# decisions (layer=skill, last 90 days, newest first; one line each)\n');
  put(b, 'curate/decisions.jsonl', [
    JSON.stringify(DEC({ layer: 'skill', target: 'skills/global/x/SKILL.md', summary: 'skill sum' })),
    JSON.stringify(DEC({})),
  ].join('\n') + '\n');
  await curateInputs({ run: 'sk5', dir, project: 'p' }, {}, emptyHome());
  const txt = readFileSync(runFiles(dir).decisions('skill'), 'utf8');
  assert.match(txt, /declined-new skills\/global\/x\/SKILL\.md/);
  assert.doesNotMatch(txt, /rules\/p\/x\.md/);
});

test('curate-inputs: no ledger -> rule and skill files exist with only the header', async () => {
  clearLedger();
  const RUN4 = '20260101-150000-p';
  const dir = join(b, '.cache', 'curate', RUN4);
  mkdirSync(dir, { recursive: true });
  const code = await curateInputs({ run: RUN4, dir, project: 'p' }, {});
  assert.equal(code, 0);
  assert.equal(readFileSync(runFiles(dir).decisions('rule'), 'utf8'), '# decisions (layer=rule, last 90 days, newest first; one line each)\n');
  assert.equal(readFileSync(runFiles(dir).decisions('skill'), 'utf8'), '# decisions (layer=skill, last 90 days, newest first; one line each)\n');
});

test('curate-inputs: bad ledger line fails through bank curate inputs with exit 1 naming the line', () => {
  clearLedger();
  const RUN6 = '20260101-170000-p';
  const dir = join(b, '.cache', 'curate', RUN6);
  mkdirSync(dir, { recursive: true });
  put(b, 'curate/decisions.jsonl', '{not json\n');
  writeFileSync(join(dir, 'units.json'), JSON.stringify({ project: 'p', run: RUN6 }));
  const res = runT(b, 'curate', 'inputs', '--run', RUN6);
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, /bank: curate inputs: curate\/decisions\.jsonl:1:/);
});


test('curate-inputs: index covers the run project and global, not other scopes', async () => {
  rmSync(join(b, 'curate', 'decisions.jsonl'), { force: true });
  const dir = join(b, '.cache', 'curate', 'cross-scope');
  mkdirSync(dir, { recursive: true });
  for (const [scope, summary] of [['p', 'Run scope fact'], ['other', 'Other scope fact'], ['global', 'Global fact']]) {
    put(b, `knowledge/${scope}/cross-scope.md`, `---\nsummary: ${summary}\nsource: user\ncreated: 2020-01-01\n---\n`);
  }
  await curateInputs({ dir, project: 'p' }, {}, emptyHome());
  const index = readFileSync(runFiles(dir).index, 'utf8');
  assert.ok(index.includes('Run scope fact'), index);
  assert.ok(index.includes('Global fact'), index);
  assert.ok(!index.includes('Other scope fact'), index);
});

test('curate-inputs: rules, INDEX and skills cover claim-scope bank projects; a scope that is not a bank project is excluded', async () => {
  clearSkills();
  put(b, 'knowledge/other/note-o.md', KN('other note'));
  put(b, 'rules/other/rule-o.md', '---\nsource: src/a.ts\n---\nother rule body\n');
  mkSkill(b, 'skills/other/o1', SK('o1', 'Other scope skill.'));
  mkSkill(b, 'skills/ghost/g1', SK('g1', 'Ghost scope skill.'));
  const dir = join(b, '.cache', 'curate', 'claim-scope');
  mkdirSync(dir, { recursive: true });
  putIn(runFiles(dir).claimsLesson, JSON.stringify([{ id: 'a:1:1', scope: 'other' }, { id: 'g:1:1', scope: 'ghost' }]));
  const code = await curateInputs({ run: 'claim-scope', dir, project: 'p' }, {}, emptyHome());
  assert.equal(code, 0);
  const rules = JSON.parse(readFileSync(runFiles(dir).rules, 'utf8')).map((/** @type {{ path: string }} */ r) => r.path);
  assert.ok(rules.includes('rules/other/rule-o.md'), rules.join(','));
  const index = readFileSync(runFiles(dir).index, 'utf8');
  assert.ok(index.includes('## other'), index);
  assert.ok(index.includes('- note-o: other note'), index);
  assert.ok(!index.includes('## ghost'), index);
  const skills = readFileSync(runFiles(dir).skills, 'utf8').split('\n').filter(Boolean);
  assert.ok(skills.some(l => l.startsWith('o1 | bank:other |')), skills.join(','));
  assert.ok(!skills.some(l => l.startsWith('g1 |')), skills.join(','));
});

test('curate-inputs: index.txt rows carry the full summary, collapsed to one line, not clipped at 80', async () => {
  const long = 'a summary well over the eighty character session INDEX width that the curate roles must still read in full';
  put(b, 'knowledge/p/long-note.md', KN(long));
  const dir = join(b, '.cache', 'curate', '20260101-120001-p');
  mkdirSync(dir, { recursive: true });
  assert.equal(await curateInputs({ run: '20260101-120001-p', dir, project: 'p' }, {}, emptyHome()), 0);
  const index = readFileSync(runFiles(dir).index, 'utf8');
  assert.ok(index.includes(`- long-note: ${long}`), index);
  assert.ok(!index.includes('…'), 'no clipped row');
});
