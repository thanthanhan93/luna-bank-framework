// Measure: share of judged orchestrate runs per task kind (J3).
const KINDS = ['feat', 'fix', 'refactor', 'docs-spec', 'research', 'chore'];

export default {
  id: 'consistency-run-kind-share',
  combine: 'recompute',
  row: 'orchestrate / Consistency',
  inputs: { kinds: { 'orca-run': ['item', 'project', 'handoffAt'] }, forever: ['judges'] },
  window: 'week',
  unit: 'share',
  /** @param {Record<string, unknown>} rows @param {{ period: string, forever: Record<string, any> }} ctx */
  compute: (rows, { period, forever }) => {
    const labels = /** @type {{ label: string }[] | undefined} */ (forever.judges?.weeks?.[period]?.J3);
    if (!labels) return [{ value: null, n: 0, missing: ['judge'] }];
    return /** @type {[string, number][]} */ (KINDS
      .map(k => [k, labels.filter(r => r.label === k).length]))
      .filter(([, c]) => c > 0)
      .map(([k, c]) => ({ suffix: k, value: c / labels.length, n: labels.length, unit: 'share' }));
  },
  cases: [
    {
      now: 0,
      rows: { 'orca-run': [
        { week: '2026-W45', project: 'p', item: 'i1', handoffAt: '2026-11-10T00:00:00.000Z' },
        { week: '2026-W45', project: 'p', item: 'i2', handoffAt: '2026-11-11T00:00:00.000Z' },
      ] },
      forever: { judges: { weeks: { '2026-W45': { J3: [
        { id: 'p/i1:2026-11-10T00:00:00.000Z', label: 'feat' },
        { id: 'p/i2:2026-11-11T00:00:00.000Z', label: 'fix' },
        { id: 'p/i3:2026-11-12T00:00:00.000Z', label: 'fix' },
      ] } } } },
      expected: [
        { id: 'consistency-run-kind-share.feat', period: '2026-W45', value: 1 / 3, n: 3, unit: 'share', missing: [] },
        { id: 'consistency-run-kind-share.fix', period: '2026-W45', value: 2 / 3, n: 3, unit: 'share', missing: [] },
      ],
    },
    {
      now: 0,
      rows: { 'orca-run': [{ week: '2026-W45', project: 'p', item: 'i1', handoffAt: '2026-11-10T00:00:00.000Z' }] },
      forever: { judges: { weeks: {} } },
      expected: [
        { id: 'consistency-run-kind-share', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['judge'] },
      ],
    },
  ],
};
