import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, runT, put, putGuard, KN } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';

const RUN_ID = '20260101-120000-p';
// One fixture bank per file: curate-inputs.mjs pins BANK from MEMORY_BANK at first import.
const b = mkbank();
process.env.MEMORY_BANK = b;
const { curateInputs } = await import('./inputs.mjs');
const { removeGuard } = await import('../../entity/guard-removed.mjs');

const RULE = (s = '') => `---\nsummary: ${s}\nsource: src/a.ts\n---\nbody\n`;

const clearSkills = () => rmSync(join(b, 'skills'), { force: true, recursive: true });
const mkSkill = (root, rel, body) => { mkdirSync(join(root, rel), { recursive: true }); writeFileSync(join(root, rel, 'SKILL.md'), body); return join(root, rel); };
const SK = (name, desc) => `---\nname: ${name}\ndescription: ${desc}\n---\nbody\n`;
const skillsTxt = async (dir, opts) => {
  mkdirSync(dir, { recursive: true });
  await curateInputs({ run: 'r', dir, project: 'p' }, {}, opts);
  return readFileSync(join(dir, 'skills.txt'), 'utf8');
};
const emptyHome = () => ({ skillsHome: join(tmp(), 'none'), systemDir: join(tmp(), 'none'), frameworkDir: join(tmp(), 'none') });

test('curate-inputs: skills.txt lists bank, then framework, then system with owner and path', async () => {
  clearSkills();
  mkSkill(b, 'skills/global/implementer-brief', SK('implementer-brief', 'Brief an implementer. More.'));
  const frameworkDir = tmp(), systemDir = tmp();
  const fw = mkSkill(frameworkDir, 'fw-skill', SK('fw-skill', 'Framework one.'));
  const sy = mkSkill(systemDir, 'sys-skill', SK('sys-skill', 'System one.'));
  const txt = await skillsTxt(join(b, '.cache', 'curate', 'sk1'), { ...emptyHome(), frameworkDir, systemDir });
  assert.equal(txt, [
    'implementer-brief | bank:global | skills/global/implementer-brief/SKILL.md | Brief an implementer. More.',
    `fw-skill | framework | ${join(fw, 'SKILL.md')} | Framework one.`,
    `sys-skill | system | ${join(sy, 'SKILL.md')} | System one.`,
  ].map(l => `${l}\n`).join(''));
});

test('curate-inputs: same name in bank and system gives two lines; project skill owner is bank:<project>', async () => {
  clearSkills();
  mkSkill(b, 'skills/global/dup', SK('dup', 'Bank dup.'));
  mkSkill(b, 'skills/p/proj-skill', SK('proj-skill', 'Project one.'));
  const systemDir = tmp();
  const sy = mkSkill(systemDir, 'dup', SK('dup', 'System dup.'));
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk2'), { ...emptyHome(), systemDir })).split('\n').filter(Boolean);
  assert.deepEqual(lines, [
    'dup | bank:global | skills/global/dup/SKILL.md | Bank dup.',
    'proj-skill | bank:p | skills/p/proj-skill/SKILL.md | Project one.',
    `dup | system | ${join(sy, 'SKILL.md')} | System dup.`,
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
  symlinkSync(sy, join(home, 'sys-link')); // same skill also reached through systemDir
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk3'), { skillsHome: home, systemDir, frameworkDir })).split('\n').filter(Boolean);
  assert.equal(lines.filter(l => l.startsWith('mine |')).length, 1, lines.join('\n'));
  assert.equal(lines.filter(l => l.includes('| framework |')).length, 1, lines.join('\n'));
  assert.equal(lines.filter(l => l.includes('| system |')).length, 1, lines.join('\n'));
  assert.equal(lines.length, 3, lines.join('\n'));
});

test('curate-inputs: a skillsHome link to a skill nested inside a framework skill is labelled framework', async () => {
  clearSkills();
  const frameworkDir = tmp(), home = tmp();
  mkSkill(frameworkDir, 'outer', SK('outer', 'Outer.')); // framework walk stops at a SKILL.md dir, so `inner` is only reachable via home
  const inner = mkSkill(frameworkDir, 'outer/inner', SK('inner', 'Inner.'));
  symlinkSync(inner, join(home, 'inner'));
  const lines = (await skillsTxt(join(b, '.cache', 'curate', 'sk5'), { skillsHome: home, systemDir: join(tmp(), 'none'), frameworkDir })).split('\n').filter(Boolean);
  assert.deepEqual(lines.filter(l => l.startsWith('inner |')), [`inner | framework | ${join(home, 'inner', 'SKILL.md')} | Inner.`]);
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
  put(b, 'rules/p/two.md', '---\nsource: src/a.ts\n---\nbody\n'); // no summary -> ''
  const dir = join(b, '.cache', 'curate', RUN_ID);
  mkdirSync(dir, { recursive: true });
  const skillsDir = tmp();
  mkdirSync(join(skillsDir, 'my-fixture-skill'), { recursive: true });
  writeFileSync(join(skillsDir, 'my-fixture-skill', 'SKILL.md'), '---\nname: my-fixture-skill\ndescription: Use when fixing fixtures.\n---\nbody\n');

  const code = await curateInputs({ run: RUN_ID, dir, project: 'p' }, {}, { ...emptyHome(), systemDir: skillsDir });
  assert.equal(code, 0);
  assert.ok(existsSync(join(dir, 'index.txt')), 'index.txt written');
  assert.ok(existsSync(join(dir, 'rules.json')), 'rules.json written');
  assert.ok(existsSync(join(dir, 'skills.txt')), 'skills.txt written');

  const index = readFileSync(join(dir, 'index.txt'), 'utf8');
  assert.ok(index.includes('## p') && index.includes('## global'), 'index covers project + global');
  assert.ok(index.includes('- note-one: note one summary'), index);
  assert.ok(index.includes('- g-note: global note summary'), index);

  const rules = JSON.parse(readFileSync(join(dir, 'rules.json'), 'utf8'));
  assert.ok(Array.isArray(rules), 'rules.json is an array');
  const paths = rules.map(r => r.path);
  assert.deepEqual(paths, [...paths].sort(), 'rules sorted by path');
  assert.deepEqual(rules.find(r => r.path === 'rules/global/one.md'), { path: 'rules/global/one.md', summary: 'global rule summary' });
  assert.deepEqual(rules.find(r => r.path === 'rules/p/two.md'), { path: 'rules/p/two.md', summary: '' });

  const skills = readFileSync(join(dir, 'skills.txt'), 'utf8').split('\n').filter(Boolean);
  assert.ok(skills.some(l => /^my-fixture-skill \| system \| .*SKILL\.md \| Use when fixing fixtures\.$/.test(l)), skills.join(','));
});

test('curate-inputs: wired through bank curate inputs --run <id>', async () => {
  const RUN2 = '20260101-130000-p';
  const dir = join(b, '.cache', 'curate', RUN2);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'units.json'), JSON.stringify({ project: 'p', run: RUN2 }));
  const res = runT(b, 'curate', 'inputs', '--run', RUN2);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(existsSync(join(dir, 'index.txt')));
  assert.ok(existsSync(join(dir, 'rules.json')));
  assert.ok(existsSync(join(dir, 'skills.txt')));
  assert.ok(existsSync(join(dir, 'decisions-rule.txt')), 'decisions-rule.txt written');
  assert.ok(existsSync(join(dir, 'decisions-note.txt')), 'decisions-note.txt written');
});

// Fresh ledger state per test: the bank b is shared, so clear both ledger files first.
const clearLedger = () => { rmSync(join(b, 'curate', 'decisions.jsonl'), { force: true }); rmSync(join(b, 'rules', 'declined.jsonl'), { force: true }); };
const T = today();
const DEC = (o) => ({ layer: 'rule', target: 'rules/p/x.md', kind: 'new', summary: 's', reason: 'nope', claims: ['a:1:1'], src: 'work/p/log/x.md', run: '20260101-120000-p', date: T, ...o });

test('curate-inputs: writes decisions-rule.txt and decisions-note.txt (layer-filtered, header first)', async () => {
  clearLedger();
  const RUN3 = '20260101-140000-p';
  const dir = join(b, '.cache', 'curate', RUN3);
  mkdirSync(dir, { recursive: true });
  put(b, 'curate/decisions.jsonl', [
    JSON.stringify(DEC({})), // rule decline
    JSON.stringify(DEC({ target: 'rules/p/y.md', kind: 'skip', skip: 'no-evidence', summary: '', reason: 'no evidence', claims: [] })), // rule skip
    JSON.stringify(DEC({ layer: 'note', target: 'knowledge/p/n.md', kind: 'skip', skip: 'dup-note', summary: 'dup', reason: 'covered', claims: [] })), // note skip
  ].join('\n') + '\n');
  const code = await curateInputs({ run: RUN3, dir, project: 'p' }, {});
  assert.equal(code, 0);
  const ruleTxt = readFileSync(join(dir, 'decisions-rule.txt'), 'utf8');
  const noteTxt = readFileSync(join(dir, 'decisions-note.txt'), 'utf8');
  assert.match(ruleTxt, /^# decisions \(layer=rule/m, 'header first');
  assert.match(ruleTxt, /declined-new rules\/p\/x\.md/);
  assert.match(ruleTxt, /skip:no-evidence rules\/p\/y\.md/);
  assert.doesNotMatch(ruleTxt, /knowledge\/p\/n\.md/);
  assert.match(noteTxt, /^# decisions \(layer=note/m, 'header first');
  assert.match(noteTxt, /skip:dup-note knowledge\/p\/n\.md/);
  assert.doesNotMatch(noteTxt, /rules\/p\/x\.md/);
  assert.doesNotMatch(noteTxt, /rules\/p\/y\.md/);
});

test('curate-inputs: decisions-skill.txt holds skill rows only; header-only file when none', async () => {
  clearLedger();
  const dir = join(b, '.cache', 'curate', 'sk5');
  mkdirSync(dir, { recursive: true });
  await curateInputs({ run: 'sk5', dir, project: 'p' }, {}, emptyHome());
  assert.equal(readFileSync(join(dir, 'decisions-skill.txt'), 'utf8'), '# decisions (layer=skill, last 90 days, newest first; one line each)\n');
  put(b, 'curate/decisions.jsonl', [
    JSON.stringify(DEC({ layer: 'skill', target: 'skills/global/x/SKILL.md', summary: 'skill sum' })),
    JSON.stringify(DEC({})),
  ].join('\n') + '\n');
  await curateInputs({ run: 'sk5', dir, project: 'p' }, {}, emptyHome());
  const txt = readFileSync(join(dir, 'decisions-skill.txt'), 'utf8');
  assert.match(txt, /declined-new skills\/global\/x\/SKILL\.md/);
  assert.doesNotMatch(txt, /rules\/p\/x\.md/);
});

test('curate-inputs: decisions-guard.txt holds guard rows only; header-only file when none', async () => {
  clearLedger();
  const dir = join(b, '.cache', 'curate', 'gd5');
  mkdirSync(dir, { recursive: true });
  await curateInputs({ run: 'gd5', dir, project: 'p' }, {}, emptyHome());
  assert.ok(existsSync(join(dir, 'decisions-guard.txt')), 'decisions-guard.txt written');
  assert.equal(readFileSync(join(dir, 'decisions-guard.txt'), 'utf8'), '# decisions (layer=guard, last 90 days, newest first; one line each)\n');
  put(b, 'curate/decisions.jsonl', [
    JSON.stringify(DEC({ layer: 'guard', target: 'guards/global/g1/decl.json', summary: 'guard sum' })),
    JSON.stringify(DEC({})),
  ].join('\n') + '\n');
  await curateInputs({ run: 'gd5', dir, project: 'p' }, {}, emptyHome());
  const txt = readFileSync(join(dir, 'decisions-guard.txt'), 'utf8');
  assert.match(txt, /declined-new guards\/global\/g1\/decl\.json/);
  assert.doesNotMatch(txt, /rules\/p\/x\.md/);
});

const clearGuards = () => rmSync(join(b, 'guards'), { force: true, recursive: true });
const removedRows = async (run) => {
  const dir = join(b, '.cache', 'curate', run);
  mkdirSync(dir, { recursive: true });
  await curateInputs({ run, dir, project: 'p' }, {}, emptyHome());
  assert.ok(existsSync(join(dir, 'removed.json')), 'removed.json written');
  return JSON.parse(readFileSync(join(dir, 'removed.json'), 'utf8'));
};
const rmG = (id, o = {}) => removeGuard(id, { reasonClass: 'noisy', reason: 'r', who: 't', bank: b, ...o });

test('curate-inputs: removed.json is [] when no guard was removed', async () => {
  clearLedger(); clearGuards();
  assert.deepEqual(await removedRows('rm1'), []);
});

test('curate-inputs: removed.json lists a removed guard with target, class, reason, date', async () => {
  clearLedger(); clearGuards();
  putGuard(b, 'global', 'g-two');
  putGuard(b, 'global', 'g-one', { fm: { source: 'user order' } });
  rmG('g-two', { reason: 'caf\u00e9 is\nnoisy' });
  rmG('g-one', { reason: 'fires on\nevery edit' });
  const rows = await removedRows('rm2');
  assert.deepEqual(rows.map(r => r.target), ['guards/global/g-one/decl.json', 'guards/global/g-two/decl.json']);
  assert.deepEqual(rows[0], { target: 'guards/global/g-one/decl.json', id: 'g-one', scope: 'global', date: today(), class: 'noisy', reason: 'fires on every edit', lessons: ['user order'] });
  assert.equal(rows[1].reason, 'caf\u00e9 is noisy');
});

test('curate-inputs: removed.json keeps the last removal when an id was removed twice', async () => {
  clearLedger(); clearGuards();
  putGuard(b, 'global', 'g-one');
  rmG('g-one', { reason: 'first' });
  putGuard(b, 'global', 'g-one');
  rmG('g-one', { reasonClass: 'check-wrong', reason: 'second' });
  const rows = await removedRows('rm3');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].class, 'check-wrong');
  assert.equal(rows[0].reason, 'second');
});

test('curate-inputs: no ledger -> both files exist with only the header', async () => {
  clearLedger();
  const RUN4 = '20260101-150000-p';
  const dir = join(b, '.cache', 'curate', RUN4);
  mkdirSync(dir, { recursive: true });
  const code = await curateInputs({ run: RUN4, dir, project: 'p' }, {});
  assert.equal(code, 0);
  assert.equal(readFileSync(join(dir, 'decisions-rule.txt'), 'utf8'), '# decisions (layer=rule, last 90 days, newest first; one line each)\n');
  assert.equal(readFileSync(join(dir, 'decisions-note.txt'), 'utf8'), '# decisions (layer=note, last 90 days, newest first; one line each)\n');
});

test('curate-inputs: old rules/declined.jsonl is migrated first', async () => {
  clearLedger();
  const RUN5 = '20260101-160000-p';
  const dir = join(b, '.cache', 'curate', RUN5);
  mkdirSync(dir, { recursive: true });
  put(b, 'rules/declined.jsonl', JSON.stringify({ target: 'rules/p/legacy.md', kind: 'new', summary: 'legacy s', reason: 'legacy reason', src: 'work/p/log/x.md', run: '20260101-000000-p', date: T }) + '\n');
  const code = await curateInputs({ run: RUN5, dir, project: 'p' }, {});
  assert.equal(code, 0);
  const ruleTxt = readFileSync(join(dir, 'decisions-rule.txt'), 'utf8');
  assert.match(ruleTxt, /declined-new rules\/p\/legacy\.md/);
  assert.ok(!existsSync(join(b, 'rules', 'declined.jsonl')), 'legacy file removed');
  assert.ok(existsSync(join(b, 'curate', 'decisions.jsonl')), 'ledger written');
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
