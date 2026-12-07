import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractSeries, computeKpi, judgeMeasure, isoWeekToMonth } from './audit-data.mjs';

test('extractSeries shapes weekly, daily (stored weekly), and monthly (sum and n-weighted mean)', () => {
  const rows = [
    { id: 'sessions-per-week', period: '2026-W47', value: 10, n: 10, unit: 'sessions' },
    { id: 'sessions-per-week', period: '2026-W48', value: 20, n: 20, unit: 'sessions' },
    { id: 'sessions-per-week', period: '2026-W49', value: 5, n: 5, unit: 'sessions' },
    { id: 'session-cache-hit-share', period: '2026-W47', value: 0.5, n: 10, unit: 'share' },
    { id: 'session-cache-hit-share', period: '2026-W48', value: 0.8, n: 20, unit: 'share' },
  ];

  const weekly = extractSeries(rows, 'sessions-per-week', { per: 'week', agg: 'sum', nowWeek: '2026-W49' });
  assert.deepEqual(weekly.periods, ['2026-W47', '2026-W48', '2026-W49']);
  assert.deepEqual(weekly.run, [false, false, true]);
  assert.deepEqual(weekly.values, [10, 20, 5]);
  assert.equal(weekly.storedWeekly, false);

  const daily = extractSeries(rows, 'sessions-per-week', { per: 'day', agg: 'sum', nowWeek: '2026-W49' });
  assert.deepEqual(daily.periods, ['2026-W47', '2026-W48', '2026-W49']);
  assert.equal(daily.storedWeekly, true);

  assert.equal(isoWeekToMonth('2026-W47'), '2026-11');
  assert.equal(isoWeekToMonth('2026-W49'), '2026-12');

  const monthlySum = extractSeries(rows, 'sessions-per-week', { per: 'month', agg: 'sum', nowWeek: '2026-W49', nowMonth: '2026-12' });
  assert.deepEqual(monthlySum.periods, ['2026-11', '2026-12']);
  assert.deepEqual(monthlySum.run, [false, true]);
  assert.deepEqual(monthlySum.values, [30, 5]);

  const monthlyMean = extractSeries(rows, 'session-cache-hit-share', { per: 'month', agg: 'mean', nowWeek: '2026-W49', nowMonth: '2026-12' });
  assert.deepEqual(monthlyMean.periods, ['2026-11']);
  assert.ok(Math.abs((monthlyMean.values[0] ?? 0) - 0.7) < 1e-9);
});

test('extractSeries handles id suffix, native monthly id suffix, and non-period rows', () => {
  const rows = [
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W47', value: 4, n: 4, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 6, n: 6, unit: 'items' },
    { id: 'fix-prs-per-merged-pr.2026-10', period: 'days-0-0', value: 0.25, n: 4, unit: 'ratio' },
    { id: 'fix-prs-per-merged-pr.2026-11', period: 'days-0-0', value: 0.5, n: 2, unit: 'ratio' },
    { id: 'hq-no-rework-share-proxy', period: 'days-14-44', value: 0.75, n: 4, unit: 'share' },
  ];

  const bySuffix = extractSeries(rows, 'backlog-throughput-and-merge-time', { suffix: 'merge', per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(bySuffix.values, [4, 6]);

  const nativeMonthInWeekly = extractSeries(rows, 'fix-prs-per-merged-pr', { per: 'week', nowWeek: '2026-W49', nowMonth: '2026-12' });
  assert.equal(nativeMonthInWeekly.kind, 'month');
  assert.deepEqual(nativeMonthInWeekly.periods, ['2026-10', '2026-11']);
  assert.deepEqual(nativeMonthInWeekly.values, [0.25, 0.5]);

  const nonPeriod = extractSeries(rows, 'hq-no-rework-share-proxy', { per: 'week', nowWeek: '2026-W49' });
  assert.equal(nonPeriod.isNonPeriod, true);
  assert.deepEqual(nonPeriod.values, [0.75]);
});

test('computeKpi excludes running period and judgeMeasure applies 3% band', () => {
  const series = extractSeries([
    { id: 'm', period: '2026-W47', value: 100, n: 10 },
    { id: 'm', period: '2026-W48', value: 80, n: 12 },
    { id: 'm', period: '2026-W49', value: 10, n: 1 },
  ], 'm', { per: 'week', nowWeek: '2026-W49' });

  const kpi = computeKpi(series, { nowWeek: '2026-W49' });
  assert.equal(kpi.cur, 80);
  assert.equal(kpi.prev, 100);
  assert.equal(kpi.curPeriod, '2026-W48');
  assert.equal(kpi.prevPeriod, '2026-W47');

  assert.equal(judgeMeasure({ ...kpi, good: 'down' }).state, 'better');
  assert.equal(judgeMeasure({ ...kpi, good: 'up' }).state, 'worse');
  assert.equal(judgeMeasure({ cur: 101, prev: 100, curPeriod: '2026-W48', prevPeriod: '2026-W47', good: 'up' }).state, 'flat');
  assert.equal(judgeMeasure({ cur: 101, prev: null, curPeriod: '2026-W48', prevPeriod: null, good: 'up' }).state, 'not_graded');
  assert.equal(judgeMeasure({ ...kpi, good: 'up', isNonPeriod: true }).state, 'not_graded');
});

test('extractSeries detects all-missing measures', () => {
  const rows = [
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W47', value: null, n: 0, missing: ['transcript'] },
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W48', value: null, n: 0, missing: ['transcript'] },
  ];
  const shaped = extractSeries(rows, 'orchestrate-owner-turns-per-run', { per: 'week', nowWeek: '2026-W49' });
  assert.equal(shaped.allMissing, true);
  assert.deepEqual(shaped.missingFields, ['transcript']);
});
