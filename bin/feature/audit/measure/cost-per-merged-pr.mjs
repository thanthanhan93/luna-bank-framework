// Measure cost-per-merged-pr: weekly total session USD divided by real PR merges in the action ledger.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';

/** @param {{ action?: string, detail?: string, meta?: { pr?: unknown } }} e */
const isPrMerge = e => e?.action === 'merge' && (Boolean(e.meta?.pr) || /^PR \d+ merged/.test(e.detail || ''));

/** @param {{ 'session-cost': Array<{ cost: number | null, costEstimated?: boolean }> }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-cost'] ?? [];
  const events = forever?.['action-ledger'] ?? [];
  let merges = 0;
  for (const e of events) {
    if (!isPrMerge(e)) continue;
    const ms = Date.parse(e.t);
    if (Number.isFinite(ms) && isoWeek(new Date(ms)) === period) merges++;
  }
  const known = all.filter(r => r.cost !== null);
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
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
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['cost', 'costEstimated'] }, forever: ['action-ledger'] },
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
      'action-ledger': [
        { t: '2026-12-03T10:00:00Z', action: 'merge', detail: 'PR 100 merged 2026-12-03' },
        { t: '2026-12-03T11:00:00Z', action: 'merge', detail: "abc Merge remote-tracking branch 'origin/main'" },
        { t: '2026-12-04T10:00:00Z', action: 'merge', meta: { pr: 101 } },
      ],
    },
    expected: [
      { id: 'cost-per-merged-pr', period: '2026-W49', value: 7.5, n: 2, unit: 'usd', missing: [] },
    ],
  }],
};
