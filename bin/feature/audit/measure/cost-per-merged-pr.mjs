// Measure cost-per-merged-pr: weekly session USD of the checkout's project divided by the PRs GitHub lists as merged in that week (`mergedAt` week).
import { cfg } from '../../../infra/config.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { hasPreRemovalPi } from '../measure-kit.mjs';

/** @param {{ 'session-cost': Array<{ cost: number | null, costEstimated?: boolean, project?: string }> }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const repoProject = forever?.['repo-project'] ?? '';
  const all = (rows['session-cost'] ?? []).filter(r => r.project === repoProject);
  const listed = /** @type {Array<{ mergedAt: string }>} */ (forever?.prs ?? []);
  const weeks = listed.map(p => isoWeek(new Date(p.mergedAt)));
  const merges = weeks.filter(w => w === period).length;
  const capped = listed.length >= cfg('gh.merged_prs_limit_count') && period === weeks.reduce((a, w) => (w < a ? w : a), weeks[0]);
  const known = all.filter(r => r.cost !== null);
  const pi = hasPreRemovalPi(period) ? ['pi'] : [];
  const missing = [
    ...pi,
    ...(known.length < all.length ? ['cost'] : []),
    ...(all.some(r => r.costEstimated) ? ['cost-estimated'] : []),
    ...(!merges ? ['merges'] : []),
    ...(capped ? ['merges-capped'] : []),
  ];
  const totalCost = known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0);
  const value = merges && !capped && known.length ? totalCost / merges : null;
  return [{ value, n: merges, unit: 'usd', missing }];
}

export default {
  id: 'cost-per-merged-pr',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['cost', 'costEstimated', 'project'] }, forever: ['prs', 'repo-project'] },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', project: 'p1', cost: 10 },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', project: 'p1', cost: 5 },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', project: 'other', cost: 100 },
      ],
    },
    forever: {
      'repo-project': 'p1',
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
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', project: 'p1', cost: 15 },
      ],
    },
    forever: { 'repo-project': 'p1', prs: [] },
    expected: [
      { id: 'cost-per-merged-pr', period: '2026-W49', value: null, n: 0, unit: 'usd', missing: ['merges'] },
    ],
  }],
};
