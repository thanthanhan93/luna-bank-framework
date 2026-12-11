import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { HISTORY_REL } from '../../entity/audit-history.mjs';
import { KIND_TABLE } from '../../entity/audit-kinds.mjs';
import { extractSeries } from '../ui/core/audit-data.mjs';
import { runMeasures } from './measure-run.mjs';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const TOK = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
const COUNTS = { run: 0, fire: 0, error: 0, dispatcher: 0 };
const RESULTS = { changed: 0, unchanged: 0, failed: 0 };

/** History as the real file holds it: the legacy week rows written before this change (v1, no `day`) beside day rows of the current version. */
function mixedBank() {
  const bank = tmp(), file = join(bank, HISTORY_REL);
  /** @param {string} kind @param {Record<string, any>} f */
  const line = (kind, f) => JSON.stringify({ v: f.day ? KIND_TABLE[/** @type {keyof typeof KIND_TABLE} */ (kind)].v : 1, kind, key: KIND_TABLE[/** @type {keyof typeof KIND_TABLE} */ (kind)].key(f), at: '2026-12-08T00:00:00Z', ...f });
  /** @param {string} session @param {number} cost @param {Record<string, any>} f */
  const sc = (session, cost, f) => line('session-cost', { week: '2026-W49', platform: 'claude-code', session, agent: 'main', model: 'm', project: 'p', directory: '/p', cost, tokens: TOK, unmatched: 0, ...f });
  /** @param {string} day @param {number} block */
  const guardDay = (day, block) => line('guard', { week: '2026-W49', day, platform: 'claude-code', project: 'p', guard: 'gd', kinds: { ...COUNTS, fire: block }, results: RESULTS, effects: { block, inject: 0 } });
  /** @param {string} day */
  const sessionsDay = day => line('guard-sessions', { week: '2026-W49', day, platform: 'claude-code', sessions: 2 });
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, [
    sc('old1', 1, { week: '2026-W45' }), sc('old2', 2, { week: '2026-W45' }),
    sc('new1', 4, { day: '2026-12-01' }), sc('new2', 6, { day: '2026-12-02' }),
    guardDay('2026-12-01', 1), guardDay('2026-12-02', 3), sessionsDay('2026-12-01'), sessionsDay('2026-12-02'),
  ].join('\n') + '\n');
  return bank;
}

const series = (/** @type {any[]} */ results, /** @type {string} */ id, /** @type {'day' | 'week' | 'month'} */ per) => extractSeries(results, id, { per, nowDay: '2026-12-11', nowWeek: '2026-W50', nowMonth: '2026-12' });

test('history with legacy week rows and day rows: each row stands for its own period, so a series holds weeks first and days after', async () => {
  const { results } = await runMeasures({ bank: mixedBank(), now: NOW, ids: ['session-cost-usd-per-week'] });
  const mine = /** @type {any[]} */ (results).filter(r => r.id === 'session-cost-usd-per-week.claude-code');
  assert.deepEqual(mine.map(r => [r.period, r.value, r.combine]), [['2026-W45', 3, 'sum'], ['2026-12-01', 4, 'sum'], ['2026-12-02', 6, 'sum']]);
});

test('daily view of a gated measure shows the real daily points; the weekly and monthly views roll the days up by the declared kind and keep the legacy week', async () => {
  const { results } = await runMeasures({ bank: mixedBank(), now: NOW, ids: ['session-cost-usd-per-week'] });
  const id = 'session-cost-usd-per-week.claude-code';
  const day = series(results, id, 'day'), week = series(results, id, 'week'), month = series(results, id, 'month');
  assert.deepEqual([day.kind, day.periods, day.values], ['day', ['2026-12-01', '2026-12-02'], [4, 6]]);
  assert.equal(week.values[week.periods.indexOf('2026-W45')], 3, 'the legacy week stays');
  assert.equal(week.values[week.periods.indexOf('2026-W49')], 10, 'two day rows of one week sum');
  assert.deepEqual([month.periods, month.values], [['2026-11', '2026-12'], [3, 10]]);
});

test('a measure of a legacy week with no day rows still has a daily view: the stored weeks', async () => {
  const { results } = await runMeasures({ bank: mixedBank(), now: NOW, ids: ['session-cost-usd-per-week'] });
  const legacyOnly = results.filter(r => r.period === '2026-W45');
  const day = series(legacyOnly, 'session-cost-usd-per-week.claude-code', 'day');
  assert.deepEqual([day.kind, day.periods, day.values, day.storedWeekly], ['week', ['2026-W45'], [3], true]);
});

test('a ratio of one period that cannot add across days (fires per session) has real daily points and a gap in the weekly bucket of two days', async () => {
  const { results } = await runMeasures({ bank: mixedBank(), now: NOW, ids: ['guard-block-fires-per-session'] });
  const id = 'guard-block-fires-per-session.gd.claude-code';
  assert.deepEqual(series(results, id, 'day').values, [0.5, 1.5]);
  const week = series(results, id, 'week');
  assert.equal(week.values[week.periods.indexOf('2026-W49')], null, 'a recompute bucket of two day rows has no value');
});

test('a week and a day of the same kind never both hold rows of one week: the history writer refuses the second shape', async () => {
  const { appendRows, readHistory } = await import('../../entity/audit-history.mjs');
  const bank = tmp();
  const row = { kind: 'guard-sessions', week: '2026-W49', platform: 'claude-code', sessions: 2 };
  mkdirSync(join(bank, HISTORY_REL, '..'), { recursive: true });
  writeFileSync(join(bank, HISTORY_REL), JSON.stringify({ v: 1, ...row, key: '2026-W49|claude-code', at: '2026-12-08T00:00:00Z' }) + '\n');
  assert.deepEqual(appendRows(bank, [{ ...row, day: '2026-12-01' }], new Date(NOW)), []);
  assert.equal(readHistory(bank).length, 1);
});

test('monthly view of the month where legacy weeks and day rows meet holds both: the week rolls into its month beside the days', () => {
  /** @param {string} period @param {number} value */
  const row = (period, value) => ({ id: 'session-cost-usd-per-week.claude-code', period, value, n: 1, unit: 'usd', missing: [], combine: /** @type {const} */ ('sum') });
  const month = series([row('2026-W49', 100), row('2026-12-07', 20), row('2026-12-08', 30)], 'session-cost-usd-per-week.claude-code', 'month');
  assert.deepEqual([month.periods, month.values], [['2026-12'], [150]]);
  const gap = series([row('2026-W49', 100), row('2026-12-07', 20)].map(r => ({ ...r, combine: /** @type {const} */ ('recompute') })), 'session-cost-usd-per-week.claude-code', 'month');
  assert.deepEqual(gap.values, [null], 'a recompute month of a week row and a day row has no value');
});
