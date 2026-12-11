// Row comparison of dashboard-recompute: a dashboard row set against a recomputed one, keyed by id and period.

/** @typedef {{ id: string, period: string, value: number | null, n?: number | null, max?: number, optional?: boolean }} CompareRow */
/** @typedef {{ verdict: 'verified' | 'wrong', compared: number, mismatches: string[] }} Comparison */

/** @param {CompareRow} r */
const keyOf = r => `${r.id}@${r.period}`;

/** @param {number | null | undefined} a @param {number | null | undefined} b @param {number} tol */
const same = (a, b, tol) => {
  if (a == null || b == null) return a == null && b == null;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
};

/** @param {CompareRow[]} dashboard @param {CompareRow[]} recomputed @param {{ tol?: number, limit?: number }} [opts] @returns {Comparison} */
export function compareRows(dashboard, recomputed, { tol = 1e-9, limit = 5 } = {}) {
  const mine = new Map(recomputed.map(r => [keyOf(r), r]));
  const theirs = new Map(dashboard.map(r => [keyOf(r), r]));
  const mismatches = [];
  for (const [k, d] of theirs) {
    const r = mine.get(k);
    if (!r) mismatches.push(`${k}: dashboard ${d.value} (n=${d.n}), recompute has no row`);
    else if (r.max !== undefined) {
      if (d.value == null || d.value < /** @type {number} */ (r.value) || d.value > r.max) mismatches.push(`${k}: dashboard ${d.value}, recomputed between ${r.value} and ${r.max}`);
    } else if (!same(d.value, r.value, tol)) mismatches.push(`${k}: dashboard ${d.value}, recomputed ${r.value}`);
    else if (d.n != null && r.n != null && d.n !== r.n) mismatches.push(`${k}: n dashboard ${d.n}, recomputed ${r.n}`);
  }
  for (const [k, r] of mine) if (!theirs.has(k) && !r.optional) mismatches.push(`${k}: recomputed ${r.value} (n=${r.n}), dashboard has no row`);
  const shown = mismatches.slice(0, limit);
  if (mismatches.length > limit) shown.push(`... ${mismatches.length - limit} more`);
  return { verdict: mismatches.length ? 'wrong' : 'verified', compared: theirs.size, mismatches: shown };
}
