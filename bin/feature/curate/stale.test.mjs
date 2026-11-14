// Tests for staleLogs and dropUnits (seam: the two exported functions, on a run dir fixture).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync, appendFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmp, put } from '../../testkit.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { unitHash } from '../../infra/frontmatter.mjs';

// roots.mjs pins BANK at first import: set MEMORY_BANK before importing the module under test.
const bank = tmp();
process.env.MEMORY_BANK = bank;
const { staleLogs, dropUnits } = await import('./stale.mjs');
const { archiveProof } = await import('./archive.mjs');

test('cascade retains all sources across interruption and repeated retry', () => {
  for (const point of ['journal', 'drops', 'manifest', 'drafts', 'units']) {
    const R = fixture();
    writeJson(join(R.dir, 'drafts.json'), [
      { target: 'rules/x/from-a.md', claims: ['a.md:1:1', 'b.md:1:1'] },
      { target: 'rules/x/from-a.md', claims: ['a.md:2:1', 'c.md:2:1'] },
    ]);
    assert.throws(() => dropUnits(R, new Set(['a.md']), {
      afterStep: step => { if (step === point) throw new Error('interrupted'); },
    }), /interrupted/);
    const restart = { ...R, ...readJson(join(R.dir, 'units.json')), dir: R.dir };
    staleLogs(restart);
    staleLogs(restart);
    const proof = archiveProof(restart, { applied: [], declined: [] },
      readJson(join(R.dir, 'writer/manifest.json')), readJson(join(R.dir, 'drafts.json')));
    assert.ok(proof.toKeep.includes('b.md'), `live source lost after ${point}`);
    assert.deepEqual(new Set(readJson(join(R.dir, 'dropped.json'))[0].src), new Set(['a.md', 'b.md', 'c.md']));
    assert.deepEqual(readJson(join(R.dir, 'units.json')).units.map(u => u.log), ['b.md']);
  }
});

test('cascade preserves journal and units when derived file write fails', () => {
  const R = fixture();
  assert.throws(() => dropUnits(R, new Set(['a.md']), {
    afterStep: step => { if (step === 'drops') throw new Error('write failure'); },
  }), /write failure/);
  assert.deepEqual(readJson(join(R.dir, 'units.json')).units.map(u => u.log), ['a.md', 'b.md']);
  const restart = { ...R, ...readJson(join(R.dir, 'units.json')), dir: R.dir };
  staleLogs(restart);
  assert.deepEqual(readJson(join(R.dir, 'units.json')).units.map(u => u.log), ['b.md']);
});

const LOGTXT = n => `---\nsession: ${n}\n---\nFacts:\n- fact ${n}\n`;
const logPath = f => join(bank, 'work/p/log', f);

function fixture({ crossNote = false, staged = true, names = ['a.md', 'b.md'] } = {}) {
  const [A, B] = names, dir = tmp('run-'), files = {};
  for (const f of names) {
    put(bank, `work/p/log/${f}`, LOGTXT(f));
    files[f] = unitHash(LOGTXT(f));
  }
  const R = { project: 'p', run: 'r', dir, ...(staged ? { staged: true } : {}), units: names.map(log => ({ log, stub: null })), noise: [], files };
  writeJson(join(dir, 'units.json'), { project: 'p', run: 'r', units: R.units, noise: R.noise, files, ...(staged ? { staged: true } : {}) });
  const root = staged ? join(dir, 'stage') : bank;
  for (const t of ['demo/n-a', 'demo/n-b']) {
    mkdirSync(join(root, 'knowledge/demo'), { recursive: true });
    writeFileSync(join(root, `knowledge/${t}.md`), 'body\n');
  }
  mkdirSync(join(dir, 'writer'), { recursive: true });
  writeJson(join(dir, 'writer/manifest.json'), [
    { target: 'demo/n-a', status: 'new', summary: 's', claims: crossNote ? [`${B}:2:1`, `${A}:3:1`] : [`${A}:3:1`] },
    { target: 'demo/n-b', status: 'new', summary: 's', claims: [`${B}:2:1`] },
  ]);
  mkdirSync(join(dir, 'rules/x'), { recursive: true });
  writeFileSync(join(dir, 'rules/x/from-a.md'), 'draft\n');
  writeFileSync(join(dir, 'rules/x/from-b.md'), 'draft\n');
  writeJson(join(dir, 'drafts.json'), [
    { target: 'rules/x/from-a.md', claims: [`${A}:4:1`] },
    { target: 'rules/x/from-b.md', claims: [`${B}:4:1`] },
  ]);
  return R;
}

test('staleLogs: edited log is stale', () => {
  const R = fixture();
  appendFileSync(logPath('a.md'), '- more\n');
  assert.deepEqual([...staleLogs(R)], ['a.md']);
});

test('staleLogs: deleted log is stale', () => {
  const R = fixture();
  rmSync(logPath('b.md'));
  assert.ok(staleLogs(R).has('b.md'));
  assert.ok(!staleLogs(R).has('a.md'));
});

test('staleLogs: archived log found via receipt or plain archive is not stale', () => {
  const R = fixture({ names: ['c.md', 'd.md'] });
  const archDir = join(bank, 'work/p/log/archive');
  mkdirSync(archDir, { recursive: true });
  // c.md moved to archive/c-1.md, tracked in archived.json
  writeFileSync(join(archDir, 'c-1.md'), LOGTXT('c.md'));
  rmSync(logPath('c.md'));
  writeJson(join(R.dir, 'archived.json'), { 'c.md': 'c-1.md' });
  // d.md moved plain to archive/d.md without receipt
  writeFileSync(join(archDir, 'd.md'), LOGTXT('d.md'));
  rmSync(logPath('d.md'));
  assert.equal(staleLogs(R).size, 0);
});

test('staleLogs: empty R.files gives an empty set; unchanged files are not stale', () => {
  assert.equal(staleLogs({ project: 'p', files: {} }).size, 0);
  assert.equal(staleLogs({ project: 'p' }).size, 0);
  assert.equal(staleLogs(fixture()).size, 0);
});

test('staleLogs: nested log name is hashed from its bank path', () => {
  const R = fixture({ names: ['sub/a.md', 'b.md'] });
  assert.equal(staleLogs(R).size, 0);
  appendFileSync(logPath('sub/a.md'), '- more\n');
  assert.deepEqual([...staleLogs(R)], ['sub/a.md']);
});

test('dropUnits cascade: drops unit, its note and draft, rewrites files', () => {
  const R = fixture();
  const out = dropUnits(R, new Set(['a.md']));
  assert.deepEqual(out, { units: ['a.md'], notes: ['demo/n-a'], partial: [], drafts: ['rules/x/from-a.md'] });
  const u = readJson(join(R.dir, 'units.json'));
  assert.deepEqual(u.units.map(x => x.log), ['b.md']);
  assert.deepEqual(Object.keys(u.files), ['b.md']);
  assert.equal(R.units.length, 1);
  assert.deepEqual(readJson(join(R.dir, 'writer/manifest.json')).map(e => e.target), ['demo/n-b']);
  assert.deepEqual(readJson(join(R.dir, 'drafts.json')).map(d => d.target), ['rules/x/from-b.md']);
  assert.ok(!existsSync(join(R.dir, 'stage/knowledge/demo/n-a.md')));
  assert.ok(existsSync(join(R.dir, 'stage/knowledge/demo/n-b.md')));
  assert.ok(!existsSync(join(R.dir, 'rules/x/from-a.md')));
  assert.ok(existsSync(join(R.dir, 'rules/x/from-b.md')));
});

test('dropUnits staged: never removes bank note files', () => {
  const R = fixture();
  put(bank, 'knowledge/demo/n-a.md', 'bank body\n');
  dropUnits(R, new Set(['a.md']));
  assert.ok(existsSync(join(bank, 'knowledge/demo/n-a.md')));
  rmSync(join(bank, 'knowledge/demo/n-a.md'));
});

test('dropUnits cascade:false: units only, manifest and drafts untouched', () => {
  const R = fixture();
  const out = dropUnits(R, new Set(['a.md']), { cascade: false });
  assert.deepEqual(out, { units: ['a.md'], notes: [], partial: [], drafts: [] });
  assert.equal(readJson(join(R.dir, 'writer/manifest.json')).length, 2);
  assert.equal(readJson(join(R.dir, 'drafts.json')).length, 2);
  assert.ok(existsSync(join(R.dir, 'stage/knowledge/demo/n-a.md')));
  assert.deepEqual(readJson(join(R.dir, 'units.json')).units.map(x => x.log), ['b.md']);
});

test('dropUnits: note sourced from a.md and b.md stays when only a.md drops, stale claims removed', () => {
  const R = fixture({ crossNote: true });
  const out = dropUnits(R, new Set(['a.md']));
  assert.deepEqual(out.notes, []);
  assert.deepEqual(out.partial, ['knowledge/demo/n-a.md']);
  const m = readJson(join(R.dir, 'writer/manifest.json'));
  assert.deepEqual(m.map(e => e.target), ['demo/n-a', 'demo/n-b']);
  assert.deepEqual(m[0].claims, ['b.md:2:1']);
  assert.ok(existsSync(join(R.dir, 'stage/knowledge/demo/n-a.md')));
});

test('dropUnits: nested log names match claim ids', () => {
  const R = fixture({ names: ['sub/a.md', 'b.md'] });
  const out = dropUnits(R, new Set(['sub/a.md']));
  assert.deepEqual(out, { units: ['sub/a.md'], notes: ['demo/n-a'], partial: [], drafts: ['rules/x/from-a.md'] });
});

test('dropUnits: unit with a stub drops when only its stub is stale', () => {
  const R = fixture();
  R.units[0].stub = 'a-stub.md';
  R.files['a-stub.md'] = 'h';
  const out = dropUnits(R, new Set(['a-stub.md']), { cascade: false });
  assert.deepEqual(out.units, ['a.md']);
  assert.deepEqual(Object.keys(R.files), ['b.md']);
});

test('dropUnits: noise files in logs are dropped', () => {
  const R = fixture();
  R.noise = ['n.md'];
  R.files['n.md'] = 'h';
  dropUnits(R, new Set(['n.md']), { cascade: false });
  const u = readJson(join(R.dir, 'units.json'));
  assert.deepEqual(u.units.map(x => x.log), ['a.md', 'b.md']);
  assert.deepEqual(u.noise, []);
  assert.deepEqual(Object.keys(u.files).sort(), ['a.md', 'b.md']);
});

test('dropUnits: R.files empty and no manifest or drafts is a no-op', () => {
  const dir = tmp('run-');
  const R = { project: 'p', dir, units: [], noise: [], files: {} };
  writeJson(join(dir, 'units.json'), { project: 'p', units: [], noise: [], files: {} });
  assert.deepEqual(dropUnits(R, new Set()), { units: [], notes: [], partial: [], drafts: [] });
});

test('dropUnits: a drafter target escaping the run dir never deletes outside it', () => {
  const R = fixture();
  const out1 = join(R.dir, '..', 'outside-rel.txt'), out2 = join(tmp(), 'outside-abs.txt');
  writeFileSync(out1, 'keep');
  writeFileSync(out2, 'keep');
  writeJson(join(R.dir, 'drafts.json'), [
    { target: `../${out1.split('/').pop()}`, claims: ['a.md:4:1'] },
    { target: out2, claims: ['a.md:5:1'] },
  ]);
  dropUnits(R, new Set(['a.md']));
  assert.ok(existsSync(out1), 'relative escape deleted a file outside the run dir');
  assert.ok(existsSync(out2), 'absolute target deleted a file');
  rmSync(out1, { force: true });
});

test('dropUnits: a writer manifest target escaping the stage dir never deletes outside it', () => {
  const R = fixture();
  const outside = join(R.dir, '..', 'esc-note.md');
  writeFileSync(outside, 'keep');
  writeJson(join(R.dir, 'writer/manifest.json'), [{ target: '../../../esc-note', status: 'new', summary: 's', claims: ['a.md:3:1'] }]);
  dropUnits(R, new Set(['a.md']));
  assert.ok(existsSync(outside), 'manifest target escaped the note root');
  rmSync(outside, { force: true });
});
