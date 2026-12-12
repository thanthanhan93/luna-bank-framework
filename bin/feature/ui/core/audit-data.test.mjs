import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractSeries, computeKpi, judgeMeasure, parseRowPeriod } from './audit-data.mjs';
import { monthOfWeek } from '../../../entity/period.mjs';
import {
  aggregateSuffixSeries,
  groupSeriesBySuffix,
  shapeGuardFires,
  extractBandSeries,
  classifyModel,
  classifyCli,
  classifyRole,
  shapeSessionStartComposition,
  shapeRuleSkillStock,
  shapeCleanupBatches,
  shapeCleanupActions,
  shapeNeverLoadedSkills,
  shapeUnreadNotes90d,
} from './audit-shaping.mjs';
import {
  shapeCurateRoleCost,
  shapeCurateAcceptedPerRun,
  shapeCurateDeclineByLayer,
} from './audit-shaping-curate.mjs';

/** @param {Array<Record<string, any>>} rows @param {import('../../../entity/audit-combine.mjs').CombineKind} combine */
const kinded = (rows, combine) => rows.map((r) => ({ ...r, combine }));

test('extractSeries shapes weekly, daily (stored weekly), and monthly (sum and n-weighted mean)', () => {
  const rows = [
    { id: 'sessions-per-week', period: '2026-W47', value: 10, n: 10, unit: 'sessions' },
    { id: 'sessions-per-week', period: '2026-W48', value: 20, n: 20, unit: 'sessions' },
    { id: 'sessions-per-week', period: '2026-W49', value: 5, n: 5, unit: 'sessions' },
    { id: 'session-cache-hit-share', period: '2026-W47', value: 0.5, n: 10, unit: 'share' },
    { id: 'session-cache-hit-share', period: '2026-W48', value: 0.8, n: 20, unit: 'share' },
  ];

  const weekly = extractSeries(kinded(rows, 'sum'), 'sessions-per-week', { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(weekly.periods, ['2026-W47', '2026-W48', '2026-W49']);
  assert.deepEqual(weekly.run, [false, false, true]);
  assert.deepEqual(weekly.values, [10, 20, 5]);
  assert.equal(weekly.storedWeekly, false);

  const daily = extractSeries(kinded(rows, 'sum'), 'sessions-per-week', { per: 'day', nowWeek: '2026-W49' });
  assert.deepEqual(daily.periods, ['2026-W47', '2026-W48', '2026-W49']);
  assert.equal(daily.storedWeekly, true);

  assert.equal(monthOfWeek('2026-W47'), '2026-11');
  assert.equal(monthOfWeek('2026-W49'), '2026-12');

  const monthlySum = extractSeries(kinded(rows, 'sum'), 'sessions-per-week', { per: 'month', nowWeek: '2026-W49', nowMonth: '2026-12' });
  assert.deepEqual(monthlySum.periods, ['2026-11', '2026-12']);
  assert.deepEqual(monthlySum.run, [false, true]);
  assert.deepEqual(monthlySum.values, [30, 5]);

  const monthlyMean = extractSeries(kinded(rows, 'mean'), 'session-cache-hit-share', { per: 'month', nowWeek: '2026-W49', nowMonth: '2026-12' });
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

  const bySuffix = extractSeries(kinded(rows, 'mean'), 'backlog-throughput-and-merge-time', { suffix: 'merge', per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(bySuffix.values, [4, 6]);

  const nativeMonthInWeekly = extractSeries(kinded(rows, 'mean'), 'fix-prs-per-merged-pr', { per: 'week', nowWeek: '2026-W49', nowMonth: '2026-12' });
  assert.equal(nativeMonthInWeekly.kind, 'month');
  assert.deepEqual(nativeMonthInWeekly.periods, ['2026-10', '2026-11']);
  assert.deepEqual(nativeMonthInWeekly.values, [0.25, 0.5]);

  const nonPeriod = extractSeries(kinded(rows, 'mean'), 'hq-no-rework-share-proxy', { per: 'week', nowWeek: '2026-W49' });
  assert.equal(nonPeriod.isNonPeriod, true);
  assert.deepEqual(nonPeriod.values, [0.75]);
});

test('parseRowPeriod declared difference: an id with two period segments takes the first as its period', () => {
  assert.deepEqual(parseRowPeriod({ id: 'm.2026-12.2026-12-01' }), { baseId: 'm.2026-12-01', period: '2026-12', kind: 'month' });
  assert.deepEqual(parseRowPeriod({ id: 'm.2026-W49.2026-12-01' }), { baseId: 'm.2026-W49.2026-12-01', period: '', kind: 'non-period' });
});

test('computeKpi excludes running period and judgeMeasure applies 3% band', () => {
  const series = extractSeries(kinded([
    { id: 'm', period: '2026-W47', value: 100, n: 10 },
    { id: 'm', period: '2026-W48', value: 80, n: 12 },
    { id: 'm', period: '2026-W49', value: 10, n: 1 },
  ], 'mean'), 'm', { per: 'week', nowWeek: '2026-W49' });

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
  const shaped = extractSeries(kinded(rows, 'mean'), 'orchestrate-owner-turns-per-run', { per: 'week', nowWeek: '2026-W49' });
  assert.equal(shaped.allMissing, true);
  assert.deepEqual(shaped.missingFields, ['transcript']);
});

test('extractSeries matches non-period rows with trailing ISO week in id', () => {
  const rows = [
    { id: 'orchestrate-usd-per-run.2026-W49', period: 'all', value: 1.85, n: 74, unit: 'usd' },
  ];
  const shaped = extractSeries(kinded(rows, 'mean'), 'orchestrate-usd-per-run', { per: 'week', nowWeek: '2026-W50' });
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
    { id: 'role-invariants.precision.L1', period: '2026-W48', value: 1, n: 20, unit: 'share' },
  ];

  const cost = aggregateSuffixSeries(kinded(rows, 'sum'), 'session-cost-usd-per-week', { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(cost.values, [30]);

  const cache = aggregateSuffixSeries(kinded(rows, 'mean'), 'session-cache-hit-share', { per: 'week', nowWeek: '2026-W49' });
  assert.ok(Math.abs((cache.values[0] ?? 0) - 0.6) < 1e-9);

  const viol = aggregateSuffixSeries(kinded(rows, 'sum'), 'role-invariants', {
    per: 'week',
    nowWeek: '2026-W49',
    filter: (suffix, r) => !suffix.startsWith('checked.') && r.unit === 'violations',
  });
  assert.deepEqual(viol.values, [11]);
});

test('aggregateSuffixSeries keeps non-week suffix rows: non-period sums latest row per suffix, month-only shapes a month series', () => {
  const notes = [
    { id: 'knowledge-notes-created-per-week.global', period: 'days-0-0', value: 9, n: 1, unit: 'count' },
    { id: 'knowledge-notes-created-per-week.global', period: 'days-0-0', value: 2, n: 1, unit: 'count' },
    { id: 'knowledge-notes-created-per-week.homelab', period: 'days-0-0', value: 3, n: 1, unit: 'count' },
    { id: 'knowledge-notes-created-per-week.idle', period: 'days-0-0', value: 0, n: 1, unit: 'count' },
  ];
  const created = aggregateSuffixSeries(kinded(notes, 'sum'), 'knowledge-notes-created-per-week', { per: 'week', nowWeek: '2026-W50' });
  assert.equal(created.isNonPeriod, true);
  assert.equal(created.kind, 'non-period');
  assert.deepEqual(created.values, [5]);
  assert.equal(computeKpi(created, { nowWeek: '2026-W50' }).cur, 5);

  const monthly = aggregateSuffixSeries(kinded([
    { id: 'm.a', period: '2026-10', value: 1, n: 1 },
    { id: 'm.b', period: '2026-10', value: 2, n: 1 },
    { id: 'm.a', period: '2026-12', value: 4, n: 1 },
  ], 'sum'), 'm', { per: 'week', nowMonth: '2026-12' });
  assert.equal(monthly.kind, 'month');
  assert.deepEqual(monthly.periods, ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(monthly.values, [3, null, 4]);
  assert.deepEqual(monthly.run, [false, false, true]);
});

test('computeKpi shows the running period when it is the only period with a value', () => {
  const month = extractSeries(kinded([{ id: 'flow.total.added', period: '2026-12', value: 1940, n: 20 }], 'mean'), 'flow', { suffix: 'total.added', nowMonth: '2026-12' });
  assert.deepEqual(computeKpi(month, { nowMonth: '2026-12' }), { cur: 1940, prev: null, curPeriod: '2026-12', prevPeriod: null, n: 20, isNonPeriod: false });
  const week = extractSeries(kinded([{ id: 'w', period: '2026-W50', value: 1.5, n: 3 }], 'mean'), 'w', { per: 'week', nowWeek: '2026-W50' });
  assert.equal(computeKpi(week, { nowWeek: '2026-W50' }).cur, 1.5);
  assert.equal(computeKpi(week, { nowWeek: '2026-W50' }).curPeriod, '2026-W50');
});

test('computeKpi no-ended-period fallback caps at nowLimit and ignores future-dated periods', () => {
  const withCurrent = extractSeries(kinded([
    { id: 'w', period: '2026-W50', value: 1.5, n: 3 },
    { id: 'w', period: '2026-W51', value: 9.9, n: 1 },
  ], 'mean'), 'w', { per: 'week', nowWeek: '2026-W50' });
  assert.deepEqual(computeKpi(withCurrent, { nowWeek: '2026-W50' }), {
    cur: 1.5, prev: null, curPeriod: '2026-W50', prevPeriod: null, n: 3, isNonPeriod: false,
  });

  const futureOnly = extractSeries(kinded([
    { id: 'w', period: '2026-W51', value: 9.9, n: 1 },
  ], 'mean'), 'w', { per: 'week', nowWeek: '2026-W50' });
  assert.deepEqual(computeKpi(futureOnly, { nowWeek: '2026-W50' }), {
    cur: null, prev: null, curPeriod: null, prevPeriod: null, n: null, isNonPeriod: false,
  });
});

test('groupSeriesBySuffix classifies CLI, role, model, and top projects', () => {
  assert.equal(classifyCli('claude-code'), 'claude');
  assert.equal(classifyCli('cli.claude'), 'claude');
  assert.equal(classifyCli('opencode'), 'opencode');
  assert.equal(classifyRole('lead'), 'lead');
  assert.equal(classifyRole('brainstormer'), 'other');
  assert.equal(classifyRole('researcher'), 'researcher');
  for (const n of ['curate-extractor', 'curate-drafter', 'curate-writer', 'curate-dedup']) assert.equal(classifyRole(n), 'curate');
  for (const n of ['thinker', 'dumbee', '?', 'whatever']) assert.equal(classifyRole(n), 'other');
  assert.equal(classifyRole('user'), null);
  assert.equal(classifyRole('user', true), 'user');
  assert.equal(classifyModel('claude/claude-opus-5-5'), 'opus');
  assert.equal(classifyModel('jet-helix/bedrock/eu.anthropic.claude-sonnet-4-6'), 'sonnet');
  assert.equal(classifyModel('antigravity/gemini-3.8-flash-high'), 'gemini');
  assert.equal(classifyModel('github-copilot/gpt-5.6-terra'), 'other');

  const rows = [
    { id: 'cost-by-model.claude/claude-opus-5-5', period: '2026-W48', value: 12, n: 3 },
    { id: 'cost-by-model.github-copilot/gpt-5.6-terra', period: '2026-W48', value: 4, n: 2 },
    { id: 'cost-by-model.ollama/qwen3.8:latest', period: '2026-W48', value: 1, n: 1 },
  ];
  const grouped = groupSeriesBySuffix(kinded(rows, 'sum'), 'cost-by-model', (s) => classifyModel(s), {
    per: 'week',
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
  const shaped = shapeGuardFires(kinded(rows, 'recompute'), 'guard-block-fires-per-session', { per: 'week', nowWeek: '2026-W49' });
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
  const lead = extractBandSeries(kinded(rows, 'recompute'), 'unit-minutes-by-role', (s) => {
    const [cli, role, stat] = s.split('.');
    return role === 'lead' && (stat === 'p50' || stat === 'p95') ? { group: cli, stat } : null;
  }, { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(lead.periods, ['2026-W48']);
  assert.deepEqual(lead.bands.get('claude'), { p50: [13.7], p95: [27.0] });
});

test('aggregateSuffixSeries with agg=max picks largest scope per week', () => {
  const rows = [
    { id: 'session-start-chars.global', period: '2026-W48', value: 12000, n: 1 },
    { id: 'session-start-chars.repo', period: '2026-W48', value: 39658, n: 1 },
  ];
  const shaped = aggregateSuffixSeries(kinded(rows, 'max'), 'session-start-chars', { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(shaped.periods, ['2026-W48']);
  assert.deepEqual(shaped.values, [39658]);
});

test('shapeSessionStartComposition picks largest scope parts per period', () => {
  const rows = [
    { id: 'session-start-composition.global.rules', period: '2026-W48', value: 2000 },
    { id: 'session-start-composition.global.index', period: '2026-W48', value: 3000 },
    { id: 'session-start-composition.global.skills', period: '2026-W48', value: 500 },
    { id: 'session-start-composition.repo.rules', period: '2026-W48', value: 5000 },
    { id: 'session-start-composition.repo.index', period: '2026-W48', value: 9000 },
    { id: 'session-start-composition.repo.skills', period: '2026-W48', value: 400 },
  ];
  const shaped = shapeSessionStartComposition(kinded(rows, 'last'), { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(shaped.periods, ['2026-W48']);
  assert.deepEqual(shaped.rules, [5000]);
  assert.deepEqual(shaped.index, [9000]);
  assert.deepEqual(shaped.skills, [400]);
});

test('shapeRuleSkillStock extracts layer tokens and per-scope breakdown', () => {
  const rows = [
    { id: 'rule-skill-stock.total.rule-tokens', period: '2026-W48', value: 12000 },
    { id: 'rule-skill-stock.total.skill-desc-tokens', period: '2026-W48', value: 3000 },
    { id: 'rule-skill-stock.total.skill-body-tokens', period: '2026-W48', value: 7000 },
    { id: 'rule-skill-stock.global.rule-count', period: '2026-W48', value: 41 },
    { id: 'rule-skill-stock.global.skill-count', period: '2026-W48', value: 23 },
    { id: 'rule-skill-stock.global.rule-tokens', period: '2026-W48', value: 6000 },
    { id: 'rule-skill-stock.global.skill-desc-tokens', period: '2026-W48', value: 1500 },
    { id: 'rule-skill-stock.global.skill-body-tokens', period: '2026-W48', value: 4300 },
  ];
  const shaped = shapeRuleSkillStock(kinded(rows, 'last'), { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(shaped.periods, ['2026-W48']);
  assert.deepEqual(shaped.ruleTokens, [12000]);
  assert.deepEqual(shaped.skillTokens, [10000]);
  assert.deepEqual(shaped.scopeRows, [{ scope: 'global', rules: 41, skills: 23, tokens: 11800 }]);
});

test('shapeCleanupBatches and shapeCleanupActions shape monthly cleanup data', () => {
  const batchRows = [
    { id: 'cleanup-tokens-saved-per-batch.batches', period: '2026-11', value: 2 },
    { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-20', period: '2026-11', value: 380 },
    { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-21', period: '2026-11', value: 248 },
  ];
  assert.deepEqual(shapeCleanupBatches(batchRows).batches, [
    { label: '2026-11-20', tokens: 380 },
    { label: '2026-11-21', tokens: 248 },
  ]);

  const actRows = [
    { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11', value: 3 },
    { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-11', value: 210 },
    { id: 'cleanup-actions-per-month.clean-demote-count', period: '2026-11', value: 2 },
  ];
  const acts = shapeCleanupActions(actRows, { nowMonth: '2026-12' });
  assert.deepEqual(acts.periods, ['2026-11']);
  assert.deepEqual(acts.kinds.find((k) => k.kind === 'merge')?.counts, [3]);
  assert.deepEqual(acts.kinds.find((k) => k.kind === 'demote')?.counts, [2]);
});

test('shapeNeverLoadedSkills and shapeUnreadNotes90d extract bank memory lists', () => {
  const neverRows = [
    { id: 'skill-miss-share.never-loaded.global/foo', period: 'all', value: 1 },
    { id: 'skill-miss-share.never-loaded.repo/bar', period: 'all', value: 1 },
  ];
  assert.deepEqual(shapeNeverLoadedSkills(neverRows), ['global/foo', 'repo/bar']);

  const unreadRows = [
    { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 114, n: 182, missing: ['pi'] },
    { id: 'knowledge-notes-unread-90d.opencode', period: 'all', value: 128, n: 182, missing: ['pi'] },
  ];
  assert.deepEqual(shapeUnreadNotes90d(unreadRows), { unread: 114, total: 182, read: 68, missingFields: ['pi'] });
});

test('curate shaping helpers extract role cost, accepted per run, and decline reasons by layer', () => {
  const roleRows = [
    { id: 'curate-role-cost-and-timeouts.avg-cost.extractor', period: '2026-W48', value: 0.21, n: 10 },
    { id: 'curate-role-cost-and-timeouts.fail-share.extractor', period: '2026-W48', value: 0.1, n: 10 },
    { id: 'curate-role-cost-and-timeouts.duration-median.extractor', period: '2026-W48', value: 45000, n: 10 },
  ];
  assert.deepEqual(shapeCurateRoleCost(roleRows), [
    { role: 'extractor', avgCost: 0.21, failShare: 0.1, durationMs: 45000, n: 10 },
  ]);

  const accRows = [
    { id: 'curate-accepted-items-per-run.median.note', period: 'all', value: 1, n: 88 },
    { id: 'curate-accepted-items-per-run.p90.note', period: 'all', value: 9, n: 88 },
    { id: 'curate-accepted-items-per-run.median.skill', period: 'all', value: 2, n: 88 },
    { id: 'curate-accepted-items-per-run.p90.skill', period: 'all', value: 4, n: 88 },
  ];
  assert.deepEqual(shapeCurateAcceptedPerRun(accRows), [
    { layer: 'note', median: 1, p90: 9, n: 88 },
    { layer: 'skill', median: 2, p90: 4, n: 88 },
  ]);

  const decRows = [
    { id: 'curate-decline-reasons-by-layer.declined-share.note', period: '2026-W48', value: 0.48, n: 20 },
    { id: 'curate-decline-reasons-by-layer.reason.note.dup-note', period: '2026-W48', value: 6, n: 20 },
    { id: 'curate-decline-reasons-by-layer.reason.note.thin', period: '2026-W48', value: 3, n: 20 },
  ];
  assert.deepEqual(shapeCurateDeclineByLayer(decRows), [
    { layer: 'note', keptShare: 0.52, declinedShare: 0.48, topReasons: [{ reason: 'dup-note', count: 6 }, { reason: 'thin', count: 3 }] },
  ]);
});

test('parseRowPeriod recognizes bare and id-tailed day periods without month misparse', () => {
  assert.deepEqual(parseRowPeriod({ id: 'sessions-per-week', period: '2026-12-10' }), {
    baseId: 'sessions-per-week',
    period: '2026-12-10',
    kind: 'day',
  });
  assert.deepEqual(parseRowPeriod({ id: 'foo.2026-12-10', period: 'all' }), {
    baseId: 'foo',
    period: '2026-12-10',
    kind: 'day',
  });
  assert.deepEqual(parseRowPeriod({ id: 'foo.2026-12', period: 'days-0-0' }), {
    baseId: 'foo',
    period: '2026-12',
    kind: 'month',
  });
});

test('extractSeries shapes daily rows, rolls up to week/month, enforces day-wins transition, and computes daily KPI', () => {
  const rows = [
    { id: 'm', period: '2026-W49', value: 99, n: 9, unit: 'items' },
    { id: 'm', period: '2026-W50', value: 500, n: 50, unit: 'items' },
    { id: 'm', period: '2026-12-07', value: 10, n: 2, unit: 'items' },
    { id: 'm', period: '2026-12-09', value: 20, n: 4, unit: 'items' },
    { id: 'm', period: '2026-12-10', value: 30, n: 6, unit: 'items' },
  ];

  const daily = extractSeries(kinded(rows, 'sum'), 'm', { per: 'day', nowDay: '2026-12-10' });
  assert.equal(daily.kind, 'day');
  assert.equal(daily.storedWeekly, false);
  assert.deepEqual(daily.periods, ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
  assert.deepEqual(daily.run, [false, false, false, true]);
  assert.deepEqual(daily.values, [10, null, 20, 30]);
  assert.deepEqual(daily.counts, [2, null, 4, 6]);

  const kpi = computeKpi(daily, { nowDay: '2026-12-10' });
  assert.equal(kpi.cur, 20);
  assert.equal(kpi.prev, 10);
  assert.equal(kpi.curPeriod, '2026-12-09');
  assert.equal(kpi.prevPeriod, '2026-12-07');

  const weekly = extractSeries(kinded(rows, 'sum'), 'm', { per: 'week', nowWeek: '2026-W50' });
  assert.equal(weekly.kind, 'week');
  assert.equal(weekly.storedWeekly, false);
  assert.deepEqual(weekly.periods, ['2026-W49', '2026-W50']);
  assert.deepEqual(weekly.values, [99, 60]);
  assert.deepEqual(weekly.counts, [9, 12]);

  const monthly = extractSeries(kinded(rows, 'mean'), 'm', { per: 'month', nowMonth: '2026-12' });
  assert.equal(monthly.kind, 'month');
  assert.equal(monthly.storedWeekly, false);
  assert.deepEqual(monthly.periods, ['2026-12']);
  assert.ok(Math.abs((monthly.values[0] ?? 0) - (99 * 9 + 10 * 2 + 20 * 4 + 30 * 6) / 21) < 1e-9, 'the stored week W49 has no day rows, so it joins the days of its month; W50 is covered by its days and is not counted twice');
});

test('audit-shaping helpers accept day-period rows and set storedWeekly=false', () => {
  const agg = aggregateSuffixSeries(kinded([
    { id: 'cost.claude', period: '2026-12-08', value: 4, n: 2, unit: 'usd' },
    { id: 'cost.agy', period: '2026-12-08', value: 6, n: 3, unit: 'usd' },
  ], 'sum'), 'cost', { per: 'day', nowDay: '2026-12-09' });
  assert.equal(agg.kind, 'day');
  assert.equal(agg.storedWeekly, false);
  assert.deepEqual(agg.periods, ['2026-12-08']);
  assert.deepEqual(agg.values, [10]);

  const grp = groupSeriesBySuffix(kinded([
    { id: 'cost.claude', period: '2026-12-08', value: 4, n: 2 },
    { id: 'cost.agy', period: '2026-12-08', value: 6, n: 3 },
  ], 'sum'), 'cost', (s) => s, { per: 'day', nowDay: '2026-12-09' });
  assert.equal(grp.storedWeekly, false);
  assert.deepEqual(grp.periods, ['2026-12-08']);
  assert.deepEqual(grp.groups.get('claude'), [4]);

  const fires = shapeGuardFires(kinded([
    { id: 'guard-block.gd.claude-code', period: '2026-12-08', value: 0.5, n: 4 },
  ], 'recompute'), 'guard-block', { per: 'day', nowDay: '2026-12-09' });
  assert.equal(fires.kind, 'day');
  assert.equal(fires.storedWeekly, false);
  assert.deepEqual(fires.values, [0.5]);

  const bands = extractBandSeries(kinded([
    { id: 'lat.claude.p50', period: '2026-12-08', value: 10, n: 2 },
    { id: 'lat.claude.p95', period: '2026-12-08', value: 20, n: 2 },
  ], 'recompute'), 'lat', (s) => {
    const [group, stat] = s.split('.');
    return stat === 'p50' || stat === 'p95' ? { group, stat } : null;
  }, { per: 'day', nowDay: '2026-12-09' });
  assert.deepEqual(bands.periods, ['2026-12-08']);
  assert.deepEqual(bands.bands.get('claude')?.p50, [10]);

  const ssc = shapeSessionStartComposition(kinded([
    { id: 'session-start-composition.repo.rules', period: '2026-12-08', value: 100 },
    { id: 'session-start-composition.repo.index', period: '2026-12-08', value: 50 },
    { id: 'session-start-composition.repo.skills', period: '2026-12-08', value: 25 },
  ], 'last'), { per: 'day', nowDay: '2026-12-09' });
  assert.equal(ssc.storedWeekly, false);
  assert.deepEqual(ssc.periods, ['2026-12-08']);
  assert.deepEqual(ssc.rules, [100]);
});

test('shapeCleanupActions rolls up day rows by per and prefers day rows over stored month rows', () => {
  const rows = [
    { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11', value: 99 },
    { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-11', value: 999 },
    { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11-30', value: 2 },
    { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-11-30', value: 100 },
    { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-12-01', value: 3 },
    { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-12-01', value: 150 },
  ];

  const byDay = shapeCleanupActions(rows, { per: 'day', nowDay: '2026-12-01' });
  assert.deepEqual(byDay.periods, ['2026-11-30', '2026-12-01']);
  assert.deepEqual(byDay.run, [false, true]);
  assert.deepEqual(byDay.kinds.find((k) => k.kind === 'merge')?.counts, [2, 3]);

  const byWeek = shapeCleanupActions(rows, { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(byWeek.periods, ['2026-W49']);
  assert.deepEqual(byWeek.run, [true]);
  assert.deepEqual(byWeek.kinds.find((k) => k.kind === 'merge')?.counts, [5]);
  assert.deepEqual(byWeek.kinds.find((k) => k.kind === 'merge')?.tokens, [250]);

  const byMonth = shapeCleanupActions(rows, { per: 'month', nowMonth: '2026-12' });
  assert.deepEqual(byMonth.periods, ['2026-11', '2026-12']);
  assert.deepEqual(byMonth.run, [false, true]);
  assert.deepEqual(byMonth.kinds.find((k) => k.kind === 'merge')?.counts, [2, 3]);
  assert.deepEqual(byMonth.kinds.find((k) => k.kind === 'merge')?.tokens, [100, 150]);
});

test('curate shaping helpers prefer newer day rows over stale week rows in mixed payloads', () => {
  const roleRows = [
    { id: 'curate-role-cost-and-timeouts.avg-cost.extractor', period: '2026-W48', value: 0.99, n: 5 },
    { id: 'curate-role-cost-and-timeouts.avg-cost.extractor', period: '2026-12-09', value: 0.15, n: 2 },
  ];
  assert.deepEqual(shapeCurateRoleCost(roleRows), [
    { role: 'extractor', avgCost: 0.15, failShare: null, durationMs: null, n: 2 },
  ]);

  const decRows = [
    { id: 'curate-decline-reasons-by-layer.declined-share.note', period: '2026-W48', value: 0.9, n: 10 },
    { id: 'curate-decline-reasons-by-layer.declined-share.note', period: '2026-12-09', value: 0.25, n: 4 },
  ];
  assert.deepEqual(shapeCurateDeclineByLayer(decRows), [
    { layer: 'note', keptShare: 0.75, declinedShare: 0.25, topReasons: [] },
  ]);
});

test('parseRowPeriod reads a day or month tail, ignores a week tail, and rejects keys that are no real date', () => {
  assert.deepEqual(parseRowPeriod({ id: 'cost.2026-12-01' }), { baseId: 'cost', period: '2026-12-01', kind: 'day' });
  assert.deepEqual(parseRowPeriod({ id: 'cost.2026-12.claude-code' }), { baseId: 'cost.claude-code', period: '2026-12', kind: 'month' });
  assert.equal(parseRowPeriod({ id: 'cost.2026-W49' }).kind, 'non-period');
  assert.equal(parseRowPeriod({ id: 'cost.2026-12-01.claude-code' }).kind, 'non-period');
  assert.equal(parseRowPeriod({ id: 'cost.2026-02-30' }).kind, 'non-period');
  assert.equal(parseRowPeriod({ id: 'cost', period: '2025-W53' }).kind, 'non-period');
});

test('extractSeries per month: a native month row wins over re-rolled week or day rows of that month, other months still roll up', () => {
  const mk = (/** @type {string} */ period, /** @type {number} */ value) => ({ id: 'failing-tests-per-week', period, value, n: 5, unit: 'n', missing: [] });
  const opts = { per: /** @type {const} */ ('month'), nowWeek: '2026-W50', nowMonth: '2026-12' };
  const weeks = [mk('2026-W47', 2), mk('2026-W48', 3), mk('2026-W49', 4)];

  const withNative = extractSeries(kinded([...weeks, mk('2026-11', 7)], 'recompute'), 'failing-tests-per-week', opts);
  assert.deepEqual({ kind: withNative.kind, periods: withNative.periods, values: withNative.values }, { kind: 'month', periods: ['2026-11', '2026-12'], values: [7, 4] });

  const weekly = extractSeries(kinded([...weeks, mk('2026-11', 7)], 'recompute'), 'failing-tests-per-week', { ...opts, per: 'week' });
  assert.deepEqual({ kind: weekly.kind, periods: weekly.periods, values: weekly.values }, { kind: 'week', periods: ['2026-W47', '2026-W48', '2026-W49'], values: [2, 3, 4] });

  assert.deepEqual(extractSeries(kinded(weeks, 'recompute'), 'failing-tests-per-week', opts).values, [null, 4]);
  assert.deepEqual(extractSeries(kinded(weeks, 'sum'), 'failing-tests-per-week', opts).values, [5, 4]);

  const days = [mk('2026-11-16', 2), mk('2026-11-24', 3), mk('2026-12-01', 4)];
  assert.deepEqual(extractSeries(kinded([...days, mk('2026-11', 7)], 'recompute'), 'failing-tests-per-week', opts).values, [7, 4]);
  assert.deepEqual(extractSeries(kinded(days, 'recompute'), 'failing-tests-per-week', opts).values, [null, 4]);
});

test('aggregateSuffixSeries per month takes a native month row over the month rolled up from its week rows', () => {
  const rows = kinded([
    { id: 'x.a', period: '2026-W47', value: 2, n: 1 },
    { id: 'x.a', period: '2026-W48', value: 3, n: 1 },
    { id: 'x.a', period: '2026-11', value: 7, n: 1 },
  ], 'sum');
  const s = aggregateSuffixSeries(rows, 'x', { per: 'month', nowMonth: '2026-12' });
  assert.equal(s.values[s.periods.indexOf('2026-11')], 7);
});
