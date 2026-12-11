import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comparePeriods, expandRange, isoWeek, lastEndedWeek, monthOfDay, monthOfWeek, periodBounds, periodKind, periodStartMs, shiftPeriod, splitPeriodId, weekOfDay } from './period.mjs';

test('period kinds, bounds, and invalid keys', () => {
  assert.equal(periodKind('2026-W49'), 'week');
  assert.equal(periodKind('2026-12-01'), 'day');
  assert.equal(periodKind('2026-12'), 'month');
  assert.equal(periodKind('all'), null);
  assert.equal(periodBounds('2021-W53'), null);
  assert.equal(periodBounds('2026-02-30'), null);
  assert.equal(periodBounds('2026-13'), null);
});

test('mixed periods compare by end then start and form a total order', () => {
  const values = ['all', '2026-11-30', '2026-W49', '2026-12', '2026-12-01'];
  for (const a of values) for (const b of values) for (const c of values) {
    assert.equal(Math.sign(comparePeriods(a, b)), -Math.sign(comparePeriods(b, a)) || 0);
    if (comparePeriods(a, b) <= 0 && comparePeriods(b, c) <= 0) assert.ok(comparePeriods(a, c) <= 0);
  }
  assert.deepEqual([...values].sort(comparePeriods), ['all', '2026-11-30', '2026-12-01', '2026-W49', '2026-12']);
});

test('period stepping across year boundaries and week 53', () => {
  assert.equal(shiftPeriod('2020-W53', 1), '2021-W01');
  assert.equal(shiftPeriod('2021-W01', -1), '2020-W53');
  assert.equal(shiftPeriod('2026-12', 1), '2027-01');
  assert.equal(shiftPeriod('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(expandRange('2020-W53', '2021-W02'), ['2020-W53', '2021-W01', '2021-W02']);
  assert.equal(isoWeek(new Date('2021-01-01T00:00:00Z')), '2020-W53');
});

test('period id and calendar conversions', () => {
  assert.equal(weekOfDay('2026-11-30'), '2026-W49');
  assert.equal(monthOfWeek('2026-W49'), '2026-12');
  assert.deepEqual(splitPeriodId('cost.2026-12.model'), { base: 'cost', period: '2026-12', kind: 'month', rest: 'model' });
});

test('shiftPeriod on weeks keeps the ISO week boundaries and rejects invalid input', () => {
  assert.equal(shiftPeriod('2026-W47', 0), '2026-W47');
  assert.equal(shiftPeriod('2026-W47', -2), '2026-W45');
  assert.equal(shiftPeriod('2026-W47', 2), '2026-W49');
  assert.equal(shiftPeriod('2027-W01', -1), '2026-W53');
  assert.equal(shiftPeriod('2026-W53', 1), '2027-W01');
  assert.equal(shiftPeriod('2025-W01', -1), '2024-W52');
  assert.equal(shiftPeriod('2025-W53', -1), null);
  assert.equal(shiftPeriod('bad', -1), null);
  assert.equal(shiftPeriod('2026-W47', 1.5), null);
});

test('isoWeek, lastEndedWeek and periodBounds give half-open UTC bounds', () => {
  assert.equal(isoWeek(new Date('2026-01-04T00:00:00Z')), '2026-W01');
  assert.equal(lastEndedWeek(Date.UTC(2026, 10, 16, 0, 0, 0)), '2026-W46');
  assert.deepEqual(periodBounds('2026-W40'), { startMs: Date.UTC(2026, 8, 28), endMs: Date.UTC(2026, 9, 5) });
  assert.deepEqual(periodBounds('2026-12'), { startMs: Date.UTC(2026, 11, 1), endMs: Date.UTC(2027, 0, 1) });
  assert.deepEqual(periodBounds('2026-12-31'), { startMs: Date.UTC(2026, 11, 31), endMs: Date.UTC(2027, 0, 1) });
  assert.equal(periodBounds({ toString: () => '2026-W40' }), null);
  assert.equal(monthOfDay('2026-11-30'), '2026-11');
  assert.equal(monthOfDay('2026-02-30'), null);
});

test('the period owner has no import, so the browser loads it as served', () => {
  assert.doesNotMatch(readFileSync(new URL('./period.mjs', import.meta.url), 'utf8'), /^\s*(import|export\s.*\sfrom)\b/m);
});

/** @template T @param {T[]} xs @returns {T[][]} */
const permutations = xs => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map(rest => [x, ...rest])));

test('comparePeriods: every kind pair has one answer and every permutation sorts to the same order', () => {
  const ordered = ['all', 'last-5', '2026-11-30', '2026-12-01', '2026-W49', '2026-12', '2027-W01'];
  /** @type {Array<[string, string, number]>} */
  const pairs = [
    ['2026-11-30', '2026-W49', -1], ['2026-12-06', '2026-W49', 1], ['2026-12-07', '2026-W49', 1],
    ['2026-W49', '2026-12', -1], ['2026-W53', '2026-12', 1], ['2026-12-31', '2026-12', 1], ['2027-01-01', '2026-12', 1],
    ['2026-W49', '2026-W50', -1], ['2026-12', '2027-01', -1], ['2026-12-01', '2026-12-01', 0],
    ['all', '2026-12-01', -1], ['all', 'last-5', -1], ['days-0-7', 'all', 1],
  ];
  for (const [a, b, want] of pairs) {
    assert.equal(Math.sign(comparePeriods(a, b)), want, `${a} vs ${b}`);
    assert.equal(Math.sign(comparePeriods(b, a)) || 0, -want || 0, `${b} vs ${a}`);
  }
  for (const perm of permutations(ordered)) assert.deepEqual([...perm].sort(comparePeriods), ordered);
});

test('comparePeriods within one kind equals string order, and expandRange stays within one kind', () => {
  for (const [a, b] of [['2026-W47', '2026-W49'], ['2026-11-30', '2026-12-02'], ['2026-11', '2026-12'], ['2026-W53', '2027-W01']]) assert.ok(comparePeriods(a, b) < 0 && a < b);
  assert.deepEqual(expandRange('2026-11-29', '2026-12-02'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepEqual(expandRange('2026-W52', '2027-W01'), ['2026-W52', '2026-W53', '2027-W01']);
  assert.deepEqual(expandRange('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(expandRange('2026-W49', '2026-12'), []);
  assert.deepEqual(expandRange('2026-12-02', '2026-12-01'), []);
});

test('expandRange stops at 520 periods so a stray year cannot flood a chart', () => {
  assert.equal(expandRange('1970-W02', '2026-W50').length, 520);
  assert.equal(expandRange('2020-01-01', '2026-12-31').length, 520);
  assert.equal(expandRange('2026-W01', '2026-W53').length, 53);
});

test('splitPeriodId returns the first real period part and its tail, and null when there is none', () => {
  assert.deepEqual(splitPeriodId('cost.2026-12-01'), { base: 'cost', period: '2026-12-01', kind: 'day', rest: '' });
  assert.deepEqual(splitPeriodId('cost.2026-W49'), { base: 'cost', period: '2026-W49', kind: 'week', rest: '' });
  assert.deepEqual(splitPeriodId('a.b.2026-12.x.y'), { base: 'a.b', period: '2026-12', kind: 'month', rest: 'x.y' });
  assert.equal(splitPeriodId('cost.2026-02-30'), null);
  assert.equal(splitPeriodId('cost.claude-code'), null);
  assert.equal(splitPeriodId('2026-12'), null);
});

test('monthOfWeek is the month of the Thursday, including weeks that straddle a year end', () => {
  assert.equal(monthOfWeek('2019-W01'), '2019-01');
  assert.equal(monthOfWeek('2020-W01'), '2020-01');
  assert.equal(monthOfWeek('2020-W53'), '2020-12');
  assert.equal(monthOfWeek('2021-W01'), '2021-01');
  assert.equal(monthOfWeek('2015-W53'), '2015-12');
  assert.equal(monthOfWeek('2026-W01'), '2026-01');
});

test('splitPeriodId declared difference: an id with two period segments splits at the first one', () => {
  assert.deepEqual(splitPeriodId('m.2026-12.2026-12-01'), { base: 'm', period: '2026-12', kind: 'month', rest: '2026-12-01' });
  assert.deepEqual(splitPeriodId('m.2026-W49.2026-12-01'), { base: 'm', period: '2026-W49', kind: 'week', rest: '2026-12-01' });
});

test('periodStartMs is the start of the period and NaN for anything else', () => {
  assert.equal(periodStartMs('2026-W49'), Date.UTC(2026, 10, 30));
  assert.equal(periodStartMs('2026-12'), Date.UTC(2026, 11, 1));
  assert.ok(Number.isNaN(periodStartMs('all')));
  assert.ok(Number.isNaN(periodStartMs('2025-W53')));
});
