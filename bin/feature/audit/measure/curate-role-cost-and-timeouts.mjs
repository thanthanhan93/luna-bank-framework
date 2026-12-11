// Measure curate-role-cost-and-timeouts: weekly avg cost and fail share per role.
import { median, share } from '../measure-kit.mjs';

/** @param {{ 'curate-role': { role: string, ok: boolean, costUsd: number | null, durationMs: number | null }[] }} rows */
function compute(rows) {
  const byRole = /** @type {Map<string, { role: string, ok: boolean, costUsd: number | null, durationMs: number | null }[]>} */ (new Map());
  for (const r of rows['curate-role']) {
    const list = byRole.get(r.role);
    if (list) list.push(r);
    else byRole.set(r.role, [r]);
  }
  const out = [];
  for (const [role, rs] of [...byRole].sort((a, b) => a[0].localeCompare(b[0]))) {
    const known = rs.filter(r => r.costUsd !== null && Number.isFinite(r.costUsd));
    const avgCost = known.length ? known.reduce((s, r) => s + /** @type {number} */ (r.costUsd), 0) / known.length : null;
    const failed = rs.filter(r => !r.ok);
    const durs = rs.map(r => r.durationMs).filter(Number.isFinite);
    out.push(
      { suffix: `avg-cost.${role}`, value: avgCost, n: known.length, unit: 'usd/call', missing: known.length < rs.length ? ['cost'] : [] },
      { suffix: `fail-share.${role}`, value: share(failed.length, rs.length), n: rs.length, unit: 'share', missing: ['timeout-class'] },
      { suffix: `duration-median.${role}`, value: median(durs), n: durs.length, unit: 'ms' },
    );
  }
  return out;
}

/** @param {string} role @param {number} attempt @param {boolean} ok @param {number | null} costUsd @param {number | null} durationMs */
const row = (role, attempt, ok, costUsd, durationMs) => ({
  v: 1, kind: 'curate-role', week: '2026-W47', at: '2026-11-20T00:00:00.000Z',
  run: '20261120-000000-p', role, attempt, step: role, model: 'sonnet', effort: null, ok, costUsd, durationMs,
});

export default {
  id: 'curate-role-cost-and-timeouts',
  combine: 'recompute',
  row: 'curate / Cost per kept item',
  inputs: { kinds: { 'curate-role': ['role', 'ok', 'costUsd', 'durationMs'] } },
  window: 'day',
  unit: 'usd/call',
  compute,
  cases: [{
    now: 0,
    rows: {
      'curate-role': [
        row('drafter', 1, true, 0.4, 20000),
        row('drafter', 2, false, 0.6, 600000),
        row('writer', 1, true, 0.3, 15000),
      ],
    },
    expected: [
      { id: 'curate-role-cost-and-timeouts.avg-cost.drafter', period: '2026-11-20', value: 0.5, n: 2, unit: 'usd/call', missing: [] },
      { id: 'curate-role-cost-and-timeouts.fail-share.drafter', period: '2026-11-20', value: 0.5, n: 2, unit: 'share', missing: ['timeout-class'] },
      { id: 'curate-role-cost-and-timeouts.duration-median.drafter', period: '2026-11-20', value: 310000, n: 2, unit: 'ms', missing: [] },
      { id: 'curate-role-cost-and-timeouts.avg-cost.writer', period: '2026-11-20', value: 0.3, n: 1, unit: 'usd/call', missing: [] },
      { id: 'curate-role-cost-and-timeouts.fail-share.writer', period: '2026-11-20', value: 0, n: 1, unit: 'share', missing: ['timeout-class'] },
      { id: 'curate-role-cost-and-timeouts.duration-median.writer', period: '2026-11-20', value: 15000, n: 1, unit: 'ms', missing: [] },
    ],
  }],
};
