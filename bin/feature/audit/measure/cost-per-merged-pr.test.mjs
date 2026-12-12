import { test } from 'node:test';
import assert from 'node:assert/strict';
import costPerMergedPr from './cost-per-merged-pr.mjs';
import { runMeasure } from '../measure-run.mjs';
import { cfg } from '../../../infra/config.mjs';

const measure = /** @type {Parameters<typeof runMeasure>[0]} */ (/** @type {unknown} */ (costPerMergedPr));
const WEEK = '2026-W49';
const cost = (/** @type {number} */ usd, project = 'p1') => ({ v: 1, kind: 'session-cost', week: WEEK, at: '2026-12-03T00:00:00Z', project, cost: usd });
const pr = (/** @type {number} */ number, /** @type {string} */ mergedAt) => ({ number, mergedAt });
const github = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => pr(i + 1, '2026-12-04T10:00:00Z'));
const run = (/** @type {Array<ReturnType<typeof cost>>} */ costs, /** @type {Array<ReturnType<typeof pr>>} */ prs) =>
  runMeasure(measure, { 'session-cost': costs }, { now: 0, forever: { prs, 'repo-project': 'p1' } }).find(r => r.period === WEEK);

test('cost-per-merged-pr divides the week cost by the GitHub PRs merged in that week', () => {
  assert.deepEqual(run([cost(40)], github(20)), { id: 'cost-per-merged-pr', period: WEEK, value: 2, n: 20, unit: 'usd', combine: 'recompute', missing: [] });
});

test('cost-per-merged-pr draws a value for a week the action ledger would undercount', () => {
  assert.equal(run([cost(189)], github(189))?.value, 1);
});

test('cost-per-merged-pr buckets a PR by the ISO week of its mergedAt, not by neighbouring weeks', () => {
  const prs = [pr(1, '2026-11-29T23:59:59Z'), pr(2, '2026-11-30T00:00:00Z'), pr(3, '2026-12-06T23:59:59Z'), pr(4, '2026-12-07T00:00:00Z')];
  const row = run([cost(10)], prs);
  assert.equal(row?.n, 2);
  assert.equal(row?.value, 5);
});

test('cost-per-merged-pr reports missing merges and no value when GitHub lists no PR for the week', () => {
  const row = run([cost(10)], [pr(1, '2026-12-14T10:00:00Z')]);
  assert.equal(row?.value, null);
  assert.deepEqual(row?.missing, ['merges']);
});

test('cost-per-merged-pr tags unknown cost rows and sums only the known ones', () => {
  const row = run([cost(10), { ...cost(0), cost: /** @type {any} */ (null) }], github(2));
  assert.equal(row?.value, 5);
  assert.deepEqual(row?.missing, ['cost']);
});

test('cost-per-merged-pr counts only the cost of the checkout project, the project the GitHub PRs belong to', () => {
  const row = run([cost(10), cost(90, 'other')], github(2));
  assert.equal(row?.value, 5);
  assert.equal(run([cost(90, 'other')], github(2))?.value, null);
});

test('cost-per-merged-pr leaves the oldest week without value when the PR list hit its cap, since that week is partial', () => {
  const limit = cfg('gh.merged_prs_limit_count');
  const capped = [...github(limit - 1), pr(limit, '2026-12-01T10:00:00Z')];
  const row = run([cost(10)], capped);
  assert.equal(row?.value, null);
  assert.ok(row?.missing.includes('merges-capped'));
  const newest = runMeasure(measure, { 'session-cost': [{ ...cost(10), week: '2026-W50' }] }, { now: 0, forever: { prs: [...capped, pr(limit + 1, '2026-12-10T10:00:00Z')], 'repo-project': 'p1' } }).find(r => r.period === '2026-W50');
  assert.equal(newest?.value, 10);
});
