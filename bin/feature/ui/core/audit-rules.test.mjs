import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeFindingsByKind } from './audit-rules.mjs';

test('shapeFindingsByKind aggregates kinds, CLIs, missing weeks, running week, and KPI', () => {
  const results = [
    { id: 'reviewer-findings-by-kind.bug', period: '2026-W46', value: 1.5, n: 2, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.other', period: '2026-W46', value: 0.5, n: 2, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.cli.claude.bug', period: '2026-W46', value: 1.5, n: 2, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.cli.claude.other', period: '2026-W46', value: 0.5, n: 2, unit: 'findings/item' },

    { id: 'reviewer-findings-by-kind.spec', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.cli.claude.spec', period: '2026-W48', value: 0.5, n: 2, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.cli.agy.bug', period: '2026-W48', value: 1.0, n: 2, unit: 'findings/item' },

    { id: 'reviewer-findings-by-kind.docs', period: '2026-W49', value: 0.25, n: 1, unit: 'findings/item' },
    { id: 'reviewer-findings-by-kind.cli.agy.docs', period: '2026-W49', value: 0.25, n: 1, unit: 'findings/item' },
  ];

  const shaped = shapeFindingsByKind(results, { nowWeek: '2026-W49' });
  assert.deepEqual(shaped.periods, ['2026-W46', '2026-W47', '2026-W48', '2026-W49']);
  assert.deepEqual(shaped.run, [false, false, false, true]);

  assert.deepEqual(shaped.byCli.all.kinds.bug, [1.5, null, 0.5, null]);
  assert.deepEqual(shaped.byCli.all.kinds.other, [0.5, null, null, null]);
  assert.deepEqual(shaped.byCli.all.kinds.spec, [null, null, 0.5, null]);
  assert.deepEqual(shaped.byCli.all.kinds.docs, [null, null, null, 0.25]);
  assert.deepEqual(shaped.byCli.all.totals, [2, null, 1, 0.25]);

  assert.deepEqual(shaped.byCli.claude.kinds.spec, [null, null, 0.5, null]);
  assert.deepEqual(shaped.byCli.agy.kinds.bug, [null, null, 1.0, null]);

  assert.equal(shaped.kpi.curWeek, '2026-W48');
  assert.equal(shaped.kpi.prevWeek, '2026-W46');
  assert.equal(shaped.kpi.cur, 1);
  assert.equal(shaped.kpi.prev, 2);
  assert.equal(shaped.kpi.n, 4);
});

test('shapeFindingsByKind handles empty results and single ended week without previous badge', () => {
  const empty = shapeFindingsByKind([], { nowWeek: '2026-W49' });
  assert.deepEqual(empty.periods, []);
  assert.equal(empty.kpi.cur, null);
  assert.equal(empty.kpi.prev, null);

  const one = shapeFindingsByKind([
    { id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 1.2, n: 5, unit: 'findings/item' },
  ], { nowWeek: '2026-W49' });
  assert.equal(one.kpi.cur, 1.2);
  assert.equal(one.kpi.prev, null);
  assert.equal(one.kpi.curWeek, '2026-W48');
});

test('shapeFindingsByKind accepts day periods and rolls up to week when per=week', () => {
  const results = [
    { id: 'reviewer-findings-by-kind.bug', period: '2026-12-08', value: 1.0, n: 2 },
    { id: 'reviewer-findings-by-kind.bug', period: '2026-12-10', value: 2.0, n: 2 },
  ];
  const daily = shapeFindingsByKind(results, { per: 'day', nowDay: '2026-12-10' });
  assert.deepEqual(daily.periods, ['2026-12-08', '2026-12-09', '2026-12-10']);
  assert.deepEqual(daily.run, [false, false, true]);
  assert.deepEqual(daily.byCli.all.totals, [1, null, 2]);
  assert.equal(daily.kpi.cur, 1);
  assert.equal(daily.kpi.curWeek, '2026-12-08');

  const weekly = shapeFindingsByKind(results, { per: 'week', nowWeek: '2026-W51' });
  assert.deepEqual(weekly.periods, ['2026-W50']);
  assert.deepEqual(weekly.byCli.all.totals, [1.5]);
});
