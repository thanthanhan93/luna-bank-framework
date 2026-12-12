// Measure curate-usd-per-kept-item: USD per accepted rule or skill, over runs with known cost and applied counts.
import { latestPer } from '../measure-kit.mjs';

/** @param {{ 'curate-run': { run: string, costUsd: number | null, appliedByKind?: { rule: number, skill: number, note: number } }[] }} rows */
function compute(rows) {
  const runs = /** @type {{ costUsd: number, appliedByKind: { rule: number, skill: number, note: number } }[]} */ (
    latestPer(rows['curate-run'], 'run').filter((/** @type {any} */ r) => r.costUsd !== null && r.appliedByKind)
  );
  if (!runs.length) return [];
  const cost = runs.reduce((a, r) => a + r.costUsd, 0);
  const kept = runs.reduce((a, r) => a + r.appliedByKind.rule + r.appliedByKind.skill, 0);
  return [{ value: kept ? cost / kept : null, n: runs.length, num: cost, den: kept, missing: ['note-survivors'] }];
}

/** @param {string} name @param {string} at @param {number | null} costUsd @param {number[]} applied @param {string} [week] */
const run = (name, at, costUsd, applied, week = '2026-W45') => ({ v: 3, kind: 'curate-run', week, at, run: name, state: 'ready', source: 'dir', costUsd,
  appliedByKind: { rule: applied[0], skill: applied[1], note: applied[2] } });
const ROWS = { 'curate-run': [
  run('r1', '2026-11-10T00:00:00.000Z', 1.5, [1, 0, 4]),
  run('r2', '2026-11-10T01:00:00.000Z', 1, [0, 1, 2]),
  run('r3', '2026-11-10T02:00:00.000Z', null, [2, 0, 0]),
  run('r5', '2026-11-17T00:00:00.000Z', 3, [2, 1, 0], '2026-W46'),
] };
const NOKEPT = { 'curate-run': [run('r4', '2026-11-10T00:00:00.000Z', 2, [0, 0, 3])] };
const U = 'usd/item';

export default {
  id: 'curate-usd-per-kept-item',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Cost per kept item',
  inputs: { kinds: { 'curate-run': ['run', 'costUsd', 'appliedByKind'] } },
  window: 'day',
  unit: U,
  compute,
  cases: [{ rows: ROWS, now: 0, expected: [
    { id: 'curate-usd-per-kept-item', period: '2026-11-10', value: 1.25, n: 2, num: 2.5, den: 2, unit: U, missing: ['note-survivors'] },
    { id: 'curate-usd-per-kept-item', period: '2026-11-17', value: 1, n: 1, num: 3, den: 3, unit: U, missing: ['note-survivors'] },
  ] },
    { rows: NOKEPT, now: 0, expected: [{ id: 'curate-usd-per-kept-item', period: '2026-11-10', value: null, n: 1, num: 2, den: 0, unit: U, missing: ['note-survivors'] }] }],
};
