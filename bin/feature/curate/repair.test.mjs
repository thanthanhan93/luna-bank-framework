import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { tmp, prepBank, runT, runId, runDir } from '../../testkit.mjs';
import { repair, cleanJson } from './repair.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { putIn } from '../../testkit.mjs';

/** @param {unknown[]} [drafts] */
const run = (drafts = []) => {
  const dir = tmp();
  putIn(runFiles(dir).drafts, JSON.stringify(drafts));
  return { dir };
};
/** @param {() => void} fn */
const quiet = fn => {
  const l = console.log;
  /** @type {string[]} */
  const out = [];
  console.log = m => out.push(m);
  try { fn(); } finally { console.log = l; }
  return out;
};

test('repair: repeated draft targets merge into one entry: claims union, first non-skip entry wins, a skip only when all skip', () => {
  const d = [
    { target: 't', claims: ['1'], quote: 'q1', summary: 's1' },
    { target: 'u', claims: ['9'], skip: 'covered' },
    { target: 't', claims: ['2', '1'], quote: 'q2', summary: 's2' },
    { target: 'u', claims: ['8'], skip: 'covered' },
    { target: 'v', claims: ['5'], skip: 'covered', reason: 'r' },
    { target: 'v', claims: ['6'], quote: 'q6', summary: 's6' },
  ];
  const R = run(d);
  const out = quiet(() => repair(R));
  assert.deepEqual(out.sort(), ['repaired: merged repeated draft target t', 'repaired: merged repeated draft target u', 'repaired: merged repeated draft target v']);
  /** @type {Array<{ target: string, claims: string[], quote?: string, skip?: string }>} */
  const got = JSON.parse(readFileSync(runFiles(R.dir).drafts, 'utf8'));
  assert.deepEqual(got.map(x => x.target), ['t', 'u', 'v']);
  assert.deepEqual(got[0], { target: 't', claims: ['1', '2'], quote: 'q1', summary: 's1' });
  assert.deepEqual(got[1].claims, ['9', '8']);
  assert.deepEqual([got[2].quote, got[2].skip, got[2].claims], ['q6', undefined, ['5', '6']]);
});

test('repair: distinct draft targets leave drafts.json byte-identical', () => {
  const R = run([{ target: 'a', claims: ['1'] }, { target: 'b', claims: ['2'] }]);
  const before = readFileSync(runFiles(R.dir).drafts, 'utf8');
  assert.deepEqual(quiet(() => repair(R)), []);
  assert.equal(readFileSync(runFiles(R.dir).drafts, 'utf8'), before);
});

test('repair: bank curate repair --run <id> runs through the CLI and merges repeated draft targets', () => {
  const b = prepBank();
  const id = runId(runT(b, 'curate', 'prep', '--project', 'p').stdout), d = runDir(b, 'p');
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'a', claims: ['1'] }, { target: 'a', claims: ['2'] }]));
  const r = runT(b, 'curate', 'repair', '--run', id);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /repaired: merged repeated draft target a/);
  /** @type {Array<{ target: string, claims: string[] }>} */
  const got = JSON.parse(readFileSync(runFiles(d).drafts, 'utf8'));
  assert.deepEqual(got, [{ target: 'a', claims: ['1', '2'] }]);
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

test('findings: each repair action is one repaired line with its target', () => {
  const R = run([{ target: 'a', claims: ['1'] }, { target: 'a', claims: ['2'] }]);
  quiet(() => repair(R));
  assert.deepEqual(readFindings(R.dir).map(f => [f.severity, f.step, f.target, f.message]),
    [['repaired', 'verify', 'a', 'repaired: merged repeated draft target a']]);
});
