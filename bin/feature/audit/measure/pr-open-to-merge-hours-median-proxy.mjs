// Measure median PR open-to-merge time.
import { DAY_MS } from '../../../infra/config.mjs';
import { median } from '../measure-kit.mjs';

export default {
  id: 'pr-open-to-merge-hours-median-proxy', row: 'orchestrate / Time',
  inputs: { kinds: {}, forever: ['prs'] }, window: { days: [0, 7] }, unit: 'hours',
  compute: (_rows, { forever, now }) => {
    const hours = (forever.prs ?? []).filter(p => now - Date.parse(p.mergedAt) < 7 * DAY_MS).map(p => (Date.parse(p.mergedAt) - Date.parse(p.createdAt)) / 36e5);
    return [{ value: median(hours), n: hours.length, missing: ['request-time'] }];
  },
  cases: [{ now: Date.parse('2026-11-16T00:00:00Z'), rows: {}, forever: { prs: [{ createdAt: '2026-11-15T20:00:00Z', mergedAt: '2026-11-15T22:00:00Z' }, { createdAt: '2026-11-14T20:00:00Z', mergedAt: '2026-11-15T00:00:00Z' }, { createdAt: '2026-11-01T00:00:00Z', mergedAt: '2026-11-09T00:00:00Z' }] }, expected: [{ id: 'pr-open-to-merge-hours-median-proxy', period: 'days-0-7', value: 3, n: 2, unit: 'hours', missing: ['request-time'] }] }],
};
