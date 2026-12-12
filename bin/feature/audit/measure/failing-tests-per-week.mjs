// Measure failing-tests-per-week: distinct failing tests per week, the same count split by test kind, and top 6 by failure count.
import { TEST_KINDS } from '../../../entity/test-kind.mjs';

/** @param {{ 'test-run-week'?: Array<{ runs?: number, tests?: Array<{ file?: string, name?: string, kind?: string, fails?: number }> }> }} rows */
function compute(rows) {
  const list = rows['test-run-week'] ?? [];
  if (list.length === 0) return [];
  let runs = 0;
  /** @type {Map<string, number>} */
  const byTest = new Map();
  /** @type {Map<string, string | undefined>} */
  const kindOf = new Map();
  for (const r of list) {
    runs += r.runs ?? 0;
    for (const t of r.tests ?? []) {
      const fails = t.fails ?? 0;
      if (fails <= 0 || !t.file || !t.name) continue;
      const key = `${t.file}::${t.name}`;
      byTest.set(key, (byTest.get(key) ?? 0) + fails);
      kindOf.set(key, t.kind);
    }
  }
  /** @type {Array<{ suffix?: string, value: number, n: number, unit: string }>} */
  const out = [{ value: byTest.size, n: runs, unit: 'tests' }];
  for (const k of TEST_KINDS) out.push({ suffix: `kind.${k}`, value: [...kindOf.values()].filter(v => v === k).length, n: runs, unit: 'tests' });
  const top = [...byTest].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  for (const [key, fails] of top) out.push({ suffix: `top.${key}`, value: fails, n: runs, unit: 'fails' });
  return out;
}

const NOW = Date.parse('2026-11-16T00:00:00Z');

export default {
  id: 'failing-tests-per-week',
  combine: 'recompute',
  coarser: true,
  row: 'orchestrate / No bugs from the process',
  inputs: { kinds: { 'test-run-week': ['runs', 'tests'] } },
  window: 'day-or-week',
  unit: 'tests',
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
              { file: 'bin/a.test.mjs', name: 't1', kind: 'unit', fails: 2, passes: 2, flakyHeads: 1 },
              { file: 'bin/b.test.mjs', name: 't2', kind: 'process', fails: 1, passes: 3, flakyHeads: 0 },
            ],
          },
          {
            kind: 'test-run-week',
            week: '2026-W45',
            at: '2026-11-09T00:00:00.000Z',
            project: 'p2',
            runs: 2,
            failedRuns: 1,
            tests: [
              { file: 'bin/c.test.mjs', name: 't3', kind: 'process', fails: 3, passes: 0, flakyHeads: 0 },
            ],
          },
        ],
      },
      expected: [
        { id: 'failing-tests-per-week', period: '2026-W45', value: 3, n: 6, unit: 'tests', missing: [] },
        { id: 'failing-tests-per-week.kind.process', period: '2026-W45', value: 2, n: 6, unit: 'tests', missing: [] },
        { id: 'failing-tests-per-week.kind.folder', period: '2026-W45', value: 0, n: 6, unit: 'tests', missing: [] },
        { id: 'failing-tests-per-week.kind.unit', period: '2026-W45', value: 1, n: 6, unit: 'tests', missing: [] },
        { id: 'failing-tests-per-week.kind.removed', period: '2026-W45', value: 0, n: 6, unit: 'tests', missing: [] },
        { id: 'failing-tests-per-week.top.bin/c.test.mjs::t3', period: '2026-W45', value: 3, n: 6, unit: 'fails', missing: [] },
        { id: 'failing-tests-per-week.top.bin/a.test.mjs::t1', period: '2026-W45', value: 2, n: 6, unit: 'fails', missing: [] },
        { id: 'failing-tests-per-week.top.bin/b.test.mjs::t2', period: '2026-W45', value: 1, n: 6, unit: 'fails', missing: [] },
      ],
    },
  ],
};
