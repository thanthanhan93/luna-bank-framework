// Measure cost-by-project: weekly session USD spend split by project.
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';

/** @param {{ 'session-cost': { project?: string | null, cost: number | null, costEstimated?: boolean }[] }} rows @param {{ period: string }} ctx */
function compute(rows, { period }) {
  const byProj = /** @type {Map<string, { project?: string | null, cost: number | null, costEstimated?: boolean }[]>} */ (new Map());
  for (const r of rows['session-cost']) {
    const k = r.project || 'unknown';
    const g = byProj.get(k);
    if (g) g.push(r);
    else byProj.set(k, [r]);
  }
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return [...byProj]
    .map(([proj, rs]) => {
      const known = rs.filter(r => r.cost !== null);
      const value = known.length ? known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0) : null;
      const missing = [
        ...pi,
        ...(known.length < rs.length ? ['cost'] : []),
        ...(rs.some(r => r.costEstimated) ? ['cost-estimated'] : []),
      ];
      return { suffix: proj, value, n: rs.length, missing };
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.suffix.localeCompare(b.suffix));
}

/** @param {string} project @param {number | null} cost @param {Record<string, unknown>} [extra] */
const row = (project, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform: 'claude-code', session: 's1', agent: 'main', model: 'sonnet', project, directory: '/p',
  cost, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});

export default {
  id: 'cost-by-project',
  combine: 'sum',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['project', 'cost', 'costEstimated'] } },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('alpha', 3),
        row('alpha', 2),
        row('beta', 8),
        row('', null),
      ],
    },
    expected: [
      { id: 'cost-by-project.beta', period: '2026-W48', value: 8, n: 1, unit: 'usd', missing: [] },
      { id: 'cost-by-project.alpha', period: '2026-W48', value: 5, n: 2, unit: 'usd', missing: [] },
      { id: 'cost-by-project.unknown', period: '2026-W48', value: null, n: 1, unit: 'usd', missing: ['cost'] },
    ],
  }],
};
