import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { dropItems } from './drop.mjs';
import { verify } from './verify.mjs';
import { runFiles } from '../../entity/run.mjs';
import { putIn } from '../../testkit.mjs';

/** @param {() => unknown} fn */
const quiet = fn => { const log = console.log, err = console.error; console.log = console.error = () => {}; try { return fn(); } finally { console.log = log; console.error = err; } };
/** @param {string} f */
const readJ = f => JSON.parse(fs.readFileSync(f, 'utf8'));
/**
 * @param {string} target
 * @param {string} message
 */
const item = (target, message) => ({ class: 'item', target, message });

test('dropItems: a resume that drops the same target again merges it into one apply/dropped.json entry', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'drop-resume-'));
  const F = runFiles(dir);
  putIn(F.dropped, JSON.stringify([{ target: 'rules/p/r.md', reason: 'verify: x', src: ['a.md'] }]));
  putIn(F.drafts, JSON.stringify([{ target: 'rules/p/r.md', claims: ['b.md:1:1'] }]));
  quiet(() => dropItems({ dir }, { writer: [], drafter: [item('rules/p/r.md', 'x')] }));
  assert.deepEqual(readJ(F.dropped), [{ target: 'rules/p/r.md', reason: 'verify: x', src: ['a.md', 'b.md'] }]);
});

test('dropItems: a draft target that escapes the draft dir drops its entry and removes no file outside the run', () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'drop-escape-'));
  const dir = join(root, 'run');
  const F = runFiles(dir);
  const outside = join(root, 'keep.md');
  fs.writeFileSync(outside, 'x');
  const target = '../../keep.md';
  putIn(F.drafts, JSON.stringify([{ target, claims: ['a.md:1:1'] }]));
  quiet(() => dropItems({ dir }, { writer: [], drafter: [item(target, 'bad target')] }));
  assert.deepEqual(readJ(F.drafts), []);
  assert.equal(fs.existsSync(outside), true);
  assert.deepEqual(readJ(F.dropped).map((/** @type {{ target: string }} */ x) => x.target), [target]);
});

test('verify --final on an unstaged run exits 2 and drops nothing', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'verify-unstaged-'));
  assert.equal(quiet(() => verify({ dir, started: 1, project: 'p', staged: false }, { o: { final: true } })), 2);
  assert.equal(fs.existsSync(runFiles(dir).dropped), false);
});
