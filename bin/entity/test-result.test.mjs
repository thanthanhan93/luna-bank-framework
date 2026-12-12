import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { writeTestResult, readTestResults, testResultDir } from './test-result.mjs';

test('test-result: skips silently when bank dir does not exist', () => {
  const missingBank = join(tmp('tr-nobank-'), 'does-not-exist');
  const ok = writeTestResult({
    project: 'luna-bank-framework',
    branch: 'main',
    head: 'abc123',
    dirty: false,
    mode: 'full',
    exit: 0,
    files: { 'bin/a.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank: missingBank });
  assert.equal(ok, false);
  assert.equal(existsSync(missingBank), false);
});

test('test-result: writes record under .cache/test-results/<project>/, initializes .gitignore, and reads back', () => {
  const bank = tmp('tr-rw-');
  const now = new Date(2026, 10, 15, 9, 5, 3);
  const ok = writeTestResult({
    project: 'my-proj',
    branch: 'feat/x',
    head: 'deadbeef',
    dirty: true,
    mode: 'changed',
    exit: 1,
    files: { 'bin/a.test.mjs': { pass: 2, fail: 1 } },
    failed: [{ file: 'bin/a.test.mjs', name: 'breaks' }],
  }, { bank, now, pid: 4242 });
  assert.equal(ok, true);
  assert.equal(existsSync(join(bank, '.cache', '.gitignore')), true);
  const dir = testResultDir(bank, 'my-proj');
  const files = readdirSync(dir);
  assert.deepEqual(files, ['2026-11-15-090503-4242.json']);

  const rows = readTestResults(bank);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].project, 'my-proj');
  assert.equal(rows[0].head, 'deadbeef');
  assert.equal(rows[0].dirty, true);
  assert.equal(rows[0].mode, 'changed');
  assert.equal(rows[0].exit, 1);
  assert.deepEqual(rows[0].failed, [{ file: 'bin/a.test.mjs', name: 'breaks' }]);
});

test('test-result: prunes records older than windows.signal_days on write', () => {
  const bank = tmp('tr-prune-');
  const dir = testResultDir(bank, 'my-proj');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '2026-09-01-120000-111.json'), '{"ts":"2026-09-01T12:00:00.000Z"}\n');
  writeFileSync(join(dir, '2026-11-10-120000-222.json'), '{"ts":"2026-11-10T12:00:00.000Z"}\n');

  const now = new Date(2026, 10, 15, 10, 0, 0);
  writeTestResult({
    project: 'my-proj',
    branch: 'main',
    head: 'abc',
    dirty: false,
    mode: 'full',
    exit: 0,
    files: {},
    failed: [],
  }, { bank, now, pid: 333 });

  const files = readdirSync(dir).sort();
  assert.deepEqual(files, ['2026-11-10-120000-222.json', '2026-11-15-100000-333.json']);
});

test('test-result: keeps orphans only when it is a non-negative integer, else null', () => {
  const bank = tmp('tr-orph-');
  const base = { project: 'p', branch: 'b', head: 'h', dirty: false, mode: 'full', exit: 0, files: {}, failed: [] };
  const cases = [[0, 0], [3, 3], [-1, null], [1.5, null], ['2', null], [undefined, null], [null, null]];
  cases.forEach(([input], i) => {
    assert.equal(writeTestResult({ ...base, orphans: input }, { bank, now: new Date(2026, 10, 15, 9, 0, i), pid: i }), true);
  });
  const got = readTestResults(bank).map((r) => r.orphans ?? null);
  assert.deepEqual(got.sort(), cases.map(([, want]) => want).sort());
});
