// Measure curate-duration-and-manual-share: median duration and manual share per day a run ended.
import { latestPer, median, share } from '../measure-kit.mjs';

/** @param {{ 'curate-run': { run: string, durationMs?: number | null, manual?: boolean | null }[] }} rows */
function compute(rows) {
  const runs = /** @type {{ durationMs?: number | null, manual?: boolean | null }[]} */ (latestPer(rows['curate-run'], 'run'));
  if (!runs.length) return [];
  const durations = runs.map(r => r.durationMs).filter(Number.isFinite);
  const manualCount = runs.filter(r => r.manual === true).length;
  return [
    { suffix: 'duration-median', value: median(durations), n: durations.length, unit: 'ms', missing: durations.length < runs.length ? ['durationMs'] : [] },
    { suffix: 'manual-share', value: share(manualCount, runs.length), n: runs.length, unit: 'share' },
  ];
}

/** @param {string} name @param {string} at @param {number | null} durationMs @param {boolean | null} manual @param {string} [day] */
const run = (name, at, durationMs, manual, day) => ({
  v: 3, kind: 'curate-run', week: '2026-W47', at, run: name, state: 'ready',
  source: 'dir', durationMs, manual, ...(day && { day }),
});

export default {
  id: 'curate-duration-and-manual-share',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Reliable',
  inputs: { kinds: { 'curate-run': ['run', 'durationMs', 'manual'] } },
  window: 'day',
  unit: 'ms',
  compute,
  cases: [{
    now: 0,
    rows: {
      'curate-run': [
        run('r1', '2026-11-17T00:00:00.000Z', 1000, true),
        run('r1', '2026-11-17T01:00:00.000Z', 3000, true),
        run('r2', '2026-11-17T02:00:00.000Z', 5000, false),
        run('r3', '2026-11-17T03:00:00.000Z', null, null),
      ],
    },
    expected: [
      { id: 'curate-duration-and-manual-share.duration-median', period: '2026-11-17', value: 4000, n: 2, unit: 'ms', missing: ['durationMs'] },
      { id: 'curate-duration-and-manual-share.manual-share', period: '2026-11-17', value: 1 / 3, n: 3, unit: 'share', missing: [] },
    ],
  }, {
    now: 0,
    rows: {
      'curate-run': [
        run('r1', '2026-11-20T09:00:00.000Z', 1000, true, '2026-11-17'),
        run('r2', '2026-11-20T09:00:00.000Z', 5000, false, '2026-11-18'),
        run('r3', '2026-11-20T09:00:00.000Z', 9000, false, '2026-11-18'),
      ],
    },
    expected: [
      { id: 'curate-duration-and-manual-share.duration-median', period: '2026-11-17', value: 1000, n: 1, unit: 'ms', missing: [] },
      { id: 'curate-duration-and-manual-share.manual-share', period: '2026-11-17', value: 1, n: 1, unit: 'share', missing: [] },
      { id: 'curate-duration-and-manual-share.duration-median', period: '2026-11-18', value: 7000, n: 2, unit: 'ms', missing: [] },
      { id: 'curate-duration-and-manual-share.manual-share', period: '2026-11-18', value: 0, n: 2, unit: 'share', missing: [] },
    ],
  }],
};
