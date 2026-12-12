import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../bin/testkit.mjs';
import { compareRows } from './compare.mjs';
import { curateDuration, sessionsPerRole, sessionsPerRoleWeekly, stockFlow, stockFlowRollup, sumDaysToWeeks } from './history-measures.mjs';
import { cleanupBatches, costPerMergedPr, reviewerFindings, reviewRounds, silentExits, unitMinutes } from './ledger-measures.mjs';
import { isoWeekOf, median, monthOfIsoWeek, nearestRank, utcDay } from './raw.mjs';
import { agyCostByModel } from './live-checks.mjs';
import { curateDurationsFromRunLog } from './source-checks.mjs';
import { checks } from './dashboard-recompute.mjs';
import { ROOT } from '../../bin/infra/roots.mjs';
import curateRunCollector from '../../bin/feature/audit/collect/curate-run.mjs';
import { appendRows } from '../../bin/entity/audit-history.mjs';
import { curateDir } from '../../bin/entity/cache.mjs';

const BASE = Math.floor((Date.now() - 20 * 864e5) / 864e5) * 864e5;
const at = (/** @type {number} */ offsetMs) => new Date(BASE + offsetMs).toISOString();
const HOUR = 36e5;

/** @param {Record<string, any>[]} ledger @param {Record<string, any>[]} history */
function fixtureBank(ledger, history = []) {
  const bank = tmp('dash-recompute-');
  mkdirSync(join(bank, 'work', 'proj', 'ledger'), { recursive: true });
  mkdirSync(join(bank, 'audit'), { recursive: true });
  writeFileSync(join(bank, 'work', 'proj', 'ledger', `${at(0).slice(0, 7)}.jsonl`), ledger.map(r => JSON.stringify(r)).join('\n'));
  writeFileSync(join(bank, 'audit', 'history.jsonl'), history.map(r => JSON.stringify(r)).join('\n'));
  return bank;
}

const dispatch = (/** @type {string} */ id, /** @type {number} */ t, extra = {}) => ({ t: at(t), action: 'dispatch', role: 'implementer', cli: 'agy', meta: { via: 'orca', dispatch_id: id, target_cli: 'agy' }, ...extra });
const done = (/** @type {string} */ id, /** @type {number} */ t) => ({ t: at(t), action: 'unit:done', meta: { dispatch_id: id } });

test('compareRows: equal rows verify, a differing value and a missing row are named', () => {
  const row = (/** @type {number | null} */ value) => ({ id: 'm.a', period: 'p', value, n: 2 });
  assert.equal(compareRows([row(1)], [row(1)]).verdict, 'verified');
  assert.match(compareRows([row(1)], [row(2)]).mismatches[0], /m\.a@p: dashboard 1, recomputed 2/);
  assert.match(compareRows([row(1)], []).mismatches[0], /recompute has no row/);
  assert.match(compareRows([], [row(1)]).mismatches[0], /dashboard has no row/);
});

test('compareRows: a ranged recompute accepts a value inside its range and an optional empty cell may be absent', () => {
  const ranged = { id: 'm.a', period: 'p', value: 2, max: 4 };
  assert.equal(compareRows([{ id: 'm.a', period: 'p', value: 3 }], [ranged]).verdict, 'verified');
  assert.equal(compareRows([{ id: 'm.a', period: 'p', value: 5 }], [ranged]).verdict, 'wrong');
  assert.equal(compareRows([], [{ id: 'm.b', period: 'p', value: 0, max: 1, optional: true }]).verdict, 'verified');
});

test('period math: ISO week of a UTC day, the month of a week, nearest-rank percentile and median', () => {
  const monday = BASE - ((new Date(BASE).getUTCDay() + 6) % 7) * 864e5;
  assert.equal(isoWeekOf(monday), isoWeekOf(monday + 6 * 864e5));
  assert.notEqual(isoWeekOf(monday), isoWeekOf(monday + 7 * 864e5));
  assert.equal(monthOfIsoWeek(isoWeekOf(monday)), utcDay(monday + 3 * 864e5).slice(0, 7));
  assert.equal(nearestRank([1, 2, 3, 4], 0.5), 2);
  assert.equal(nearestRank([1, 2, 3, 4], 0.95), 4);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('unitMinutes pools raw minutes per ISO week and silentExits counts unpaired dispatches per day', () => {
  const bank = fixtureBank([
    dispatch('a', 0), done('a', 30 * 6e4),
    dispatch('b', HOUR), done('b', HOUR + 90 * 6e4),
    dispatch('c', 2 * HOUR),
  ]);
  const minutes = unitMinutes({ bank, now: 0 });
  const day = utcDay(BASE);
  const week = isoWeekOf(BASE);
  assert.deepEqual(minutes.find(r => r.id === 'unit-minutes-by-role.agy.implementer.p50' && r.period === week), { id: 'unit-minutes-by-role.agy.implementer.p50', period: week, value: 30, n: 2 });
  assert.equal(minutes.find(r => r.id.endsWith('.p95'))?.value, 90);
  const silent = silentExits({ bank, now: BASE + 10 * 864e5 });
  assert.deepEqual(silent.find(r => r.period === day), { id: 'silent-exits-by-role.agy.implementer', period: day, value: 1, n: 3 });
});

test('a re-dispatched id pairs its done with the latest earlier dispatch and leaves the superseded one unfinished', () => {
  const bank = fixtureBank([dispatch('r', 0), dispatch('r', HOUR), done('r', HOUR + 5 * 6e4)]);
  const minutes = unitMinutes({ bank, now: 0 });
  assert.deepEqual(minutes.find(r => r.id.endsWith('.p50')), { id: 'unit-minutes-by-role.agy.implementer.p50', period: isoWeekOf(BASE), value: 5, n: 1 });
  const silent = silentExits({ bank, now: BASE + 10 * 864e5 });
  assert.deepEqual(silent.find(r => r.period === utcDay(BASE)), { id: 'silent-exits-by-role.agy.implementer', period: utcDay(BASE), value: 1, n: 2 });
});

test('cleanupBatches groups clean rows by session within a project and files a batch under its last day', () => {
  const clean = (/** @type {number} */ t, /** @type {string} */ session, /** @type {string} */ detail) => ({ t: at(t), action: 'clean:merge', session, detail });
  const bank = fixtureBank([clean(0, 's1', 'before=100 after=60'), clean(HOUR, 's1', 'before=50 after=40'), clean(2 * HOUR, 's2', 'no counts')]);
  const rows = cleanupBatches({ bank });
  const day = utcDay(BASE);
  assert.equal(rows.find(r => r.id.endsWith('.batches') && r.period === day)?.value, 2);
  assert.equal(rows.find(r => r.id.endsWith('.tokens-saved') && r.period === day)?.value, 50);
  assert.equal(rows.find(r => r.id.endsWith('.tokens-per-batch') && r.period === day)?.value, 25);
});

test('reviewRounds counts the verdicts of an item and the share approved first', () => {
  const review = (/** @type {number} */ t, /** @type {string} */ item, /** @type {string} */ verdict) => ({ t: at(t), action: 'review', item, meta: { verdict } });
  const bank = fixtureBank([review(0, 'x', 'APPROVE'), review(HOUR, 'y', 'CHANGES'), review(2 * HOUR, 'y', 'APPROVE')]);
  const rows = reviewRounds({ bank });
  const byId = Object.fromEntries(rows.map(r => [r.id.split('.').pop(), r.value]));
  assert.deepEqual(byId, { 'first-pass-approval': 0.5, 'rounds-median': 1.5, 'rounds-p95': 2 });
});

test('reviewerFindings averages over recorded items only and gives every kind a row per day and per CLI, 0 when absent', () => {
  const review = (/** @type {number} */ t, /** @type {string} */ item, /** @type {Record<string, any>} */ meta) => ({ t: at(t), action: 'review', item, meta: { verdict: 'CHANGES', ...meta } });
  const bank = fixtureBank([
    dispatch('d1', 0, { item: 'x' }),
    review(HOUR, 'x', { findings_by_kind: { bug: 2 } }),
    review(2 * HOUR, 'y', { findings_by_kind: null }),
    review(3 * HOUR, 'z', {}),
  ]);
  const rows = Object.fromEntries(reviewerFindings({ bank }).map(r => [`${r.id}@${r.period}`, [r.value, r.n]]));
  const day = utcDay(BASE);
  const kinds = ['bug', 'docs', 'inventory', 'other', 'silent-failure', 'spec', 'standards', 'test'];
  const expected = /** @type {Record<string, [number, number]>} */ ({});
  for (const kind of kinds) {
    expected[`reviewer-findings-by-kind.${kind}@${day}`] = [kind === 'bug' ? 1 : 0, 2];
    expected[`reviewer-findings-by-kind.cli.agy.${kind}@${day}`] = [kind === 'bug' ? 2 : 0, 1];
    expected[`reviewer-findings-by-kind.cli.unknown.${kind}@${day}`] = [0, 1];
  }
  assert.deepEqual(rows, expected);
});

test('costPerMergedPr divides the known cost of the checkout project in a week by the PRs GitHub lists as merged in it', () => {
  const week = isoWeekOf(BASE);
  const sessionCost = (/** @type {string} */ key, /** @type {number | null} */ cost, project = 'proj') => ({ kind: 'session-cost', key, week, platform: 'claude-code', session: key, project, cost });
  const bank = fixtureBank([], [sessionCost('a', 6), sessionCost('b', 4), sessionCost('c', null), sessionCost('d', 90, 'other')]);
  assert.deepEqual(costPerMergedPr({ bank }, new Map([[week, 2]]), 'proj'), [{ id: 'cost-per-merged-pr', period: week, value: 5, n: 2 }]);
  assert.deepEqual(costPerMergedPr({ bank }, new Map(), 'proj'), [{ id: 'cost-per-merged-pr', period: week, value: null, n: 0 }]);
  assert.deepEqual(costPerMergedPr({ bank }, new Map([[week, 2]]), 'none'), [{ id: 'cost-per-merged-pr', period: week, value: null, n: 2 }]);
});

test('curateDuration groups the newest row of a run under the day of the row, curateDurationsFromRunLog under the day the run ended; a backfill of two runs under one snapshot time gives each its own day', () => {
  const row = (/** @type {number} */ t, /** @type {number} */ durationMs) => ({ kind: 'curate-run', run: 'r1', at: at(t), durationMs, manual: false });
  const bank = fixtureBank([], [row(0, 1000), row(HOUR, 3000)]);
  assert.equal(curateDuration({ bank }).find(r => r.id.endsWith('duration-median'))?.value, 3000);
  mkdirSync(join(bank, '.cache', 'curate'), { recursive: true });
  writeFileSync(join(bank, '.cache', 'curate', 'runs.jsonl'), `${JSON.stringify({ run: 'r1', at: BASE - 3 * 864e5, durationMs: 777 })}\n`);
  assert.deepEqual(curateDurationsFromRunLog({ bank }), [{ id: 'curate-duration-and-manual-share.duration-median', period: utcDay(BASE - 3 * 864e5), value: 777, n: 1 }]);
  writeFileSync(join(bank, '.cache', 'curate', 'runs.jsonl'), `${JSON.stringify({ run: 'r1', at: BASE - 3 * 864e5, durationMs: 777 })}\n${JSON.stringify({ run: 'r2', at: BASE + 2 * HOUR, durationMs: 5 })}\n`);
  assert.equal(curateDurationsFromRunLog({ bank }).length, 1, 'a run newer than the newest snapshot is not recomputed');
  const filed = (/** @type {string} */ run, /** @type {number} */ days, /** @type {number} */ durationMs) => ({ kind: 'curate-run', run, at: at(0), day: utcDay(BASE - days * 864e5), durationMs, manual: false });
  const backfill = curateDuration({ bank: fixtureBank([], [filed('a', 3, 100), filed('b', 5, 900)]) }).filter(r => r.id.endsWith('duration-median'));
  assert.deepEqual(backfill.map(r => [r.period, r.value, r.n]).sort(), [[utcDay(BASE - 3 * 864e5), 100, 1], [utcDay(BASE - 5 * 864e5), 900, 1]].sort());
});

test('stockFlow files each scope delta under the day of the later snapshot', () => {
  const stock = (/** @type {number} */ t, /** @type {number} */ tokens) => ({ kind: 'rule-skill-stock', scope: 'p', week: isoWeekOf(BASE + t), at: at(t), ruleTokens: tokens, skillDescTokens: 0, skillBodyTokens: 0 });
  const bank = fixtureBank([], [stock(0, 100), stock(864e5, 130), stock(2 * 864e5, 110)]);
  const rows = stockFlow({ bank });
  const value = (/** @type {string} */ id, /** @type {number} */ days) => rows.find(r => r.id === id && r.period === utcDay(BASE + days * 864e5))?.value;
  assert.equal(value('rule-skill-stock-flow.total.added', 1), 30);
  assert.equal(value('rule-skill-stock-flow.total.removed', 2), 20);
});

const MONDAY = BASE - ((new Date(BASE).getUTCDay() + 6) % 7) * 864e5;
/** @param {string} scope @param {number} days @param {number} tokens */
const stockAt = (scope, days, tokens) => ({ scope, days, tokens });
const CHURN_WEEK = [stockAt('p', -1, 100), stockAt('p', 0, 100), stockAt('p', 1, 130), stockAt('p', 2, 110), stockAt('q', 1, 50), stockAt('q', 2, 60)];
/** @param {{ scope: string, days: number, tokens: number }[]} snaps */
function stockBank(snaps) {
  const bank = fixtureBank([]);
  for (const s of snaps) appendRows(bank, [{ kind: 'rule-skill-stock', scope: s.scope, ruleCount: 1, ruleTokens: s.tokens, skillCount: 1, skillDescTokens: 0, skillBodyTokens: 0 }], new Date(MONDAY + s.days * 864e5 + 10 * HOUR));
  return bank;
}

test('check 53 rolls the stock-flow day rows up to week and month: each cell nets to the stock change, churn inside the week is named', async () => {
  const bank = stockBank(CHURN_WEEK);
  const found = await checks(async () => { throw new Error('no ui'); }).find(c => c.no === '53')?.run({ bank, root: ROOT, now: BASE });
  assert.equal(found?.verdict, 'verified', JSON.stringify(found));
  assert.match(found?.details[0] ?? '', /week and month cells: summed day rows net to the period's stock change$/);
  assert.ok(found?.details.includes(`${isoWeekOf(MONDAY)} total: day rows add 40 and remove 20; the stock moved 20, so 20 tokens were added and removed inside the period`), JSON.stringify(found?.details));
});

test('stockFlowRollup reports wrong when the day rows of a week do not net to the stock change of that week', () => {
  const bank = stockBank(CHURN_WEEK);
  const dropped = stockFlow({ bank }).filter(r => !(r.id === 'rule-skill-stock-flow.p.removed' && r.period === utcDay(MONDAY + 2 * 864e5)));
  const result = stockFlowRollup({ bank }, dropped);
  assert.equal(result.wrong, true);
  assert.ok(result.details.includes(`${isoWeekOf(MONDAY)} p: day rows add 30 and remove 0 (net 30), the stock moved 10 over the week`), JSON.stringify(result.details));
});

test('sessionsPerRole counts a session with one role exactly and a session with two roles as a range', () => {
  const week = isoWeekOf(BASE);
  const cost = (/** @type {string} */ session, /** @type {string | null} */ parent = null) => ({ kind: 'session-cost', week, platform: 'claude-code', session, parent });
  const role = (/** @type {string} */ session, /** @type {string} */ r) => ({ kind: 'session-role', session, role: r });
  const bank = fixtureBank([], [cost('s1'), cost('s2'), cost('s3'), cost('c1', 's1'), role('s1', 'lead'), role('s2', 'lead'), role('s2', 'reviewer')]);
  const rows = sessionsPerRole({ bank });
  const cell = (/** @type {string} */ r) => rows.find(x => x.id === `sessions-per-cli-role-week.claude-code.${r}`);
  assert.equal(cell('lead')?.value, 1);
  assert.equal(cell('lead')?.max, 2);
  assert.equal(cell('main')?.value, 1);
  assert.equal(cell('reviewer')?.value, 0);
  assert.equal(cell('reviewer')?.max, 1);
});

test('sumDaysToWeeks and sessionsPerRoleWeekly expose a root counted on two days of one week', () => {
  const monday = BASE - ((new Date(BASE).getUTCDay() + 6) % 7) * 864e5;
  const day1 = utcDay(monday);
  const day2 = utcDay(monday + 864e5);
  const week = isoWeekOf(monday);
  const cost = (/** @type {string} */ session, /** @type {string} */ day, /** @type {string | null} */ parent = null) => ({ kind: 'session-cost', week, day, platform: 'opencode', session, parent });
  const bank = fixtureBank([], [cost('p', day1), cost('c', day2, 'p')]);
  const daily = sessionsPerRole({ bank });
  assert.deepEqual(daily.map(r => [r.period, r.value]).sort(), [[day1, 1], [day2, 1]]);
  const summed = sumDaysToWeeks(daily.map(r => ({ id: r.id, period: r.period, value: r.value })));
  assert.equal(summed[0].value, 2);
  assert.equal(sessionsPerRoleWeekly({ bank })[0].value, 1);
});

test('check 42 verifies every day row of a backfill: runs filed under their end days, a resumed run summed, a day with no duration skipped', async () => {
  const bank = fixtureBank([]);
  mkdirSync(curateDir(bank), { recursive: true });
  const end = (/** @type {string} */ run, /** @type {number} */ days, /** @type {number} */ durationMs) => JSON.stringify({ run, state: 'ready', durationMs, at: BASE - days * 864e5 });
  writeFileSync(join(curateDir(bank), 'runs.jsonl'), [end('20261001-100000-p', 5, 1000), end('20261002-100000-p', 4, 4000), end('20261002-100000-p', 3, 500), end('20261003-100000-p', 3, 9000)].join('\n') + '\n');
  mkdirSync(join(curateDir(bank), '20261004-100000-p'), { recursive: true });
  writeFileSync(join(curateDir(bank), '20261004-100000-p', 'status.json'), JSON.stringify({ state: 'running' }));
  appendRows(bank, curateRunCollector.collect({ bank, now: BASE }), new Date(BASE));
  const found = await checks(async () => { throw new Error('no ui'); }).find(c => c.no === '42')?.run({ bank, root: ROOT, now: BASE });
  assert.equal(found?.verdict, 'verified', JSON.stringify(found));
  assert.match(found?.figure ?? '', /^2 duration-median days compared/);
});

test('agyCostByModel prices each step at its own model, takes a model-less step at the row model, and skips rows it cannot price like for like', () => {
  const catalog = { 'google:gemini-4-hydrogen': { input: 1, output: 10, cached: 0.1 }, 'google:gemini-4-neon': { input: 2, output: 20, cached: 0.2 } };
  const mixed = [{ model: 'gemini-4-hydrogen-high', in: 1000000, out: 0, cacheRead: 0 }, { model: 'gemini-4-neon-high', in: 1000000, out: 0, cacheRead: 0 }, { model: '', in: 0, out: 1000000, cacheRead: 0 }, { model: 'mystery', in: 0, out: 0, cacheRead: 0 }];
  const tokens = (/** @type {number} */ i, /** @type {number} */ o) => ({ in: i, out: o, cacheRead: 0 });
  const rows = [
    { platform: 'agy', session: 'mixed', model: 'gemini-4-hydrogen-high', cost: 13, tokens: tokens(2000000, 1000000) },
    { platform: 'agy', session: 'gone', model: 'gemini-4-hydrogen-high', cost: 1, tokens: tokens(1, 0) },
    { platform: 'agy', session: 'grown', model: 'gemini-4-hydrogen-high', cost: 1, tokens: tokens(5, 0) },
    { platform: 'agy', session: 'unpriced', model: 'gemini-4-hydrogen-high', cost: null, tokens: tokens(1, 0) },
    { platform: 'opencode', session: 'other', model: 'x', cost: 9, tokens: tokens(1, 0) },
  ];
  const steps = /** @type {Record<string, any>} */ ({ mixed, grown: [{ model: 'gemini-4-hydrogen', in: 1, out: 0, cacheRead: 0 }], unpriced: [{ model: 'mystery', in: 1, out: 0, cacheRead: 0 }] });
  const { byModel, skipped } = agyCostByModel(rows, catalog, s => steps[s] ?? null);
  assert.deepEqual([...byModel], [['gemini-4-hydrogen-high', { stored: 13, catalog: 13, rows: 1 }]]);
  assert.deepEqual(skipped, { transcript: 1, grown: 1, unpriced: 1 });
});
