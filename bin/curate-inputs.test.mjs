import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, runT, put, KN } from './testkit.mjs';

const RUN_ID = '20260101-120000-p';
// One fixture bank per file: curate-inputs.mjs pins BANK from MEMORY_BANK at first import.
const b = mkbank();
process.env.MEMORY_BANK = b;
const { curateInputs, skillNames } = await import('./curate-inputs.mjs');

const RULE = (s = '') => `---\nsummary: ${s}\nsource: src/a.ts\n---\nbody\n`;

test('curate-inputs: skillNames dedupes, sorts, counts symlinked skill dirs', () => {
  const d = tmp();
  mkdirSync(join(d, 'b-skill'), { recursive: true });
  writeFileSync(join(d, 'b-skill', 'SKILL.md'), 'x');
  mkdirSync(join(d, 'a-real'), { recursive: true });
  writeFileSync(join(d, 'a-real', 'SKILL.md'), 'x');
  symlinkSync(join(d, 'b-skill'), join(d, 'a-link')); // symlinked dir counts
  mkdirSync(join(d, 'no-skill'), { recursive: true }); // no SKILL.md: ignored
  writeFileSync(join(d, 'loose.md'), 'x'); // plain file: ignored
  assert.deepEqual(skillNames([d, d]), ['a-link', 'a-real', 'b-skill']);
});

test('curate-inputs: skills.txt line is name plus first description line (folded or missing too)', async () => {
  const dir = join(b, '.cache', 'curate', '20260101-140000-p');
  mkdirSync(dir, { recursive: true });
  const sd = tmp();
  const mk = (n, body) => { mkdirSync(join(sd, n), { recursive: true }); writeFileSync(join(sd, n, 'SKILL.md'), body); };
  mk('folded', '---\nname: folded\ndescription: >\n  First folded line.\n  Second line.\n---\nbody\n');
  mk('nodesc', '---\nname: nodesc\n---\nbody\n');
  await curateInputs({ run: '20260101-140000-p', dir, project: 'p' }, {}, { skillsDirs: [sd] });
  assert.equal(readFileSync(join(dir, 'skills.txt'), 'utf8'), 'folded: First folded line.\nnodesc: \n');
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

  const code = await curateInputs({ run: RUN_ID, dir, project: 'p' }, {}, { skillsDirs: [skillsDir] });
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
  assert.ok(skills.includes('my-fixture-skill: Use when fixing fixtures.'), skills.join(','));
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
});
