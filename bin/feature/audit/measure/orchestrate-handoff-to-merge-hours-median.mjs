// Measure median handoff-to-merge time from orca-run rows.
import { median } from '../measure-kit.mjs';

/** @param {string} week @param {string} end @param {string} handoffAt @param {string} endedAt */
const row = (week, end, handoffAt, endedAt) => ({
  v: 1, kind: 'orca-run', week, at: endedAt, project: 'p', item: 'i', lead: 't1', cli: 'claude',
  handoffAt, endedAt, end, sessions: [],
});

export default {
  id: 'orchestrate-handoff-to-merge-hours-median',
  combine: 'recompute',
  coarser: true,
  row: 'orchestrate / Time',
  inputs: { kinds: { 'orca-run': ['end', 'handoffAt', 'endedAt'] } },
  window: 'day',
  unit: 'hours',
  /** @param {{ 'orca-run': { end: string, handoffAt: string, endedAt: string }[] }} rows */
  compute: rows => {
    const hours = rows['orca-run']
      .filter(r => r.end === 'merge')
      .map(r => (Date.parse(r.endedAt) - Date.parse(r.handoffAt)) / 36e5)
      .filter(Number.isFinite);
    return [{ value: median(hours), n: hours.length, samples: hours }];
  },
  cases: [{
    now: 0,
    rows: {
      'orca-run': [
        row('2026-W45', 'merge', '2026-11-10T10:00:00.000Z', '2026-11-10T12:00:00.000Z'),
        row('2026-W45', 'merge', '2026-11-10T14:00:00.000Z', '2026-11-10T18:00:00.000Z'),
        row('2026-W45', 'drop', '2026-11-10T00:00:00.000Z', '2026-11-10T20:00:00.000Z'),
        row('2026-W46', 'drop', '2026-11-17T00:00:00.000Z', '2026-11-17T01:00:00.000Z'),
      ],
    },
    expected: [
      { id: 'orchestrate-handoff-to-merge-hours-median', period: '2026-11-10', value: 3, n: 2, samples: [2, 4], unit: 'hours', missing: [] },
      { id: 'orchestrate-handoff-to-merge-hours-median', period: '2026-11-17', value: null, n: 0, samples: [], unit: 'hours', missing: [] },
    ],
  }],
};
