import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractSeries, computeKpi, judgeMeasure, isoWeekToMonth } from './audit-data.mjs';
import {
  aggregateSuffixSeries,
  groupSeriesBySuffix,
  shapeGuardFires,
  extractBandSeries,
  classifyModel,
  classifyCli,
  classifyRole,
} from './audit-shaping.mjs';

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

test('extractSeries matches non-period rows with trailing ISO week in id', () => {
  const rows = [
    { id: 'orchestrate-usd-per-run.2026-W49', period: 'all', value: 1.85, n: 74, unit: 'usd' },
  ];
  const shaped = extractSeries(rows, 'orchestrate-usd-per-run', { per: 'week', nowWeek: '2026-W50' });
  assert.equal(shaped.isNonPeriod, true);
  assert.deepEqual(shaped.values, [1.85]);
  assert.deepEqual(shaped.counts, [74]);
});

test('aggregateSuffixSeries sums or means across real suffixes and filters role-invariants violations', () => {
  const rows = [
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W47', value: 10, n: 5, unit: 'usd' },
    { id: 'session-cost-usd-per-week.opencode', period: '2026-W47', value: 20, n: 10, unit: 'usd' },
    { id: 'session-cache-hit-share.claude-code', period: '2026-W47', value: 0.8, n: 10, unit: 'share' },
    { id: 'session-cache-hit-share.opencode', period: '2026-W47', value: 0.4, n: 10, unit: 'share' },
    { id: 'role-invariants.checked.lead.claude', period: '2026-W48', value: 23, n: 23, unit: 'sessions' },
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations' },
    { id: 'role-invariants.dispatcher.D2', period: '2026-W48', value: 8, n: 8, unit: 'violations' },
  ];

  const cost = aggregateSuffixSeries(rows, 'session-cost-usd-per-week', { per: 'week', agg: 'sum', nowWeek: '2026-W49' });
  assert.deepEqual(cost.values, [30]);

  const cache = aggregateSuffixSeries(rows, 'session-cache-hit-share', { per: 'week', agg: 'mean', nowWeek: '2026-W49' });
  assert.ok(Math.abs((cache.values[0] ?? 0) - 0.6) < 1e-9);

  const viol = aggregateSuffixSeries(rows, 'role-invariants', {
    per: 'week',
    agg: 'sum',
    nowWeek: '2026-W49',
    filter: (suffix, r) => !suffix.startsWith('checked.') && r.unit === 'violations',
  });
  assert.deepEqual(viol.values, [11]);
});

test('groupSeriesBySuffix classifies CLI, role, model, and top projects', () => {
  assert.equal(classifyCli('claude-code'), 'claude');
  assert.equal(classifyCli('cli.claude'), 'claude');
  assert.equal(classifyCli('opencode'), 'opencode');
  assert.equal(classifyRole('lead'), 'lead');
  assert.equal(classifyRole('brainstormer'), 'other');
  assert.equal(classifyModel('claude/claude-opus-5-5'), 'opus');
  assert.equal(classifyModel('jet-helix/bedrock/eu.anthropic.claude-sonnet-4-6'), 'sonnet');
  assert.equal(classifyModel('antigravity/gemini-3.8-flash-high'), 'gemini');
  assert.equal(classifyModel('github-copilot/gpt-5.6-terra'), 'other');

  const rows = [
    { id: 'cost-by-model.claude/claude-opus-5-5', period: '2026-W48', value: 12, n: 3 },
    { id: 'cost-by-model.github-copilot/gpt-5.6-terra', period: '2026-W48', value: 4, n: 2 },
    { id: 'cost-by-model.ollama/qwen3.8:latest', period: '2026-W48', value: 1, n: 1 },
  ];
  const grouped = groupSeriesBySuffix(rows, 'cost-by-model', (s) => classifyModel(s), {
    per: 'week',
    agg: 'sum',
    nowWeek: '2026-W49',
    keys: ['opus', 'sonnet', 'gemini', 'other'],
  });
  assert.deepEqual(grouped.periods, ['2026-W48']);
  assert.deepEqual(grouped.groups.get('opus'), [12]);
  assert.deepEqual(grouped.groups.get('other'), [5]);
});

test('shapeGuardFires computes fires per session weighted by distinct platform sessions', () => {
  const rows = [
    { id: 'guard-block-fires-per-session.tool-cap-block.claude-code', period: '2026-W48', value: 0.2, n: 100 },
    { id: 'guard-block-fires-per-session.orca-worker-role.claude-code', period: '2026-W48', value: 0.1, n: 100 },
    { id: 'guard-block-fires-per-session.tool-cap-block.opencode', period: '2026-W48', value: 0.5, n: 20 },
  ];
  const shaped = shapeGuardFires(rows, 'guard-block-fires-per-session', { per: 'week', nowWeek: '2026-W49' });
  // (0.2*100 + 0.1*100 + 0.5*20) / (100 + 20) = 40 / 120 = 1/3
  assert.deepEqual(shaped.periods, ['2026-W48']);
  assert.ok(Math.abs((shaped.values[0] ?? 0) - 1 / 3) < 1e-9);
  assert.deepEqual(shaped.counts, [120]);
});

test('extractBandSeries extracts p50 and p95 bands by group', () => {
  const rows = [
    { id: 'unit-minutes-by-role.claude.lead.p50', period: '2026-W48', value: 13.7, n: 9 },
    { id: 'unit-minutes-by-role.claude.lead.p95', period: '2026-W48', value: 27.0, n: 9 },
    { id: 'unit-minutes-by-role.agy.implementer.p50', period: '2026-W48', value: 3.8, n: 92 },
    { id: 'unit-minutes-by-role.agy.implementer.p95', period: '2026-W48', value: 13.3, n: 92 },
  ];
  const lead = extractBandSeries(rows, 'unit-minutes-by-role', (s) => {
    const [cli, role, stat] = s.split('.');
    return role === 'lead' && (stat === 'p50' || stat === 'p95') ? { group: cli, stat } : null;
  }, { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(lead.periods, ['2026-W48']);
  assert.deepEqual(lead.bands.get('claude'), { p50: [13.7], p95: [27.0] });
});
