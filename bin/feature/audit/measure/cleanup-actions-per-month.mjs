// Count cleanup ledger actions and tokens saved per UTC day by type (a month sums its days).
import { CLEAN_TYPES, parseCleanTokens } from '../measure-kit.mjs';

const CLEAN_TYPE_SET = new Set(CLEAN_TYPES);

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const events = forever?.['action-ledger'] ?? [];
  if (!events.length) return [];
  const byDay = /** @type {Map<string, Record<string, { count: number, tokens: number, tokensN: number }>>} */ (new Map());
  const ensure = (/** @type {string} */ d) => {
    let g = byDay.get(d);
    if (!g) {
      g = Object.fromEntries(CLEAN_TYPES.map(t => [t, { count: 0, tokens: 0, tokensN: 0 }]));
      byDay.set(d, g);
    }
    return g;
  };
  for (const e of events) {
    if (typeof e?.action !== 'string' || !e.action.startsWith('clean:')) continue;
    const type = e.action.slice('clean:'.length);
    if (!CLEAN_TYPE_SET.has(type)) continue;
    const ms = Date.parse(e?.t);
    if (!Number.isFinite(ms)) continue;
    const d = new Date(ms).toISOString().slice(0, 10);
    const bucket = ensure(d)[type];
    bucket.count++;
    const saved = parseCleanTokens(e.detail);
    if (saved !== null) {
      bucket.tokens += saved;
      bucket.tokensN++;
    }
  }
  const out = [];
  for (const [d, g] of [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    for (const type of CLEAN_TYPES) {
      out.push(
        { period: d, suffix: `clean-${type}-count`, value: g[type].count, n: g[type].count, unit: 'events' },
        { period: d, suffix: `clean-${type}-tokens`, value: g[type].tokens, n: g[type].tokensN, unit: 'tokens' },
      );
    }
  }
  return out;
}

export default {
  id: 'cleanup-actions-per-month',
  combine: 'sum',
  row: 'bank-memory / Lean context',
  inputs: { kinds: {}, forever: ['action-ledger'] },
  window: 'month',
  unit: 'events',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', t: '2026-11-10T10:00:00.000Z', action: 'clean:merge', detail: 'before=500 after=200' },
        { project: 'p', t: '2026-11-10T10:05:00.000Z', action: 'clean:promote', detail: 'before=400 after=0' },
        { project: 'p', t: '2026-11-10T10:10:00.000Z', action: 'clean:compress', detail: 'bad detail' },
        { project: 'p', t: '2026-11-10T10:15:00.000Z', action: 'clean:bogus', detail: 'before=100 after=50' },
        { project: 'p', t: '2026-11-10T10:20:00.000Z', action: 'commit', detail: 'ignored' },
      ],
    },
    expected: [
      { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11-10', value: 1, n: 1, unit: 'events', missing: [] },
      { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-11-10', value: 300, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-actions-per-month.clean-compress-count', period: '2026-11-10', value: 1, n: 1, unit: 'events', missing: [] },
      { id: 'cleanup-actions-per-month.clean-compress-tokens', period: '2026-11-10', value: 0, n: 0, unit: 'tokens', missing: [] },
      { id: 'cleanup-actions-per-month.clean-demote-count', period: '2026-11-10', value: 0, n: 0, unit: 'events', missing: [] },
      { id: 'cleanup-actions-per-month.clean-demote-tokens', period: '2026-11-10', value: 0, n: 0, unit: 'tokens', missing: [] },
      { id: 'cleanup-actions-per-month.clean-promote-count', period: '2026-11-10', value: 1, n: 1, unit: 'events', missing: [] },
      { id: 'cleanup-actions-per-month.clean-promote-tokens', period: '2026-11-10', value: 400, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-actions-per-month.clean-remove-count', period: '2026-11-10', value: 0, n: 0, unit: 'events', missing: [] },
      { id: 'cleanup-actions-per-month.clean-remove-tokens', period: '2026-11-10', value: 0, n: 0, unit: 'tokens', missing: [] },
    ],
  }],
};
