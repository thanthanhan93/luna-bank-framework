// Measure cost-by-model: weekly session USD spend split by model.
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';

/** @param {{ 'session-cost': { model?: string | null, cost: number | null, costEstimated?: boolean }[] }} rows @param {{ period: string }} ctx */
function compute(rows, { period }) {
  const byModel = /** @type {Map<string, { model?: string | null, cost: number | null, costEstimated?: boolean }[]>} */ (new Map());
  for (const r of rows['session-cost']) {
    const k = r.model || 'unknown';
    const g = byModel.get(k);
    if (g) g.push(r);
    else byModel.set(k, [r]);
  }
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return [...byModel]
    .map(([model, rs]) => {
      const known = rs.filter(r => r.cost !== null);
      const value = known.length ? known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0) : null;
      const missing = [
        ...pi,
        ...(known.length < rs.length ? ['cost'] : []),
        ...(rs.some(r => r.costEstimated) ? ['cost-estimated'] : []),
      ];
      return { suffix: model, value, n: rs.length, missing };
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.suffix.localeCompare(b.suffix));
}

/** @param {string | null} model @param {number | null} cost @param {Record<string, unknown>} [extra] */
const row = (model, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform: 'claude-code', session: 's1', agent: 'main', model, project: 'p', directory: '/p',
  cost, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});

export default {
  id: 'cost-by-model',
  combine: 'sum',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['model', 'cost', 'costEstimated'] } },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('sonnet', 2.5),
        row('sonnet', 1.5),
        row('opus', 10),
        row(null, null),
        row('gemini', 1, { costEstimated: true }),
      ],
    },
    expected: [
      { id: 'cost-by-model.opus', period: '2026-W48', value: 10, n: 1, unit: 'usd', missing: [] },
      { id: 'cost-by-model.sonnet', period: '2026-W48', value: 4, n: 2, unit: 'usd', missing: [] },
      { id: 'cost-by-model.gemini', period: '2026-W48', value: 1, n: 1, unit: 'usd', missing: ['cost-estimated'] },
      { id: 'cost-by-model.unknown', period: '2026-W48', value: null, n: 1, unit: 'usd', missing: ['cost'] },
    ],
  }],
};
