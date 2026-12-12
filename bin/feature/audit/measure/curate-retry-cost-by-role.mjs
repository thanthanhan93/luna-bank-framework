// Measure curate-retry-cost-by-role: per day and curate role, calls, retries (attempt above 1), cost of all calls and cost of the retries, from the day-filed `curate-role` rows.

/** @typedef {{ role: string, attempt: number, costUsd: number | null }} RoleRow */

/** @param {{ 'curate-role': RoleRow[] }} rows */
function compute(rows) {
  const byRole = /** @type {Map<string, RoleRow[]>} */ (new Map());
  for (const r of rows['curate-role']) byRole.set(r.role, [...(byRole.get(r.role) ?? []), r]);
  /** @param {RoleRow[]} rs */
  const usd = rs => {
    const known = rs.filter(r => Number.isFinite(r.costUsd));
    return { value: known.reduce((s, r) => s + /** @type {number} */ (r.costUsd), 0), n: known.length, unit: 'usd', missing: known.length < rs.length ? ['cost'] : [] };
  };
  return [...byRole].sort((a, b) => a[0].localeCompare(b[0])).flatMap(([role, rs]) => {
    const retries = rs.filter(r => r.attempt > 1);
    return [
      { suffix: `calls.${role}`, value: rs.length, n: rs.length, unit: 'calls' },
      { suffix: `retries.${role}`, value: retries.length, n: retries.length, unit: 'calls' },
      { suffix: `cost.${role}`, ...usd(rs) },
      { suffix: `retry-cost.${role}`, ...usd(retries) },
    ];
  });
}

/** @param {string} role @param {number} attempt @param {number | null} costUsd @param {string} [day] */
const row = (role, attempt, costUsd, day = '2026-11-20') => ({
  v: 2, kind: 'curate-role', week: '2026-W47', day, at: '2026-11-25T00:00:00.000Z',
  run: '20261120-000000-p', role, attempt, step: role, model: 'sonnet', effort: null, ok: true, costUsd, durationMs: 1,
});

/** @param {string} id @param {string} period @param {number} value @param {number} n @param {string} unit @param {string[]} [missing] */
const out = (id, period, value, n, unit, missing = []) => ({ id: `curate-retry-cost-by-role.${id}`, period, value, n, unit, missing });

export default {
  id: 'curate-retry-cost-by-role',
  combine: 'sum',
  row: 'curate / Cost per kept item',
  inputs: { kinds: { 'curate-role': ['role', 'attempt', 'costUsd'] } },
  window: 'day',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: { 'curate-role': [
      row('drafter', 1, 0.4), row('drafter', 2, 0.6), row('drafter', 3, null), row('writer', 1, 0.3),
      row('writer', 1, 9, '2026-11-21'),
    ] },
    expected: [
      out('calls.drafter', '2026-11-20', 3, 3, 'calls'),
      out('retries.drafter', '2026-11-20', 2, 2, 'calls'),
      out('cost.drafter', '2026-11-20', 1, 2, 'usd', ['cost']),
      out('retry-cost.drafter', '2026-11-20', 0.6, 1, 'usd', ['cost']),
      out('calls.writer', '2026-11-20', 1, 1, 'calls'),
      out('retries.writer', '2026-11-20', 0, 0, 'calls'),
      out('cost.writer', '2026-11-20', 0.3, 1, 'usd'),
      out('retry-cost.writer', '2026-11-20', 0, 0, 'usd'),
      out('calls.writer', '2026-11-21', 1, 1, 'calls'),
      out('retries.writer', '2026-11-21', 0, 0, 'calls'),
      out('cost.writer', '2026-11-21', 9, 1, 'usd'),
      out('retry-cost.writer', '2026-11-21', 0, 0, 'usd'),
    ],
  }],
};
