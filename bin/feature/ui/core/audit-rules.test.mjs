import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeFindingsByKind } from './audit-rules.mjs';
import { withKinds } from './testkit.mjs';
import { extractMeasureSeries } from './audit-catalog.mjs';
import { runMeasure } from '../../audit/measure-run.mjs';
import reviewerFindings from '../../audit/measure/reviewer-findings-by-kind.mjs';

test('shapeFindingsByKind aggregates kinds, CLIs, missing weeks, running week, and KPI', () => {
  const results = withKinds([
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
  ]);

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

  const one = shapeFindingsByKind(withKinds([
    { id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 1.2, n: 5, unit: 'findings/item' },
  ]), { nowWeek: '2026-W49' });
  assert.equal(one.kpi.cur, 1.2);
  assert.equal(one.kpi.prev, null);
  assert.equal(one.kpi.curWeek, '2026-W48');
});

test('shapeFindingsByKind keeps day rows per day and joins a week of two days by the n-weighted mean', () => {
  const results = withKinds([
    { id: 'reviewer-findings-by-kind.bug', period: '2026-12-08', value: 1.0, n: 2 },
    { id: 'reviewer-findings-by-kind.bug', period: '2026-12-10', value: 2.0, n: 2 },
    { id: 'reviewer-findings-by-kind.bug', period: '2026-12-14', value: 0.5, n: 4 },
  ]);
  const daily = shapeFindingsByKind(results, { per: 'day', nowDay: '2026-12-10' });
  assert.deepEqual(daily.periods.slice(0, 3), ['2026-12-08', '2026-12-09', '2026-12-10']);
  assert.deepEqual(daily.run.slice(0, 3), [false, false, true]);
  assert.deepEqual(daily.byCli.all.totals.slice(0, 3), [1, null, 2]);
  assert.equal(daily.kpi.cur, 1);
  assert.equal(daily.kpi.curWeek, '2026-12-08');

  const weekly = shapeFindingsByKind(results, { per: 'week', nowWeek: '2026-W52' });
  assert.deepEqual(weekly.periods, ['2026-W50', '2026-W51']);
  assert.deepEqual(weekly.byCli.all.kinds.bug, [1.5, 0.5]);
  assert.deepEqual(weekly.byCli.all.totals, [1.5, 0.5]);
  assert.equal(weekly.kpi.cur, 0.5);
  assert.equal(weekly.kpi.prev, 1.5);
});

const LEDGER = [
  ['2026-11-23T09:00:00.000Z', 'a', 'claude', { bug: 2 }],
  ['2026-11-23T10:00:00.000Z', 'b', 'claude', null],
  ['2026-11-24T09:00:00.000Z', 'c', 'agy', { docs: 1 }],
  ['2026-11-24T10:00:00.000Z', 'd', 'claude', null],
  ['2026-11-24T11:00:00.000Z', 'e', 'claude', null],
  ['2026-11-25T09:00:00.000Z', 'f', 'claude', null],
  ['2026-11-25T10:00:00.000Z', 'g', 'claude', undefined],
  ['2026-11-26T09:00:00.000Z', 'h', 'claude', undefined],
].flatMap(([t, item, cli, fbk]) => [
  { project: 'p', t, action: 'dispatch', role: 'implementer', item, meta: { target_cli: cli } },
  { project: 'p', t, action: 'review', item, meta: fbk === undefined ? { verdict: 'APPROVE' } : { verdict: fbk ? 'CHANGES' : 'APPROVE', findings_by_kind: fbk } },
]);

test('reviewer-findings-by-kind week and month values are total findings over all items of the period, on the Rules view and the report card', () => {
  const results = runMeasure(/** @type {Parameters<typeof runMeasure>[0]} */ (reviewerFindings), {}, { now: 0, forever: { 'action-ledger': LEDGER, 'backlog-claims': { claims: {}, branches: {} } } });
  for (const per of /** @type {const} */ (['week', 'month'])) {
    const rules = shapeFindingsByKind(results, { per, nowWeek: '2026-W50', nowMonth: '2026-12' });
    assert.deepEqual(rules.periods, [per === 'week' ? '2026-W48' : '2026-11']);
    assert.deepEqual(rules.byCli.all.n, [6]);
    assert.ok(Math.abs(/** @type {number} */ (rules.byCli.all.totals[0]) - 3 / 6) < 1e-12, `${per} all ${rules.byCli.all.totals[0]}`);
    assert.ok(Math.abs(/** @type {number} */ (rules.byCli.all.kinds.bug[0]) - 2 / 6) < 1e-12, `${per} bug ${rules.byCli.all.kinds.bug[0]}`);
    assert.ok(Math.abs(/** @type {number} */ (rules.byCli.claude.totals[0]) - 2 / 5) < 1e-12, `${per} claude ${rules.byCli.claude.totals[0]}`);
    assert.equal(rules.byCli.agy.totals[0], 1);
    const card = extractMeasureSeries(results, { measureId: 'reviewer-findings-by-kind', aggMode: 'sum-suffix' }, per);
    assert.ok(Math.abs(/** @type {number} */ (card.values[card.periods.indexOf(rules.periods[0])]) - 3 / 6) < 1e-12, `${per} report card ${card.values}`);
  }
});
