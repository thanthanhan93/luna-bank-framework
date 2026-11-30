import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, prepBank, runT, runId, runDir } from '../../testkit.mjs';
import { repair, cleanJson } from './repair.mjs';
import { parse } from '../../infra/frontmatter.mjs';
import { today } from '../../infra/time.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { putIn } from '../../testkit.mjs';

/**
 * @param {unknown} manifest
 * @param {string[]} notes
 * @param {unknown} [drafts]
 */
const run = (manifest, notes, drafts) => {
  const dir = tmp();
  mkdirSync(runFiles(dir).dir + '/write', { recursive: true });
  if (manifest) putIn(runFiles(dir).manifest, typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
  for (const n of notes) { mkdirSync(join(runFiles(dir).stage, 'knowledge/global'), { recursive: true }); writeFileSync(join(runFiles(dir).stage, `knowledge/${n}.md`), 'x'); }
  if (drafts) putIn(runFiles(dir).drafts, JSON.stringify(drafts));
  return { dir, staged: true };
};
/**
 * @param {{ dir: string }} R
 * @param {string} n
 */
const has = (R, n) => existsSync(join(runFiles(R.dir).stage, `knowledge/${n}.md`));
/** @param {() => void} fn */
const quiet = fn => {
  const l = console.log;
  /** @type {string[]} */
  const out = [];
  console.log = m => out.push(m);
  try { fn(); } finally { console.log = l; }
  return out;
};

test('repair: orphan and skip-entry staged notes go, written notes stay', () => {
  const R = run([{ target: 'global/kept', status: 'updated', claims: ['a'] }, { target: 'global/skipped', status: 'skip', claims: ['b'] }], ['global/kept', 'global/skipped', 'global/orphan']);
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

test('repair: repeated draft targets merge into one entry: claims union, first non-skip entry wins, a skip only when all skip', () => {
  const d = [
    { target: 't', claims: ['1'], quote: 'q1', summary: 's1' },
    { target: 'u', claims: ['9'], skip: 'covered' },
    { target: 't', claims: ['2', '1'], quote: 'q2', summary: 's2' },
    { target: 'u', claims: ['8'], skip: 'covered' },
    { target: 'v', claims: ['5'], skip: 'covered', reason: 'r' },
    { target: 'v', claims: ['6'], quote: 'q6', summary: 's6' },
  ];
  const R = run([], [], d);
  const out = quiet(() => repair(R));
  assert.deepEqual(out.sort(), ['repaired: merged repeated draft target t', 'repaired: merged repeated draft target u', 'repaired: merged repeated draft target v']);
  /** @type {Array<{ target: string, claims: string[], quote?: string, skip?: string }>} */
  const got = JSON.parse(readFileSync(runFiles(R.dir).drafts, 'utf8'));
  assert.deepEqual(got.map(x => x.target), ['t', 'u', 'v']);
  assert.deepEqual(got[0], { target: 't', claims: ['1', '2'], quote: 'q1', summary: 's1' });
  assert.deepEqual(got[1].claims, ['9', '8']);
  assert.deepEqual([got[2].quote, got[2].skip, got[2].claims], ['q6', undefined, ['5', '6']]);
});

test('repair: a claim id repeated inside one manifest entry is listed once; entries and distinct ids stay', () => {
  const m = [
    { target: 'global/a', status: 'updated', claims: ['x:1:1', 'x:2:1', 'x:1:1'], summary: 's' },
    { target: 'global/b', status: 'skip', reason: 'thin', claims: ['x:3:1'], summary: 's' },
  ];
  const R = run(m, ['global/a']);
  const out = quiet(() => assert.equal(repair(R), 0));
  /** @type {Array<{ target: string, claims: string[] }>} */
  const got = JSON.parse(readFileSync(runFiles(R.dir).manifest, 'utf8'));
  assert.deepEqual(got.map(x => x.claims), [['x:1:1', 'x:2:1'], ['x:3:1']]);
  assert.deepEqual(got.map(x => x.target), ['global/a', 'global/b']);
  assert.ok(out.includes('repaired: removed repeated claim id x:1:1 in writer entry global/a'), out.join('|'));
});

test('repair: a manifest with no repeated claim id is left byte-identical', () => {
  const R = run([{ target: 'global/a', status: 'updated', claims: ['x:1:1'], summary: 's' }], ['global/a']);
  const before = readFileSync(runFiles(R.dir).manifest, 'utf8');
  quiet(() => repair(R));
  assert.equal(readFileSync(runFiles(R.dir).manifest, 'utf8'), before);
});

test('repair: distinct draft targets leave drafts.json byte-identical', () => {
  const R = run([], [], [{ target: 'a', claims: ['1'] }, { target: 'b', claims: ['2'] }]);
  const before = readFileSync(runFiles(R.dir).drafts, 'utf8');
  assert.deepEqual(quiet(() => repair(R)), []);
  assert.equal(readFileSync(runFiles(R.dir).drafts, 'utf8'), before);
});

test('repair: bank curate repair --run <id> runs through the CLI and removes an orphan staged note', () => {
  const b = prepBank();
  const id = runId(runT(b, 'curate', 'prep', '--project', 'p', '--stage').stdout), d = runDir(b, 'p');
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  putIn(runFiles(d).manifest, '[]');
  mkdirSync(join(runFiles(d).stage, 'knowledge/p'), { recursive: true });
  writeFileSync(join(runFiles(d).stage, 'knowledge/p/orphan.md'), 'x');
  const r = runT(b, 'curate', 'repair', '--run', id);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /repaired: removed orphan staged note knowledge\/p\/orphan\.md/);
  assert.ok(!existsSync(join(runFiles(d).stage, 'knowledge/p/orphan.md')));
});

test('cleanJson: strips a code fence or trailing prose around one JSON value; gives up on a second value', () => {
  assert.equal(cleanJson('{"a":1} trailing words'), '{"a":1}\n');
  assert.equal(cleanJson('```json\n[{"t":"x"}]\n```'), '[{"t":"x"}]\n');
  assert.equal(cleanJson('Output:\n```\n[1]\n```\nthanks'), '[1]\n');
  assert.equal(cleanJson('[{"q":"a ] b }"}] note'), '[{"q":"a ] b }"}]\n');
  assert.equal(cleanJson('[1] [2]'), null);
  assert.equal(cleanJson('{"a":1}\n{"a":2}'), null);
  assert.equal(cleanJson('```json\n[1]\n```\n```json\n[2]\n```'), null);
  assert.equal(cleanJson('[1]'), null);
  assert.equal(cleanJson('no json here'), null);
  assert.equal(cleanJson('[1, '), null);
});

test('repair: a written staged note missing created: gets the run date; one that has it is left alone', () => {
  const R = run([{ target: 'global/a', status: 'updated', claims: ['1'] }, { target: 'global/b', status: 'updated', claims: ['2'] }], []);
  mkdirSync(join(runFiles(R.dir).stage, 'knowledge/global'), { recursive: true });
  writeFileSync(join(runFiles(R.dir).stage, 'knowledge/global/a.md'), '---\nsource: x\nsummary: s\n---\nbody\n');
  writeFileSync(join(runFiles(R.dir).stage, 'knowledge/global/b.md'), '---\nsource: x\ncreated: 2026-01-01\n---\nbody\n');
  assert.deepEqual(quiet(() => repair(R)), ['repaired: added created: to staged note knowledge/global/a.md']);
  const fmA = parse(readFileSync(join(runFiles(R.dir).stage, 'knowledge/global/a.md'), 'utf8')).fm;
  assert.ok(fmA);
  assert.equal(fmA.created, today());
  const fmB = parse(readFileSync(join(runFiles(R.dir).stage, 'knowledge/global/b.md'), 'utf8')).fm;
  assert.ok(fmB);
  assert.equal(fmB.created, '2026-01-01');
});

test('findings: each repair action is one repaired line with its target', () => {
  const R = run([{ target: 'global/a', status: 'updated', claims: ['x:1:1', 'x:1:1'], summary: 's' }], ['global/a']);
  quiet(() => repair(R));
  assert.deepEqual(readFindings(R.dir).map(f => [f.severity, f.step, f.target, f.message]),
    [['repaired', 'verify', 'global/a', 'repaired: removed repeated claim id x:1:1 in writer entry global/a']]);
});
