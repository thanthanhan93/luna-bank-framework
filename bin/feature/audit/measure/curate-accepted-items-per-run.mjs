// Measure curate-accepted-items-per-run: items accepted per run by kind, median and p90 over runs, and the median of all kinds per run.
import { latestPer, median, percentile } from '../measure-kit.mjs';

const KINDS = ['rule', 'skill', 'note'];

/** @param {{ 'curate-run': { run: string, appliedByKind?: Record<string, number | null> }[] }} rows */
function compute(rows) {
  const runs = /** @type {{ appliedByKind: Record<string, number | null> }[]} */ (
    latestPer(rows['curate-run'], 'run').filter((/** @type {any} */ r) => r.appliedByKind)
  );
  const totals = runs.map(r => KINDS.map(k => r.appliedByKind[k]).filter(Number.isFinite)).filter(v => v.length).map(v => v.map(Number).reduce((a, b) => a + b, 0));
  return [...KINDS.flatMap(k => {
    const v = runs.map(r => r.appliedByKind[k]).filter(Number.isFinite);
    return [
      { suffix: `median.${k}`, value: median(v), n: v.length },
      { suffix: `p90.${k}`, value: percentile(v, 0.9), n: v.length },
    ];
  }), { suffix: 'median.total', value: median(totals), n: totals.length }];
}

/** @param {string} name @param {string} at @param {string} state @param {(number | null)[]} c */
const run = (name, at, state, c) => ({ v: 3, kind: 'curate-run', week: '2026-W45', at, run: name, state, source: 'dir',
  appliedByKind: { rule: c[0], skill: c[1], note: c[2] }, declinedByKind: { rule: 0, skill: 0 }, vetoedByKind: { rule: 0, skill: 0 }, skippedByKind: { rule: 0, skill: 0 } });
const ROWS = { 'curate-run': [
  run('r1', '2026-11-10T00:00:00.000Z', 'ready', [1, 0, 2]),
  run('r2', '2026-11-11T00:00:00.000Z', 'committed', [3, 1, 0]),
  run('r3', '2026-11-12T00:00:00.000Z', 'ready', [0, 0, 1]),
  run('r4', '2026-11-12T00:00:00.000Z', 'failed', [null, null, null]),
] };
const U = 'items/run';

export default {
  id: 'curate-accepted-items-per-run',
  combine: 'recompute',
  row: 'curate / Good drafts',
  inputs: { kinds: { 'curate-run': ['run', 'appliedByKind'] } },
  window: 'all',
  unit: U,
  compute,
  cases: [{ rows: ROWS, now: 0, expected: [
    { id: 'curate-accepted-items-per-run.median.rule', period: 'all', value: 1, n: 3, unit: U, missing: [] },
    { id: 'curate-accepted-items-per-run.p90.rule', period: 'all', value: 3, n: 3, unit: U, missing: [] },
    { id: 'curate-accepted-items-per-run.median.skill', period: 'all', value: 0, n: 3, unit: U, missing: [] },
    { id: 'curate-accepted-items-per-run.p90.skill', period: 'all', value: 1, n: 3, unit: U, missing: [] },
    { id: 'curate-accepted-items-per-run.median.note', period: 'all', value: 1, n: 3, unit: U, missing: [] },
    { id: 'curate-accepted-items-per-run.p90.note', period: 'all', value: 2, n: 3, unit: U, missing: [] },
    { id: 'curate-accepted-items-per-run.median.total', period: 'all', value: 3, n: 3, unit: U, missing: [] },
  ] }],
};
