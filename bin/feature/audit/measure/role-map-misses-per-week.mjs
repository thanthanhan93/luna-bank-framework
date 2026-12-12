// Measure role-map-misses-per-week: weekly role-map misses and median wait.
import { median } from '../measure-kit.mjs';

/** @param {{ 'role-map-misses': { waitedMs: number, source?: string }[] }} rows */
function compute(rows) {
  const rs = rows['role-map-misses'];
  if (!rs.length) return [];
  const waits = rs.map(r => r.waitedMs).filter(Number.isFinite);
  const bySource = /** @type {Map<string, number>} */ (new Map());
  for (const r of rs) {
    const src = r.source || 'unknown';
    bySource.set(src, (bySource.get(src) ?? 0) + 1);
  }
  const out = [
    { value: rs.length, n: rs.length, unit: 'misses' },
    { suffix: 'waited-ms-median', value: median(waits), n: waits.length, unit: 'ms' },
  ];
  for (const [src, count] of [...bySource].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    out.push({ suffix: `source.${src}`, value: count, n: rs.length, unit: 'misses' });
  }
  return out;
}

/** @param {number} waitedMs @param {string} source */
const row = (waitedMs, source) => ({
  v: 1, kind: 'role-map-misses', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  ts: '2026-11-26T00:00:00.000Z', handle: 'term_1', waitedMs, source,
});

export default {
  id: 'role-map-misses-per-week',
  combine: 'recompute',
  coarser: true,
  row: 'orchestrate / Consistency',
  inputs: { kinds: { 'role-map-misses': ['waitedMs', 'source'] } },
  window: 'day',
  unit: 'misses',
  compute,
  cases: [{
    now: 0,
    rows: {
      'role-map-misses': [
        row(2000, 'guard subagent-start'),
        row(5000, 'context skills'),
        row(4000, 'context skills'),
      ],
    },
    expected: [
      { id: 'role-map-misses-per-week', period: '2026-11-26', value: 3, n: 3, unit: 'misses', missing: [] },
      { id: 'role-map-misses-per-week.waited-ms-median', period: '2026-11-26', value: 4000, n: 3, unit: 'ms', missing: [] },
      { id: 'role-map-misses-per-week.source.context skills', period: '2026-11-26', value: 2, n: 3, unit: 'misses', missing: [] },
      { id: 'role-map-misses-per-week.source.guard subagent-start', period: '2026-11-26', value: 1, n: 3, unit: 'misses', missing: [] },
    ],
  }],
};
