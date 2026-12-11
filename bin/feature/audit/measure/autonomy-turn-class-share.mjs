// Measure: share of judged orchestrate human turns per J7 class.
const CLASSES = ['C', 'R', 'G', 'A', 'Q', 'F', 'N', 'S', 'X', 'H', 'Z'];

export default {
  id: 'autonomy-turn-class-share',
  combine: 'recompute',
  row: 'orchestrate / Autonomy',
  inputs: { kinds: { 'orca-run': ['item', 'project', 'handoffAt'] }, forever: ['judges'] },
  window: 'week',
  unit: 'share',
  /** @param {Record<string, unknown>} rows @param {{ period: string, forever: Record<string, any> }} ctx */
  compute: (rows, { period, forever }) => {
    const labels = /** @type {{ label: string }[] | undefined} */ (forever.judges?.weeks?.[period]?.J7);
    if (!labels) return [{ value: null, n: 0, missing: ['judge'] }];
    return /** @type {[string, number][]} */ (CLASSES
      .map(c => [c, labels.filter(r => r.label === c).length]))
      .filter(([, c]) => c > 0)
      .map(([c, count]) => ({ suffix: c, value: count / labels.length, n: labels.length, unit: 'share' }));
  },
  cases: [
    {
      now: 0,
      rows: { 'orca-run': [{ week: '2026-W45', project: 'p', item: 'i1', handoffAt: '2026-11-10T00:00:00.000Z' }] },
      forever: { judges: { weeks: { '2026-W45': { J7: [
        { id: 'p/i1:2026-11-10T00:00:00.000Z:1', label: 'G' },
        { id: 'p/i1:2026-11-10T00:00:00.000Z:2', label: 'A' },
        { id: 'p/i1:2026-11-10T00:00:00.000Z:3', label: 'G' },
      ] } } } },
      expected: [
        { id: 'autonomy-turn-class-share.G', period: '2026-W45', value: 2 / 3, n: 3, unit: 'share', missing: [] },
        { id: 'autonomy-turn-class-share.A', period: '2026-W45', value: 1 / 3, n: 3, unit: 'share', missing: [] },
      ],
    },
    {
      now: 0,
      rows: { 'orca-run': [{ week: '2026-W45', project: 'p', item: 'i1', handoffAt: '2026-11-10T00:00:00.000Z' }] },
      forever: { judges: { weeks: {} } },
      expected: [
        { id: 'autonomy-turn-class-share', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['judge'] },
      ],
    },
  ],
};
