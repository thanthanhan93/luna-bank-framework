// Measure subagent-cost-share: subagent share of session USD spend.
import { hasPreRemovalPi } from '../measure-kit.mjs';

/** @typedef {{ platform: string, agent: string | null, parent: string | null, cost: number | null, costEstimated?: boolean }} SessionCostRow */

/** @param {SessionCostRow} r */
const isSubagent = r => Boolean(r.parent) || (r.platform === 'claude-code' && typeof r.agent === 'string' && r.agent !== '' && r.agent !== 'main');

/**
 * @param {{ 'session-cost': SessionCostRow[] }} rows
 * @param {{ period: string }} ctx
 */
function compute(rows, { period }) {
  const all = rows['session-cost'];
  if (!all.length) return [];
  const known = all.filter(r => r.cost !== null);
  const subRows = known.filter(isSubagent);
  const parentRows = known.filter(r => !isSubagent(r));
  const subUsd = subRows.reduce((s, r) => s + /** @type {number} */ (r.cost), 0);
  const parentUsd = parentRows.reduce((s, r) => s + /** @type {number} */ (r.cost), 0);
  const totalUsd = subUsd + parentUsd;
  const missing = [
    ...(hasPreRemovalPi(period) ? ['pi'] : []),
    ...(known.length < all.length ? ['cost'] : []),
    ...(all.some(r => r.costEstimated) ? ['cost-estimated'] : []),
  ];
  return [
    { value: totalUsd > 0 ? subUsd / totalUsd : null, n: known.length, ...(known.length && { num: subUsd, den: totalUsd }), unit: 'share', missing },
    { suffix: 'subagent-usd', value: known.length ? subUsd : null, n: subRows.length, unit: 'usd', missing },
    { suffix: 'parent-usd', value: known.length ? parentUsd : null, n: parentRows.length, unit: 'usd', missing },
  ];
}

/**
 * @param {string | null} agent
 * @param {string | null} parent
 * @param {number | null} cost
 * @param {Record<string, unknown>} [extra]
 */
const row = (agent, parent, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform: 'claude-code', session: 's1', parent, agent, model: 'sonnet', project: 'p', directory: '/p',
  cost, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});

export default {
  id: 'subagent-cost-share',
  combine: /** @param {string} s */ s => (s === '' ? 'ratio' : 'sum'),
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['platform', 'agent', 'parent', 'cost', 'costEstimated'] } },
  window: 'day-or-week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('main', null, 6),
        row('luna-bank:reviewer', null, 3),
        row(null, 'ses_p', 1),
      ],
    },
    expected: [
      { id: 'subagent-cost-share', period: '2026-W48', value: 0.4, n: 3, num: 4, den: 10, unit: 'share', missing: [] },
      { id: 'subagent-cost-share.subagent-usd', period: '2026-W48', value: 4, n: 2, unit: 'usd', missing: [] },
      { id: 'subagent-cost-share.parent-usd', period: '2026-W48', value: 6, n: 1, unit: 'usd', missing: [] },
    ],
  }, {
    now: 0,
    rows: {
      'session-cost': [
        row('main', null, 3),
        row('lead', null, 5, { platform: 'opencode', session: 'oc1' }),
        row('general', 'oc1', 2, { platform: 'opencode', session: 'oc2' }),
      ],
    },
    expected: [
      { id: 'subagent-cost-share', period: '2026-W48', value: 0.2, n: 3, num: 2, den: 10, unit: 'share', missing: [] },
      { id: 'subagent-cost-share.subagent-usd', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: [] },
      { id: 'subagent-cost-share.parent-usd', period: '2026-W48', value: 8, n: 2, unit: 'usd', missing: [] },
    ],
  }],
};
