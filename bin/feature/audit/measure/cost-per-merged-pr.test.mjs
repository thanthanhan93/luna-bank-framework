import { test } from 'node:test';
import assert from 'node:assert/strict';
import costPerMergedPr from './cost-per-merged-pr.mjs';
import { runMeasure } from '../measure-run.mjs';

const measure = /** @type {Parameters<typeof runMeasure>[0]} */ (/** @type {unknown} */ (costPerMergedPr));
const WEEK = '2026-W49';
const cost = (/** @type {number} */ usd) => ({ v: 1, kind: 'session-cost', week: WEEK, at: '2026-12-03T00:00:00Z', cost: usd });
const merge = (/** @type {string} */ project, /** @type {number} */ pr) => ({ project, t: '2026-12-03T10:00:00Z', action: 'merge', meta: { pr } });
const github = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => ({ number: i + 1, mergedAt: '2026-12-04T10:00:00Z' }));
const run = (/** @type {Array<ReturnType<typeof merge>>} */ ledger, /** @type {number} */ githubCount, project = 'p1') =>
  runMeasure(measure, { 'session-cost': [cost(40)] }, { now: 0, forever: { 'action-ledger': ledger, prs: github(githubCount), 'repo-project': project } }).find(r => r.period === WEEK);

const ledgerOf = (/** @type {number} */ n, project = 'p1') => Array.from({ length: n }, (_, i) => merge(project, i + 1));

test('cost-per-merged-pr draws a value when the ledger merges of the repo project are within 5% of GitHub', () => {
  assert.deepEqual(run(ledgerOf(20), 20), { id: 'cost-per-merged-pr', period: WEEK, value: 2, n: 20, unit: 'usd', combine: 'recompute', missing: [] });
  assert.equal(run(ledgerOf(20), 21)?.value, 2, '1 of 21 is 4.8%');
});

test('cost-per-merged-pr shows a gap, not an overstated cost, when the ledger lacks merges GitHub lists', () => {
  const row = run(ledgerOf(110), 189);
  assert.equal(row?.value, null);
  assert.equal(row?.n, 110);
  assert.deepEqual(row?.missing, ['merge-coverage']);
  assert.equal(run(ledgerOf(20), 22)?.value, null, '2 of 22 is 9%');
});

test('cost-per-merged-pr shows a gap when the ledger lists more merges than GitHub or GitHub lists none', () => {
  assert.equal(run(ledgerOf(22), 20)?.value, null);
  assert.deepEqual(run(ledgerOf(3), 0)?.missing, ['merge-coverage']);
});

test('cost-per-merged-pr measures coverage on the repo project only, and divides by the merges of every project', () => {
  const ledger = [...ledgerOf(20), ...ledgerOf(5, 'other')];
  assert.deepEqual(run(ledger, 20), { id: 'cost-per-merged-pr', period: WEEK, value: 1.6, n: 25, unit: 'usd', combine: 'recompute', missing: [] });
  assert.equal(run(ledger, 25)?.value, null, 'merges of another project do not cover the repo project');
  assert.equal(run(ledger, 20, 'unknown')?.value, null);
});

test('cost-per-merged-pr reports no merges rather than missing coverage when the ledger holds none', () => {
  assert.deepEqual(run([], 20)?.missing, ['merges']);
});
