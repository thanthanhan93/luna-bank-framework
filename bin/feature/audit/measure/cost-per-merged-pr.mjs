// Measure cost-per-merged-pr: weekly total session USD divided by the PRs GitHub lists as merged in that week (`mergedAt` week).
import { isoWeek } from '../../../entity/period.mjs';
import { hasPreRemovalPi } from '../measure-kit.mjs';

/** @param {{ 'session-cost': Array<{ cost: number | null, costEstimated?: boolean }> }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-cost'] ?? [];
  const merges = /** @type {Array<{ mergedAt: string }>} */ (forever?.prs ?? []).filter(p => isoWeek(new Date(p.mergedAt)) === period).length;
  const known = all.filter(r => r.cost !== null);
  const pi = hasPreRemovalPi(period) ? ['pi'] : [];
  const missing = [
    ...pi,
    ...(known.length < all.length ? ['cost'] : []),
    ...(all.some(r => r.costEstimated) ? ['cost-estimated'] : []),
    ...(!merges ? ['merges'] : []),
  ];
  const totalCost = known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0);
  const value = merges && known.length ? totalCost / merges : null;
  return [{ value, n: merges, unit: 'usd', missing }];
}

export default {
  id: 'cost-per-merged-pr',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['cost', 'costEstimated'] }, forever: ['prs'] },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', cost: 10 },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', cost: 5 },
      ],
    },
    forever: {
      prs: [
        { number: 100, mergedAt: '2026-12-03T10:00:00Z' },
        { number: 101, mergedAt: '2026-12-04T10:00:00Z' },
        { number: 102, mergedAt: '2026-12-04T11:00:00Z' },
        { number: 90, mergedAt: '2026-11-26T11:00:00Z' },
      ],
    },
    expected: [
      { id: 'cost-per-merged-pr', period: '2026-W49', value: 5, n: 3, unit: 'usd', missing: [] },
    ],
  }, {
    now: 0,
    rows: {
      'session-cost': [
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', cost: 15 },
      ],
    },
    forever: { prs: [] },
    expected: [
      { id: 'cost-per-merged-pr', period: '2026-W49', value: null, n: 0, unit: 'usd', missing: ['merges'] },
    ],
  }],
};
