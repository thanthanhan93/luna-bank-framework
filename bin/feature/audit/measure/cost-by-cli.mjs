// Measure cost-by-cli: weekly session USD spend split by CLI platform.
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';

const PLATFORMS = ['claude-code', 'opencode', 'agy'];

/** @param {{ 'session-cost': Array<{ platform: string, session: string, parent?: string | null, cost: number | null, costEstimated?: boolean }> }} rows @param {{ period: string }} ctx */
function compute(rows, { period }) {
  const all = rows['session-cost'] ?? [];
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  return PLATFORMS.map(pf => {
    const mine = all.filter(r => r.platform === pf);
    const sessions = new Set(mine.map(r => r.parent ?? r.session));
    const known = mine.filter(r => r.cost !== null);
    const value = known.length ? known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0) : null;
    const missing = [
      ...pi,
      ...(!mine.length ? [pf === 'claude-code' ? 'claude' : pf === 'opencode' ? 'opencode-db' : 'agy-data'] : []),
      ...(known.length < mine.length ? ['cost'] : []),
      ...(mine.some(r => r.costEstimated) ? ['cost-estimated'] : []),
    ];
    return { suffix: pf, value, n: sessions.size, unit: 'usd', missing };
  });
}

const sc = (/** @type {string} */ week, /** @type {string} */ at, /** @type {Record<string, unknown>} */ f) => ({ v: 1, kind: 'session-cost', week, at, ...f });
const ROLLUP = { now: 0, rows: { 'session-cost': [
  sc('2026-W47', '2026-11-19T00:00:00Z', { platform: 'claude-code', session: 's1', cost: 4 }),
  sc('2026-W48', '2026-11-26T00:00:00Z', { platform: 'claude-code', session: 's2', cost: 5 }),
  sc('2026-W47', '2026-11-19T00:00:00Z', { platform: 'opencode', session: 'oc1', parent: null, cost: 2 }),
  sc('2026-W48', '2026-11-26T00:00:00Z', { platform: 'opencode', session: 'oc2', parent: null, cost: 3 }),
  sc('2026-W47', '2026-11-19T00:00:00Z', { platform: 'agy', session: 'a1', parent: null, cost: 3, costEstimated: true }),
  sc('2026-W48', '2026-11-26T00:00:00Z', { platform: 'agy', session: 'a2', parent: null, cost: 1, costEstimated: true }),
] } };

export default {
  id: 'cost-by-cli',
  combine: 'sum',
  rollupCase: ROLLUP,
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'cost', 'costEstimated'] } },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's1', cost: 4 },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's2', cost: null },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'opencode', session: 'oc1', parent: null, cost: 2 },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'agy', session: 'a1', parent: null, cost: 3, costEstimated: true },
      ],
    },
    expected: [
      { id: 'cost-by-cli.claude-code', period: '2026-W49', value: 4, n: 2, unit: 'usd', missing: ['cost'] },
      { id: 'cost-by-cli.opencode', period: '2026-W49', value: 2, n: 1, unit: 'usd', missing: [] },
      { id: 'cost-by-cli.agy', period: '2026-W49', value: 3, n: 1, unit: 'usd', missing: ['cost-estimated'] },
    ],
  }],
};
