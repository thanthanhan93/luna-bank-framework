// Measure real-process-share-of-failing-tests: share (0 to 1, rounded to 0.001) of the period's distinct failing tests whose file spawns real processes.
import { PROCESS_KIND } from '../../../entity/test-kind.mjs';

/** @param {{ 'test-run-week'?: Array<{ runs?: number, tests?: Array<{ file?: string, name?: string, kind?: string, fails?: number }> }> }} rows */
function compute(rows) {
  const list = rows['test-run-week'] ?? [];
  let runs = 0;
  /** @type {Map<string, string | undefined>} */
  const failing = new Map();
  for (const r of list) {
    runs += r.runs ?? 0;
    for (const t of r.tests ?? []) {
      if ((t.fails ?? 0) <= 0 || !t.file || !t.name) continue;
      failing.set(`${t.file}::${t.name}`, t.kind);
    }
  }
  if (failing.size === 0) return [];
  const real = [...failing.values()].filter(k => k === PROCESS_KIND).length;
  return [{ value: Math.round(1000 * real / failing.size) / 1000, n: runs, unit: 'pct' }];
}

const NOW = Date.parse('2026-11-16T00:00:00Z');

export default {
  id: 'real-process-share-of-failing-tests',
  combine: 'recompute',
  coarser: true,
  row: 'orchestrate / No bugs from the process',
  inputs: { kinds: { 'test-run-week': ['runs', 'tests'] } },
  window: 'day-or-week',
  unit: 'pct',
  compute,
  cases: [
    {
      now: NOW,
      rows: {
        'test-run-week': [
          {
            kind: 'test-run-week',
            week: '2026-W45',
            at: '2026-11-09T00:00:00.000Z',
            project: 'p1',
            runs: 4,
            failedRuns: 2,
            tests: [
              { file: 'bin/a.test.mjs', name: 't1', kind: 'process', fails: 2, passes: 2, flakyHeads: 0 },
              { file: 'bin/b.test.mjs', name: 't2', kind: 'unit', fails: 1, passes: 3, flakyHeads: 0 },
              { file: 'bin/c.test.mjs', name: 't3', kind: 'folder', fails: 1, passes: 3, flakyHeads: 0 },
            ],
          },
        ],
      },
      expected: [
        { id: 'real-process-share-of-failing-tests', period: '2026-W45', value: 0.333, n: 4, unit: 'pct', missing: [] },
      ],
    },
    {
      now: NOW,
      rows: {
        'test-run-week': [
          {
            kind: 'test-run-week',
            week: '2026-W45',
            at: '2026-11-09T00:00:00.000Z',
            project: 'p1',
            runs: 3,
            failedRuns: 0,
            tests: [],
          },
        ],
      },
      expected: [],
    },
  ],
};
