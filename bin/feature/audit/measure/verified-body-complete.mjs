// Measure: share of judged orchestrate PRs whose body states suite result, head and untested parts (J1).
export default {
  id: 'verified-body-complete',
  combine: 'recompute',
  row: 'orchestrate / Verified',
  inputs: { kinds: { 'orca-run': ['pr', 'end'] }, forever: ['judges'] },
  window: 'week',
  unit: 'share',
  /**
   * @param {unknown} rows
   * @param {{ period: string, forever: { judges?: { weeks?: Record<string, { J1?: Array<{ id: string, label: string }> }> } } }} ctx
   */
  compute: (rows, { period, forever }) => {
    const labels = forever.judges?.weeks?.[period]?.J1;
    if (!labels) return [{ value: null, n: 0, missing: ['judge'] }];
    const byPr = new Map();
    for (const r of labels) {
      const pr = r.id.split(':')[0];
      if (!byPr.has(pr)) byPr.set(pr, new Map());
      byPr.get(pr).set(r.id.slice(pr.length + 1), r.label);
    }
    const complete = [...byPr.values()].filter(m => ['suite', 'head', 'untested'].every(f => m.has(f) && m.get(f) !== 'missing'));
    if (!complete.length) return [{ value: null, n: 0, missing: ['judge'] }];
    return [{ value: complete.filter(m => ['suite', 'head', 'untested'].every(f => m.get(f) === 'yes')).length / complete.length, n: complete.length, missing: complete.length < byPr.size ? ['parse'] : [] }];
  },
  cases: [
    {
      now: 0,
      rows: { 'orca-run': [
        { week: '2026-W45', pr: 510, end: 'merge' },
        { week: '2026-W45', pr: 511, end: 'merge' },
      ] },
      forever: { judges: { weeks: { '2026-W45': { J1: [
        { id: '510:suite', label: 'yes' }, { id: '510:head', label: 'yes' }, { id: '510:untested', label: 'yes' },
        { id: '511:suite', label: 'no' }, { id: '511:head', label: 'yes' }, { id: '511:untested', label: 'yes' },
      ] } } } },
      expected: [
        { id: 'verified-body-complete', period: '2026-W45', value: 0.5, n: 2, unit: 'share', missing: [] },
      ],
    },
    {
      now: 0,
      rows: { 'orca-run': [{ week: '2026-W45', pr: 510, end: 'merge' }] },
      forever: { judges: { weeks: {} } },
      expected: [
        { id: 'verified-body-complete', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['judge'] },
      ],
    },
  ],
};
