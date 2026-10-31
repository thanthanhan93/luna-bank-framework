import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, runT, put, KN } from './testkit.mjs';
import { today } from './time.mjs';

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

// Open run of project `p` under cacheDir: status.json, units.json and a writer manifest.
const openRun = (cacheDir, id, state, manifest) => {
  const d = join(cacheDir, id);
  mkdirSync(join(d, 'writer'), { recursive: true });
  writeFileSync(join(d, 'status.json'), JSON.stringify({ state, project: 'p', at: Date.now() }));
  writeFileSync(join(d, 'units.json'), JSON.stringify({ project: 'p', run: id, files: { 'a.md': 'h' }, units: [], noise: [] }));
  if (manifest !== undefined) writeFileSync(join(d, 'writer', 'manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
  return d;
};
const STAGED_MF = [
  { target: 'demo/retry-note', status: 'new', summary: 'Retries 3x' },
  { target: 'demo/old-note', status: 'updated', summary: 'Newer text' },
  { target: 'demo/skipped-note', status: 'skip', summary: 'not worth it' },
];

test('curate-inputs: index.txt lists staged new|updated notes of another open run', async () => {
  clearLedger();
  const cacheDir = tmp();
  openRun(cacheDir, 'A', 'ready', STAGED_MF);
  const dirB = openRun(cacheDir, 'B', 'running');
  await curateInputs({ run: 'B', dir: dirB, project: 'p' }, { cacheDir }, { skillsDirs: [tmp()] });
  const idx = readFileSync(join(dirB, 'index.txt'), 'utf8');
  const block = idx.slice(idx.indexOf('## staged (unreviewed run A)'));
  assert.ok(idx.includes('## staged (unreviewed run A)'), idx);
  assert.ok(block.includes('- retry-note: Retries 3x (staged: knowledge/demo/retry-note.md)'), block);
  assert.ok(block.includes('- old-note: Newer text (staged: knowledge/demo/old-note.md)'), block);
  assert.ok(!idx.includes('skipped-note'), idx);
  assert.ok(!idx.includes('unreviewed run B'), idx);
});

test('curate-inputs: no staged block for a failed run, a missing or invalid manifest', async () => {
  clearLedger();
  const cacheDir = tmp();
  openRun(cacheDir, 'A', 'failed', STAGED_MF);
  openRun(cacheDir, 'C', 'ready'); // no manifest
  openRun(cacheDir, 'D', 'ready', '{not json');
  const dirB = openRun(cacheDir, 'B', 'running');
  await curateInputs({ run: 'B', dir: dirB, project: 'p' }, { cacheDir }, { skillsDirs: [tmp()] });
  assert.ok(!readFileSync(join(dirB, 'index.txt'), 'utf8').includes('## staged'));
});
