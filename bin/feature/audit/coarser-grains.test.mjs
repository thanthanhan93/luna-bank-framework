import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmp } from '../../testkit.mjs';
import { HISTORY_REL } from '../../entity/audit-history.mjs';
import { KIND_TABLE, sampleRow } from '../../entity/audit-kinds.mjs';
import { combineSamples, sampleOf } from '../../entity/audit-combine.mjs';
import { isoWeek } from '../../entity/period.mjs';
import { extractSeries, shapeDayRows } from '../ui/core/audit-data.mjs';
import { aggregateSuffixSeries } from '../ui/core/audit-shaping.mjs';
import { cutCoarser, COARSER } from './windows.mjs';
import { runMeasure, runCoarserGrains, runMeasures } from './measure-run.mjs';
import { report } from './report.mjs';
import handoffMedian from './measure/orchestrate-handoff-to-merge-hours-median.mjs';
import usdPerKeptItem from './measure/curate-usd-per-kept-item.mjs';
import successShare from './measure/curate-success-share.mjs';
import usdBurned from './measure/curate-usd-burned.mjs';
import acceptShare from './measure/curate-accept-share.mjs';
import durationAndManual from './measure/curate-duration-and-manual-share.mjs';
import omissions from './measure/curate-omissions-per-run.mjs';
import roleMapMisses from './measure/role-map-misses-per-week.mjs';
import sessionCost from './measure/session-cost-usd-per-week.mjs';
import sessionsPerWeek from './measure/sessions-per-week.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const NOW = Date.parse('2026-12-12T00:00:00Z');
const SHOW = { nowDay: '2026-12-12', nowWeek: '2026-W50', nowMonth: '2026-12' };

/** @typedef {Record<string, any>} Row */

test('cutCoarser: a day falls in its ISO week and its own calendar month, a week row in the month of its Thursday', () => {
  const rows = { k: [
    { week: '2026-W48', day: '2026-11-29' }, { week: '2026-W49', day: '2026-11-30' }, { week: '2026-W49', day: '2026-12-01' },
    { week: '2026-W49' },
    { week: '2026-W44', at: '2026-11-15T05:00:00.000Z' }, { week: '2026-W50' },
  ] };
  const keys = (/** @type {string} */ window, /** @type {'week' | 'month'} */ grain) => cutCoarser(window, grain, rows).map(g => /** @type {[string | null, number]} */ ([g.period, g.rowsByKind.k.length]));
  assert.deepEqual(keys('day-or-week', 'week'), [['2026-W44', 1], ['2026-W48', 1], ['2026-W49', 3], ['2026-W50', 1]], 'the row with no day stands for its week, whatever its at');
  assert.deepEqual(keys('day-or-week', 'month'), [['2026-10', 1], ['2026-11', 2], ['2026-12', 3]], 'Nov 29 and Nov 30 stay in November though W49 belongs to December; W44, W49 and W50 take their Thursday\'s month');
  assert.deepEqual(keys('day', 'week'), [['2026-W46', 1], ['2026-W48', 1], ['2026-W49', 2]], 'a day window takes the day of at, and skips a row with neither day nor at');
  assert.deepEqual(keys('day', 'month'), [['2026-11', 3], ['2026-12', 1]]);
  assert.throws(() => cutCoarser('week', 'month', rows), /no month grain/);
  assert.deepEqual(Object.keys(COARSER).sort(), ['day', 'day-or-week']);
});

/** @param {Partial<Parameters<typeof runCoarserGrains>[0]>} extra */
const synthetic = (extra = {}) => /** @type {Parameters<typeof runCoarserGrains>[0]} */ ({
  id: 'm', unit: 'u', window: 'day', coarser: true, combine: (/** @type {string} */ s) => (s === 'sum' ? 'sum' : 'recompute'),
  inputs: { kinds: { 'curate-run': ['run'] } },
  compute: (/** @type {Record<string, Array<{ run: string }>>} */ rows) => [{ value: new Set(rows['curate-run'].map(r => r.run)).size, n: rows['curate-run'].length }, { suffix: 'sum', value: rows['curate-run'].length, n: rows['curate-run'].length }],
  ...extra,
});
const KROWS = { 'curate-run': [
  { week: '2026-W49', at: '2026-11-30T10:00:00.000Z', run: 'a' }, { week: '2026-W49', at: '2026-12-01T10:00:00.000Z', run: 'a' }, { week: '2026-W49', at: '2026-12-01T11:00:00.000Z', run: 'b' },
] };

test('coarser grains: a recompute result is computed once over the whole week and the whole month, a run seen on two days counts once', () => {
  const m = synthetic();
  const fine = /** @type {Row[]} */ (runMeasure(m, KROWS, { now: NOW }));
  assert.deepEqual(fine.map(r => [r.id, r.period, r.value]), [['m', '2026-11-30', 1], ['m.sum', '2026-11-30', 1], ['m', '2026-12-01', 2], ['m.sum', '2026-12-01', 2]]);
  assert.ok(fine.every(r => !('coarser' in r)), 'the window\'s own results carry no flag');
  const coarse = /** @type {Row[]} */ (runCoarserGrains(m, KROWS, { now: NOW }));
  assert.deepEqual(coarse.map(r => [r.id, r.period, r.value, r.n, r.coarser]), [['m', '2026-W49', 2, 3, true], ['m', '2026-11', 1, 1, true], ['m', '2026-12', 2, 2, true]]);
  assert.equal(combineSamples(fine.filter(r => r.id === 'm').map(sampleOf), 'recompute').value, null, 'the joined day rows give a gap');
});

test('coarser grains: only a measure that declares coarser computes them, and an id with a period of its own result is never repeated', () => {
  assert.deepEqual(runCoarserGrains(synthetic({ coarser: undefined }), KROWS, { now: NOW }), []);
  assert.deepEqual(runCoarserGrains(synthetic({ window: 'week' }), KROWS, { now: NOW }), [], 'a week window has no coarser grain the UI shapes');
  const legacy = { 'curate-run': [{ week: '2026-W49', run: 'a' }, { week: '2026-W49', day: '2026-12-01', run: 'b' }] };
  const m = synthetic({ window: 'day-or-week' });
  const ids = /** @type {Row[]} */ (runMeasure(m, legacy, { now: NOW })).map(r => `${r.id}@${r.period}`);
  const coarse = /** @type {Row[]} */ (runCoarserGrains(m, legacy, { now: NOW }));
  assert.ok(coarse.every(r => !ids.includes(`${r.id}@${r.period}`)), 'the legacy week result is not repeated');
  assert.deepEqual(coarse.map(r => [r.id, r.period, r.value]), [['m', '2026-12', 2]]);
  const own = synthetic({ compute: () => [{ period: '2026-12-01', value: 1, n: 1 }] });
  assert.deepEqual(runCoarserGrains(own, KROWS, { now: NOW }), [], 'a result that names its own period cannot be moved to another');
});

test('a native recompute week is the value of its bucket: one finer row of the week never replaces it', () => {
  const day = [{ period: '2026-12-02', value: 1, n: 1 }];
  const native = [{ period: '2026-W49', value: 5, n: 3 }];
  const week = shapeDayRows(day, { per: 'week', agg: 'recompute', weekRows: native, nowWeek: '2026-W50' });
  assert.deepEqual([week.periods, week.values], [['2026-W49'], [5]]);
  const sum = shapeDayRows(day, { per: 'week', agg: 'sum', weekRows: native, nowWeek: '2026-W50' });
  assert.deepEqual(sum.values, [1], 'a summable bucket still takes the rollup of its days');
});

test('coarser grains: a compute that throws gives one error row, not one per pass', () => {
  const m = synthetic({ compute: () => { throw new Error('boom'); } });
  assert.deepEqual(runMeasure(m, KROWS, { now: NOW }).map(r => r.error), ['boom']);
  assert.deepEqual(runCoarserGrains(m, KROWS, { now: NOW }), []);
});

test('coarser grains: runMeasures returns them beside the window\'s results for a declared measure, and audit report keeps the newest period of the measure\'s own window', async () => {
  const bank = tmp(), file = join(bank, HISTORY_REL);
  /** @param {string} run @param {string} at @param {string} state */
  const line = (run, at, state) => {
    const f = { ...sampleRow('curate-run'), week: '2026-W49', run, at, state };
    return JSON.stringify({ v: KIND_TABLE['curate-run'].v, kind: 'curate-run', key: KIND_TABLE['curate-run'].key(f), ...f });
  };
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, [line('r1', '2026-11-30T10:00:00.000Z', 'ready'), line('r2', '2026-12-01T10:00:00.000Z', 'failed'), line('r1', '2026-12-01T12:00:00.000Z', 'committed')].join('\n') + '\n');
  const { results } = await runMeasures({ bank, now: NOW, ids: ['curate-success-share'] });
  assert.deepEqual(results.map(r => [r.period, r.value, 'coarser' in r]), [['2026-11-30', 1, false], ['2026-12-01', 0.5, false], ['2026-W49', 0.5, true], ['2026-11', 1, true], ['2026-12', 0.5, true]]);
  const newest = await report({ bank, now: NOW, id: 'curate-success-share' });
  assert.deepEqual(/** @type {Row[]} */ (newest.results).map(r => r.period), ['2026-12-01'], 'a month row would outrank the newest day');
  const all = await report({ bank, now: NOW, id: 'curate-success-share', all: true });
  assert.deepEqual(/** @type {Row[]} */ (all.results).map(r => r.period), ['2026-11-30', '2026-12-01']);
});

/** The real-bank history copy: rows of `bank/audit/history.jsonl` for the kinds and days below, cut to the fields the measures read, session and run ids hashed. */
const FIXTURE = readFileSync(join(HERE, 'fixtures', 'real-history', 'history.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
/** @param {string} kind */
const kindRows = kind => FIXTURE.filter(r => r.kind === kind);
/** @param {Row} r */
const dayOf = r => r.day ?? String(r.at).slice(0, 10);
const GRAINS = /** @type {const} */ ({ week: (/** @type {string} */ day) => isoWeek(new Date(day)), month: (/** @type {string} */ day) => day.slice(0, 7) });

/** @param {Row[]} rows @param {'week' | 'month'} grain @returns {Map<string, Row[]>} */
const groupBy = (rows, grain) => {
  const groups = new Map();
  for (const r of rows) { const k = GRAINS[grain](dayOf(r)); groups.set(k, [...(groups.get(k) ?? []), r]); }
  return groups;
};
/** The newest row of each run; a later row of equal time wins. @param {Row[]} rows */
const newestPerRun = rows => {
  const by = new Map();
  for (const r of rows) if (!by.has(r.run) || r.at >= by.get(r.run).at) by.set(r.run, r);
  return [...by.values()];
};
/** @param {number[]} xs */
const med = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Scripted truth per measure: the value of one period from the raw rows of that period, written without the measure's own code.
 * @type {Array<{ measure: Record<string, any>, id: string, kinds: string[], truth: (rows: Row[]) => number | null }>}
 */
const TRUTHS = [
  { measure: handoffMedian, id: 'orchestrate-handoff-to-merge-hours-median', kinds: ['orca-run'], truth: rows => med(rows.filter(r => r.end === 'merge').map(r => (Date.parse(r.endedAt) - Date.parse(r.handoffAt)) / 36e5)) },
  { measure: usdPerKeptItem, id: 'curate-usd-per-kept-item', kinds: ['curate-run'], truth: rows => {
    const runs = newestPerRun(rows).filter(r => r.costUsd !== null && r.appliedByKind);
    if (!runs.length) return null;
    const kept = runs.reduce((a, r) => a + r.appliedByKind.rule + r.appliedByKind.skill, 0);
    return kept ? runs.reduce((a, r) => a + r.costUsd, 0) / kept : null;
  } },
  { measure: successShare, id: 'curate-success-share', kinds: ['curate-run'], truth: rows => {
    const runs = newestPerRun(rows);
    return runs.length ? runs.filter(r => ['ready', 'reviewed', 'committed', 'closed'].includes(r.state)).length / runs.length : null;
  } },
  { measure: usdBurned, id: 'curate-usd-burned', kinds: ['curate-run'], truth: rows => (rows.length ? newestPerRun(rows).filter(r => r.state === 'failed' && r.costUsd !== null).reduce((a, r) => a + r.costUsd, 0) : null) },
  ...['rule', 'skill'].map(layer => ({ measure: acceptShare, id: `curate-accept-share.${layer}`, kinds: ['curate-run'], truth: (/** @type {Row[]} */ rows) => {
    const have = newestPerRun(rows).filter(r => r.declinedByKind && r.vetoedByKind && r.skippedByKind && r.appliedByKind);
    const applied = have.reduce((a, r) => a + r.appliedByKind[layer], 0);
    const rest = have.reduce((a, r) => a + r.declinedByKind[layer] + r.vetoedByKind[layer] + r.skippedByKind[layer], 0);
    return applied + rest ? applied / (applied + rest) : null;
  } })),
  { measure: omissions, id: 'curate-omissions-per-run', kinds: ['curate-end', 'curate-run'], truth: rows => {
    const runs = [...new Set(rows.filter(r => r.kind === 'curate-end').map(r => r.run))];
    const newest = newestPerRun(rows.filter(r => r.kind === 'curate-run'));
    const found = runs.map(run => newest.find(r => r.run === run)?.findings).filter(Boolean);
    return runs.length && found.length ? found.reduce((a, f) => a + (f.byClass.omission ?? 0), 0) / found.length : null;
  } },
  { measure: roleMapMisses, id: 'role-map-misses-per-week', kinds: ['role-map-misses'], truth: rows => (rows.length ? rows.length : null) },
  { measure: roleMapMisses, id: 'role-map-misses-per-week.waited-ms-median', kinds: ['role-map-misses'], truth: rows => med(rows.map(r => r.waitedMs).filter(Number.isFinite)) },
  { measure: durationAndManual, id: 'curate-duration-and-manual-share.duration-median', kinds: ['curate-run'], truth: rows => med(newestPerRun(rows).map(r => r.durationMs).filter(Number.isFinite)) },
  { measure: durationAndManual, id: 'curate-duration-and-manual-share.manual-share', kinds: ['curate-run'], truth: rows => { const runs = newestPerRun(rows); return runs.length ? runs.filter(r => r.manual === true).length / runs.length : null; } },
];

/** The engine's results of one measure over the fixture, shaped the way the UI shapes them. @param {Record<string, any>} measure @param {string[]} kinds @param {{ coarse: boolean }} opts */
function engineResults(measure, kinds, { coarse }) {
  const rows = Object.fromEntries(kinds.map(k => [k, kindRows(k)]));
  const m = /** @type {Parameters<typeof runMeasure>[0]} */ (measure);
  return [...runMeasure(m, rows, { now: NOW }), ...(coarse ? runCoarserGrains(m, rows, { now: NOW }) : [])];
}
/** @param {ReturnType<typeof engineResults>} results @param {string} id @param {'week' | 'month'} per @returns {Map<string, number | null>} */
function shaped(results, id, per) {
  const base = id.split('.')[0], suffix = id.includes('.') ? id.slice(base.length + 1) : undefined;
  const s = extractSeries(/** @type {never} */ (results), base, { per, suffix, ...SHOW });
  return new Map(s.periods.map((p, i) => [p, s.values[i]]));
}
const close = (/** @type {number | null | undefined} */ a, /** @type {number | null | undefined} */ b) => (a == null || b == null ? a == b : Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

for (const { measure, id, kinds, truth } of TRUTHS) for (const grain of /** @type {const} */ (['week', 'month'])) {
  test(`real-bank history copy: ${id} per ${grain} from the engine equals the scripted truth, where joining its day results leaves gaps`, () => {
    const source = kinds.flatMap(kindRows);
    const groups = groupBy(source, grain);
    const days = (/** @type {Row[]} */ rows) => new Set(rows.map(dayOf)).size;
    const multi = [...groups].filter(([, rows]) => days(rows) > 1);
    assert.ok(multi.length > 0, `the fixture holds a ${grain} with rows on two days or more`);
    const withCoarse = shaped(engineResults(measure, kinds, { coarse: true }), id, grain);
    const joinedOnly = shaped(engineResults(measure, kinds, { coarse: false }), id, grain);
    let gaps = 0;
    for (const [period, rows] of groups) {
      const want = truth(rows);
      assert.ok(close(withCoarse.get(period), want), `${id} ${period}: engine ${withCoarse.get(period)}, truth ${want}`);
      if (want !== null && days(rows) > 1 && joinedOnly.get(period) == null) gaps++;
    }
    assert.ok(gaps > 0, `joining day results alone left no gap in a ${grain} of this fixture: the case does not exercise the fix`);
  });
}

for (const grain of /** @type {const} */ (['week', 'month'])) {
  test(`real-bank history copy: curate-accept-share joined across its rule and skill rows by the panel's mean is the kept share of both layers per ${grain}`, () => {
    const results = engineResults(acceptShare, ['curate-run'], { coarse: true });
    const opts = { per: grain, merge: /** @type {const} */ ('mean'), ...SHOW };
    const got = aggregateSuffixSeries(/** @type {never} */ (results), 'curate-accept-share', opts);
    const joinedOnly = aggregateSuffixSeries(/** @type {never} */ (results.filter(r => !('coarser' in r))), 'curate-accept-share', opts);
    let compared = 0;
    for (const [period, rows] of groupBy(kindRows('curate-run'), grain)) {
      const have = newestPerRun(rows).filter(r => r.declinedByKind && r.vetoedByKind && r.skippedByKind && r.appliedByKind);
      const applied = have.reduce((a, r) => a + r.appliedByKind.rule + r.appliedByKind.skill, 0);
      const all = have.reduce((a, r) => a + ['rule', 'skill'].reduce((b, l) => b + r.appliedByKind[l] + r.declinedByKind[l] + r.vetoedByKind[l] + r.skippedByKind[l], 0), 0);
      const want = all ? applied / all : null;
      assert.ok(close(got.values[got.periods.indexOf(period)], want), `${period}: ${got.values[got.periods.indexOf(period)]} vs truth ${want}`);
      compared++;
    }
    assert.ok(compared > 0);
    assert.ok(got.values.filter(v => v !== null).length > joinedOnly.values.filter(v => v !== null).length, 'the coarser rows fill gaps the joined day rows left');
  });
}

/** @type {Array<{ measure: Record<string, any>, suffix: string, truth: (rows: Row[]) => number | null }>} */
const SESSION_TRUTHS = ['claude-code', 'opencode', 'agy'].flatMap(pf => [
  { measure: sessionCost, suffix: pf, truth: (/** @type {Row[]} */ rows) => { const mine = rows.filter(r => r.platform === pf && r.cost !== null); return mine.length ? mine.reduce((a, r) => a + r.cost, 0) : null; } },
  { measure: sessionsPerWeek, suffix: pf, truth: (/** @type {Row[]} */ rows) => { const mine = rows.filter(r => r.platform === pf); return mine.length ? new Set(mine.map(r => r.parent ?? r.session)).size : null; } },
]);

for (const { measure, suffix, truth } of SESSION_TRUTHS) for (const grain of /** @type {const} */ (['week', 'month'])) {
  test(`real-bank history copy: ${measure.id}.${suffix} per ${grain} joined by its declared sum equals the scripted truth, a session counted once`, () => {
    const groups = groupBy(kindRows('session-cost').filter(r => r.platform === suffix), grain);
    assert.equal(measure.combine, 'sum');
    const got = shaped(engineResults(measure, ['session-cost'], { coarse: true }), `${measure.id}.${suffix}`, grain);
    assert.ok([...groups.values()].some(rows => new Set(rows.map(dayOf)).size > 1) || suffix !== 'claude-code', `${grain} of the fixture holds sessions of two days`);
    for (const [period, rows] of groups) assert.ok(close(got.get(period), truth(rows)), `${measure.id}.${suffix} ${period}: ${got.get(period)} vs truth ${truth(rows)}`);
  });
}

test('real-bank history copy: no session or its subagents spans two days, so the declared sum of sessions and session cost never counts one twice', () => {
  const daysOfRoot = new Map();
  for (const r of kindRows('session-cost')) { const k = `${r.platform}|${r.parent ?? r.session}`; daysOfRoot.set(k, new Set([...(daysOfRoot.get(k) ?? []), r.day])); }
  assert.ok(daysOfRoot.size > 0);
  assert.deepEqual([...daysOfRoot].filter(([, days]) => days.size > 1), []);
});
