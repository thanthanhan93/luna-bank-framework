// Measure mean owner human turns per orchestrate run.
/** @param {string} week @param {number | null} ownerTurns */
const row = (week, ownerTurns) => ({
  v: 1, kind: 'orca-run', week, at: '2026-11-10T00:00:00.000Z', project: 'p', item: 'i', lead: 't1', cli: 'claude',
  handoffAt: '2026-11-10T00:00:00.000Z', endedAt: '2026-11-10T01:00:00.000Z', end: 'merge', sessions: [], ownerTurns,
});

export default {
  id: 'orchestrate-owner-turns-per-run',
  combine: 'mean',
  row: 'orchestrate / Autonomy',
  inputs: { kinds: { 'orca-run': ['ownerTurns'] }, forever: ['judges'] },
  window: 'week',
  unit: 'turns',
  /** @param {{ 'orca-run': { ownerTurns: number | null }[] }} rows @param {{ period: string, forever: Record<string, any> }} ctx */
  compute: (rows, { period, forever }) => {
    const all = rows['orca-run'];
    const have = /** @type {number[]} */ (all.map(r => r.ownerTurns).filter(v => typeof v === 'number'));
    const judged = Boolean(forever.judges?.weeks?.[period]?.J7);
    const missing = [...(judged ? [] : ['judge']), ...(have.length < all.length ? ['transcript'] : [])];
    return [{ value: have.length ? have.reduce((a, b) => a + b, 0) / have.length : null, n: have.length, missing }];
  },
  cases: [{
    now: 0,
    rows: { 'orca-run': [row('2026-W45', 1), row('2026-W45', 3), row('2026-W46', 2), row('2026-W46', null)] },
    forever: { judges: { weeks: { '2026-W46': { J7: [{ id: 'p/i:2026-11-10T00:00:00.000Z:1', label: 'G' }] } } } },
    expected: [
      { id: 'orchestrate-owner-turns-per-run', period: '2026-W45', value: 2, n: 2, unit: 'turns', missing: ['judge'] },
      { id: 'orchestrate-owner-turns-per-run', period: '2026-W46', value: 2, n: 1, unit: 'turns', missing: ['transcript'] },
    ],
  }],
};
