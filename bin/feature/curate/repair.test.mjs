import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { repair, mergeDraftTargets } from './repair.mjs';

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

test('repair: repeated draft target merges claims; the non-skip entry wins over a skip entry', () => {
  const d = [
    { target: 'skills/p/s/SKILL.md', skip: 'no-evidence', reason: 'r', claims: ['c1'] },
    { target: 'rules/p/x.md', claims: ['c2'], quote: 'q' },
    { target: 'skills/p/s/SKILL.md', claims: ['c3'], quote: 'user 2026-01-01 "x"', description: 'd' },
  ];
  const { drafts, merged } = mergeDraftTargets(d);
  assert.deepEqual(merged, ['skills/p/s/SKILL.md']);
  assert.equal(drafts.length, 2);
  assert.deepEqual(drafts[0], { target: 'skills/p/s/SKILL.md', claims: ['c1', 'c3'], quote: 'user 2026-01-01 "x"', description: 'd' });
});

test('repair: two skip entries for one target stay a skip; malformed entries pass through', () => {
  const bad = { nope: 1 };
  const { drafts } = mergeDraftTargets([{ target: 't', skip: 'a', reason: 'r', claims: ['1'] }, bad, { target: 't', skip: 'b', reason: 'r2', claims: ['2'] }]);
  assert.deepEqual(drafts, [{ target: 't', skip: 'a', reason: 'r', claims: ['1', '2'] }, bad]);
});

test('repair: writes the merged drafts.json once and prints one line per target', () => {
  const R = run([], [], [{ target: 't', claims: ['1'] }, { target: 't', claims: ['2'] }, { target: 't', claims: ['3'] }]);
  const out = quiet(() => repair(R));
  assert.deepEqual(out, ['repaired: merged repeated draft target t']);
  assert.deepEqual(JSON.parse(readFileSync(join(R.dir, 'drafts.json'), 'utf8')), [{ target: 't', claims: ['1', '2', '3'] }]);
});
