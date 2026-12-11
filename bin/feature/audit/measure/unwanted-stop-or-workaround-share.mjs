// Measure: share of judged orchestrate runs that stopped unwanted or needed a workaround (J8), per kind from J3.
const UNWANTED = new Set(['unwanted-stop', 'workaround', 'both']);

export default {
  id: 'unwanted-stop-or-workaround-share',
  combine: 'recompute',
  row: 'orchestrate / Flexibility',
  inputs: { kinds: { 'orca-run': ['item', 'project', 'handoffAt'] }, forever: ['judges'] },
  window: 'week',
  unit: 'share',
  /**
   * @param {unknown} rows
   * @param {{ period: string, forever: { judges?: { weeks?: Record<string, { J8?: Array<{ id: string, label: string }>, J3?: Array<{ id: string, label: string }> }> } } }} ctx
   */
  compute: (rows, { period, forever }) => {
    const judges = forever.judges?.weeks?.[period] ?? {};
    const labels = judges.J8;
    if (!labels) return [{ value: null, n: 0, missing: ['judge'] }];
    const kinds = new Map((judges.J3 ?? []).map(r => [r.id, r.label]));
    /** @param {Array<{ id: string, label: string }>} rs */
    const share = rs => rs.filter(r => UNWANTED.has(r.label)).length / rs.length;
    /** @type {Array<{ suffix?: string, value: number | null, n: number, unit?: string, missing?: string[] }>} */
    const out = [{ value: share(labels), n: labels.length, missing: kinds.size ? [] : ['kind'] }];
    const byKind = new Map();
    for (const r of labels) {
      const k = kinds.get(r.id);
      if (!k) continue;
      if (!byKind.has(k)) byKind.set(k, []);
      byKind.get(k).push(r);
    }
    for (const [k, rs] of [...byKind].sort()) out.push({ suffix: k, value: share(rs), n: rs.length, unit: 'share' });
    return out;
  },
  cases: [
    {
      now: 0,
      rows: { 'orca-run': [
        { week: '2026-W45', project: 'p', item: 'i1', handoffAt: '2026-11-10T00:00:00.000Z' },
        { week: '2026-W45', project: 'p', item: 'i2', handoffAt: '2026-11-11T00:00:00.000Z' },
      ] },
      forever: { judges: { weeks: { '2026-W45': {
        J8: [
          { id: 'p/i1:2026-11-10T00:00:00.000Z', label: 'unwanted-stop' },
          { id: 'p/i2:2026-11-11T00:00:00.000Z', label: 'none' },
        ],
        J3: [
          { id: 'p/i1:2026-11-10T00:00:00.000Z', label: 'feat' },
          { id: 'p/i2:2026-11-11T00:00:00.000Z', label: 'fix' },
        ],
      } } } },
      expected: [
        { id: 'unwanted-stop-or-workaround-share', period: '2026-W45', value: 0.5, n: 2, unit: 'share', missing: [] },
        { id: 'unwanted-stop-or-workaround-share.feat', period: '2026-W45', value: 1, n: 1, unit: 'share', missing: [] },
        { id: 'unwanted-stop-or-workaround-share.fix', period: '2026-W45', value: 0, n: 1, unit: 'share', missing: [] },
      ],
    },
    {
      now: 0,
      rows: { 'orca-run': [{ week: '2026-W45', project: 'p', item: 'i1', handoffAt: '2026-11-10T00:00:00.000Z' }] },
      forever: { judges: { weeks: {} } },
      expected: [
        { id: 'unwanted-stop-or-workaround-share', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['judge'] },
      ],
    },
  ],
};
