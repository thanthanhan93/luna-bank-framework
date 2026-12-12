// Measure curate-usd-burned: per week, money lost on failed curate runs (USD spent on runs whose newest state is failed).
import { latestPer } from '../measure-kit.mjs';

/** @param {{ 'curate-run': { run: string, state: string, costUsd: number | null, costUnknown?: number | null }[] }} rows */
function compute(rows) {
  const failed = /** @type {{ state: string, costUsd: number | null, costUnknown?: number | null }[]} */ (
    latestPer(rows['curate-run'], 'run').filter((/** @type {any} */ r) => r.state === 'failed')
  );
  if (!rows['curate-run'].length) return [];
  if (!failed.length) return [{ value: 0, n: 0, missing: [] }];
  const known = failed.filter(r => r.costUsd !== null);
  return [{ value: known.reduce((a, r) => a + /** @type {number} */ (r.costUsd), 0), n: known.length,
    missing: [...(known.length < failed.length ? ['cost'] : []), ...(failed.some(r => (r.costUnknown ?? 0) > 0) ? ['cost-unknown'] : [])] }];
}

/** @param {string} name @param {string} at @param {string} state @param {number | null} costUsd @param {number | null} [costUnknown] */
const run = (name, at, state, costUsd, costUnknown = null) => ({ v: 3, kind: 'curate-run', week: '2026-W45', at, run: name, state, source: 'dir', costUsd, costUnknown });
const ROWS = { 'curate-run': [
  run('r1', '2026-11-10T00:00:00.000Z', 'failed', 1.5),
  run('r1', '2026-11-10T01:00:00.000Z', 'ready', 2),
  run('r2', '2026-11-10T00:00:00.000Z', 'failed', null),
  run('r3', '2026-11-10T00:00:00.000Z', 'failed', 0.5, 2),
  run('r4', '2026-11-10T00:00:00.000Z', 'committed', 3),
] };
const NO_FAIL = { 'curate-run': [run('r6', '2026-11-10T00:00:00.000Z', 'committed', 2)] };
const CLEAN = { 'curate-run': [run('r5', '2026-11-10T00:00:00.000Z', 'failed', 1.25)] };
const U = 'usd';

const ROLLUP = { now: 0, rows: { 'curate-run': [
  { ...run('r1', '2026-11-10T00:00:00.000Z', 'failed', 1.5), week: '2026-W46' },
  { ...run('r2', '2026-11-11T00:00:00.000Z', 'failed', 2.5), week: '2026-W46' },
] } };

export default {
  id: 'curate-usd-burned',
  combine: 'recompute',
  coarser: true,
  rollupCase: ROLLUP,
  row: 'curate / Cost per kept item',
  inputs: { kinds: { 'curate-run': ['run', 'state', 'costUsd', 'costUnknown'] } },
  window: 'day',
  unit: U,
  compute,
  cases: [{ rows: ROWS, now: 0, expected: [{ id: 'curate-usd-burned', period: '2026-11-10', value: 0.5, n: 1, unit: U, missing: ['cost', 'cost-unknown'] }] },
    { rows: CLEAN, now: 0, expected: [{ id: 'curate-usd-burned', period: '2026-11-10', value: 1.25, n: 1, unit: U, missing: [] }] },
    { rows: NO_FAIL, now: 0, expected: [{ id: 'curate-usd-burned', period: '2026-11-10', value: 0, n: 0, unit: U, missing: [] }] }],
};
