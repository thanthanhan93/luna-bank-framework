// Measure curate-dropped-items-per-run.
import { perRunFindings } from '../measure-kit.mjs';

/** @param {string} run @param {number} endedAt */
const end = (run, endedAt) => ({ v: 1, kind: 'curate-end', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', run, endedAt, state: 'ready' });
/** @param {string} run @param {string} at @param {unknown} findings */
const run = (run, at, findings) => ({ v: 3, kind: 'curate-run', week: '2026-W45', at, run, findings });
/** @param {number} n @param {number} m */
const f = (n, m) => ({ bySeverity: { dropped: n }, byClass: { omission: m } });
const ROWS = {
  'curate-end': [end('r1', 1), end('r2', 2), end('r3', 3)],
  'curate-run': [run('r1', '2026-11-10T00:00:00.000Z', f(2, 0)), run('r1', '2026-11-11T00:00:00.000Z', f(4, 2)), run('r2', '2026-11-10T00:00:00.000Z', f(0, 0)), run('r3', '2026-11-10T00:00:00.000Z', null), run('r9', '2026-11-10T00:00:00.000Z', f(9, 9))],
};
const CLEAN = { 'curate-end': [end('r1', 1)], 'curate-run': [run('r1', '2026-11-10T00:00:00.000Z', f(2, 2))] };

export default {
  id: 'curate-dropped-items-per-run',
  combine: 'mean',
  row: 'curate / Reliable',
  inputs: { kinds: { 'curate-end': ['run'], 'curate-run': ['run', 'findings.bySeverity'] } },
  window: { last: 30, group: 'run', by: 'endedAt', of: 'curate-end' },
  unit: 'per run',
  /** @param {Record<string, any>} rows */
  compute: rows => perRunFindings(rows, (/** @type {{ bySeverity: { dropped?: number } }} */ c) => c.bySeverity.dropped ?? 0),
  cases: [
    { rows: ROWS, now: 0, expected: [{ id: 'curate-dropped-items-per-run', period: 'last-30', value: 2, n: 2, unit: 'per run', missing: ['findings.jsonl'] }] },
    { rows: CLEAN, now: 0, expected: [{ id: 'curate-dropped-items-per-run', period: 'last-30', value: 2, n: 1, unit: 'per run', missing: [] }] },
  ],
};
