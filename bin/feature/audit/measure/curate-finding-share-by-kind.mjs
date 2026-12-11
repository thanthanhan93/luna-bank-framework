// Measure curate-finding-share-by-kind: weekly share of findings by kind.
import { share } from '../measure-kit.mjs';

/** @param {{ 'curate-finding': { severity: string, class?: string | null }[] }} rows */
function compute(rows) {
  const rs = rows['curate-finding'], n = rs.length;
  if (!n) return [];
  const counts = /** @type {Map<string, number>} */ (new Map());
  for (const r of rs) {
    const k = r.class || r.severity;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, c]) => ({ suffix: k, value: share(c, n), n }));
}

/** @param {number} seq @param {string} severity @param {string | null} [cls] */
const row = (seq, severity, cls = null) => ({
  v: 1, kind: 'curate-finding', week: '2026-W47', at: '2026-11-20T00:00:00.000Z',
  run: '20261120-000000-p', seq, severity, step: 'verify', role: null, attempt: null, class: cls,
});

export default {
  id: 'curate-finding-share-by-kind',
  combine: 'recompute',
  row: 'curate / Reliable',
  inputs: { kinds: { 'curate-finding': ['severity', 'class'] } },
  window: 'week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: {
      'curate-finding': [
        row(0, 'error', 'omission'),
        row(1, 'error', 'omission'),
        row(2, 'warn', null),
        row(3, 'error', 'format'),
      ],
    },
    expected: [
      { id: 'curate-finding-share-by-kind.omission', period: '2026-W47', value: 0.5, n: 4, unit: 'share', missing: [] },
      { id: 'curate-finding-share-by-kind.format', period: '2026-W47', value: 0.25, n: 4, unit: 'share', missing: [] },
      { id: 'curate-finding-share-by-kind.warn', period: '2026-W47', value: 0.25, n: 4, unit: 'share', missing: [] },
    ],
  }],
};
