import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmp } from '../../../testkit.mjs';
import { writeTestResult } from '../../../entity/test-result.mjs';
import collector from './test-run-week.mjs';

test('test-run-week: aggregates ended weeks, skips current week, and detects flakyHeads only on same clean head', () => {
  const bank = tmp('col-trw-');
  const now = Date.parse('2026-11-18T12:00:00.000Z'); // 2026-W47

  // Ended week 2026-W46 (Nov 9-15, 2026)
  // Run 1: clean head1, testA fails, testB passes
  writeTestResult({
    ts: '2026-11-10T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head1',
    dirty: false,
    mode: 'full',
    exit: 1,
    files: { 'a.test.mjs': { pass: 0, fail: 1 }, 'b.test.mjs': { pass: 1, fail: 0 } },
    failed: [{ file: 'a.test.mjs', name: 'testA' }],
  }, { bank, now: new Date('2026-11-10T10:00:00.000Z'), pid: 1 });

  // Run 2: clean head1, testA passes -> testA is flaky on head1!
  writeTestResult({
    ts: '2026-11-10T11:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head1',
    dirty: false,
    mode: 'full',
    exit: 0,
    files: { 'a.test.mjs': { pass: 1, fail: 0 }, 'b.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank, now: new Date('2026-11-10T11:00:00.000Z'), pid: 2 });

  // Run 3: dirty head2, testC fails
  writeTestResult({
    ts: '2026-11-11T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head2',
    dirty: true,
    mode: 'changed',
    exit: 1,
    files: { 'c.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'c.test.mjs', name: 'testC' }],
  }, { bank, now: new Date('2026-11-11T10:00:00.000Z'), pid: 3 });

  // Run 4: clean head2, testC passes -> NOT flaky because failure was dirty
  writeTestResult({
    ts: '2026-11-11T11:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head2',
    dirty: false,
    mode: 'changed',
    exit: 0,
    files: { 'c.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank, now: new Date('2026-11-11T11:00:00.000Z'), pid: 4 });

  // Run 5: clean head3, testD fails; clean head4, testD passes -> NOT flaky (different heads)
  writeTestResult({
    ts: '2026-11-12T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head3',
    dirty: false,
    mode: 'full',
    exit: 1,
    files: { 'd.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'd.test.mjs', name: 'testD' }],
  }, { bank, now: new Date('2026-11-12T10:00:00.000Z'), pid: 5 });

  writeTestResult({
    ts: '2026-11-12T11:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head4',
    dirty: false,
    mode: 'full',
    exit: 0,
    files: { 'd.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank, now: new Date('2026-11-12T11:00:00.000Z'), pid: 6 });

  // Current week 2026-W47: must be excluded
  writeTestResult({
    ts: '2026-11-17T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head5',
    dirty: false,
    mode: 'full',
    exit: 1,
    files: { 'e.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'e.test.mjs', name: 'testE' }],
  }, { bank, now: new Date('2026-11-17T10:00:00.000Z'), pid: 7 });

  const rows = collector.collect({ bank, now });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'test-run-week');
  assert.equal(rows[0].week, '2026-W46');
  assert.equal(rows[0].project, 'p1');
  assert.equal(rows[0].runs, 6);
  assert.equal(rows[0].failedRuns, 3);
  assert.deepEqual(rows[0].tests, [
    { file: 'a.test.mjs', name: 'testA', fails: 1, passes: 1, flakyHeads: 1 },
    { file: 'c.test.mjs', name: 'testC', fails: 1, passes: 1, flakyHeads: 0 },
    { file: 'd.test.mjs', name: 'testD', fails: 1, passes: 1, flakyHeads: 0 },
  ]);
});
