// Measure curate-success-share: per week, the share of runs whose newest state ends ready, reviewed, committed or closed.
import { latestPer, share } from '../measure-kit.mjs';

const OK = new Set(['ready', 'reviewed', 'committed', 'closed']);

/** @param {{ 'curate-run': { run: string, state: string }[] }} rows */
function compute(rows) {
  const runs = /** @type {{ state: string }[]} */ (latestPer(rows['curate-run'], 'run'));
  if (!runs.length) return [];
  return [{ value: share(runs.filter(r => OK.has(r.state)).length, runs.length), n: runs.length }];
}

/** @param {string} name @param {string} at @param {string} state @param {string} [week] */
const run = (name, at, state, week = '2026-W45') => ({ v: 3, kind: 'curate-run', week, at, run: name, state, source: 'ledger' });
const ROWS = { 'curate-run': [
  run('r1', '2026-11-10T00:00:00.000Z', 'failed'),
  run('r1', '2026-11-10T01:00:00.000Z', 'ready'),
  run('r2', '2026-11-10T00:00:00.000Z', 'failed'),
  run('r3', '2026-11-10T00:00:00.000Z', 'committed'),
  run('r4', '2026-11-10T00:00:00.000Z', 'running'),
  run('r6', '2026-11-10T00:00:00.000Z', 'closed'),
] };
const POST = { 'curate-run': [run('r5', '2026-11-16T00:00:00.000Z', 'reviewed', '2026-W46'), run('r5', '2026-11-16T01:00:00.000Z', 'running', '2026-W46')] };
const U = 'share';

export default {
  id: 'curate-success-share',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Reliable',
  inputs: { kinds: { 'curate-run': ['run', 'state'] } },
  window: 'day',
  unit: U,
  compute,
  cases: [{ rows: ROWS, now: 0, expected: [{ id: 'curate-success-share', period: '2026-11-10', value: 0.6, n: 5, unit: U, missing: [] }] },
    { rows: POST, now: 0, expected: [{ id: 'curate-success-share', period: '2026-11-16', value: 0, n: 1, unit: U, missing: [] }] }],
};
