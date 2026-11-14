import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, prepBank, runT, runId, runDir } from '../../testkit.mjs';
import { repair } from './repair.mjs';

const run = (manifest, notes, drafts) => {
  const dir = tmp();
  mkdirSync(join(dir, 'writer'), { recursive: true });
  if (manifest) writeFileSync(join(dir, 'writer', 'manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
  for (const n of notes) { mkdirSync(join(dir, 'stage/knowledge/global'), { recursive: true }); writeFileSync(join(dir, `stage/knowledge/${n}.md`), 'x'); }
  if (drafts) writeFileSync(join(dir, 'drafts.json'), JSON.stringify(drafts));
  return { dir, staged: true };
};
const has = (R, n) => existsSync(join(R.dir, `stage/knowledge/${n}.md`));
const quiet = fn => { const l = console.log, out = []; console.log = m => out.push(m); try { fn(); } finally { console.log = l; } return out; };

test('repair: orphan and skip-entry staged notes go, written notes stay', () => {
  const R = run([{ target: 'global/kept', status: 'new', claims: ['a'] }, { target: 'global/skipped', status: 'skip', claims: ['b'] }], ['global/kept', 'global/skipped', 'global/orphan']);
  const out = quiet(() => assert.equal(repair(R), 0));
  assert.deepEqual([has(R, 'global/kept'), has(R, 'global/skipped'), has(R, 'global/orphan')], [true, false, false]);
  assert.deepEqual(out.sort(), ['repaired: removed orphan staged note knowledge/global/orphan.md', 'repaired: removed skip entry staged note knowledge/global/skipped.md']);
});

test('repair: a missing or malformed manifest deletes nothing', () => {
  for (const m of [null, '{not json', { not: 'array' }]) {
    const R = run(m, ['global/a']);
    quiet(() => repair(R));
    assert.ok(has(R, 'global/a'), String(m));
  }
});

test('repair: an unstaged run is left alone', () => {
  const R = { ...run([], ['global/a']), staged: false };
  quiet(() => repair(R));
  assert.ok(has(R, 'global/a'));
});

test('repair: repeated draft targets are left for verify to reject; drafts.json is not rewritten', () => {
  const d = [{ target: 't', claims: ['1'], quote: 'q' }, { target: 't', claims: ['2'], quote: 'q' }];
  const R = run([], [], d);
  const before = readFileSync(join(R.dir, 'drafts.json'), 'utf8');
  assert.deepEqual(quiet(() => repair(R)), []);
  assert.equal(readFileSync(join(R.dir, 'drafts.json'), 'utf8'), before);
});

test('repair: bank curate repair --run <id> runs through the CLI and removes an orphan staged note', () => {
  const b = prepBank();
  const id = runId(runT(b, 'curate', 'prep', '--project', 'p', '--stage').stdout), d = runDir(b, 'p');
  mkdirSync(join(d, 'writer'), { recursive: true });
  writeFileSync(join(d, 'writer', 'manifest.json'), '[]');
  mkdirSync(join(d, 'stage/knowledge/p'), { recursive: true });
  writeFileSync(join(d, 'stage/knowledge/p/orphan.md'), 'x');
  const r = runT(b, 'curate', 'repair', '--run', id);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /repaired: removed orphan staged note knowledge\/p\/orphan\.md/);
  assert.ok(!existsSync(join(d, 'stage/knowledge/p/orphan.md')));
});
