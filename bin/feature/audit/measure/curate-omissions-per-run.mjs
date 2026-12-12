// Measure curate-omissions-per-run.
import { perRunFindings } from '../measure-kit.mjs';

/** @param {string} run @param {number} endedAt @param {string} [week] */
const end = (run, endedAt, week = '2026-W45', at = '2026-11-10T00:00:00.000Z') => ({ v: 1, kind: 'curate-end', week, at, run, endedAt, state: 'ready' });
/** @param {string} run @param {string} at @param {unknown} findings @param {string} [week] */
const run = (run, at, findings, week = '2026-W45') => ({ v: 3, kind: 'curate-run', week, at, run, findings });
/** @param {number} n @param {number} m */
const f = (n, m) => ({ bySeverity: { dropped: n }, byClass: { omission: m } });
const ROWS = {
  'curate-end': [end('r1', 1), end('r2', 2), end('r3', 3), end('r4', 4, '2026-W46', '2026-11-17T00:00:00.000Z')],
  'curate-run': [run('r1', '2026-11-10T00:00:00.000Z', f(2, 0)), run('r1', '2026-11-10T01:00:00.000Z', f(4, 2)), run('r2', '2026-11-10T00:00:00.000Z', f(0, 0)), run('r3', '2026-11-10T00:00:00.000Z', null), run('r9', '2026-11-10T00:00:00.000Z', f(9, 9)), run('r4', '2026-11-17T00:00:00.000Z', f(1, 3), '2026-W46')],
};
const BACKFILL = { 'curate-end': [{ ...end('r1', 1), day: '2026-11-12' }], 'curate-run': [{ ...run('r1', '2026-11-27T00:00:00.000Z', f(2, 2)), day: '2026-11-12' }] };
const CLEAN = { 'curate-end': [end('r1', 1)], 'curate-run': [run('r1', '2026-11-10T00:00:00.000Z', f(2, 2))] };

export default {
  id: 'curate-omissions-per-run',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Reliable',
  inputs: { kinds: { 'curate-end': ['run'], 'curate-run': ['run', 'findings.byClass'] } },
  window: 'day',
  unit: 'per run',
  /** @param {Record<string, any>} rows */
  compute: rows => perRunFindings(rows, (/** @type {{ byClass: { omission?: number } }} */ c) => c.byClass.omission ?? 0),
  cases: [
    { rows: ROWS, now: 0, expected: [
      { id: 'curate-omissions-per-run', period: '2026-11-10', value: 1, n: 2, unit: 'per run', missing: ['findings.jsonl'] },
      { id: 'curate-omissions-per-run', period: '2026-11-17', value: 3, n: 1, unit: 'per run', missing: [] },
    ] },
    { rows: BACKFILL, now: 0, expected: [{ id: 'curate-omissions-per-run', period: '2026-11-12', value: 2, n: 1, unit: 'per run', missing: [] }] },
    { rows: CLEAN, now: 0, expected: [{ id: 'curate-omissions-per-run', period: '2026-11-10', value: 2, n: 1, unit: 'per run', missing: [] }] },
  ],
};
