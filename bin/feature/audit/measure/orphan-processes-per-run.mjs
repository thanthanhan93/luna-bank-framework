// Measure orphan-processes-per-run: most processes a test run left alive at suite end, max over the period's days and projects.

/** @param {{ 'test-run-week'?: Array<{ runs?: number, orphansMax?: number }> }} rows */
function compute(rows) {
  const list = (rows['test-run-week'] ?? []).filter(r => typeof r.orphansMax === 'number');
  if (list.length === 0) return [];
  let value = 0;
  let n = 0;
  for (const r of list) {
    value = Math.max(value, r.orphansMax ?? 0);
    n += r.runs ?? 0;
  }
  return [{ value, n, unit: 'processes' }];
}

const NOW = Date.parse('2026-11-16T00:00:00Z');
const row = (/** @type {string} */ project, /** @type {Record<string, unknown>} */ f) => ({
  kind: 'test-run-week', week: '2026-W45', at: '2026-11-09T00:00:00.000Z', project, failedRuns: 0, tests: [], ...f,
});

export default {
  id: 'orphan-processes-per-run',
  combine: 'max',
  row: 'orchestrate / No bugs from the process',
  inputs: { kinds: { 'test-run-week': ['orphansMax', 'runs'] } },
  window: 'day-or-week',
  unit: 'processes',
  compute,
  cases: [
    {
      now: NOW,
      rows: { 'test-run-week': [row('p1', { runs: 4, orphansMax: 2 }), row('p2', { runs: 3, orphansMax: 5 })] },
      expected: [{ id: 'orphan-processes-per-run', period: '2026-W45', value: 5, n: 7, unit: 'processes', missing: [] }],
    },
    {
      now: NOW,
      rows: { 'test-run-week': [row('p1', { runs: 4, orphansMax: 1 }), row('p2', { runs: 9 })] },
      expected: [{ id: 'orphan-processes-per-run', period: '2026-W45', value: 1, n: 4, unit: 'processes', missing: [] }],
    },
    {
      now: NOW,
      rows: { 'test-run-week': [row('p1', { runs: 4 })] },
      expected: [],
    },
  ],
};
