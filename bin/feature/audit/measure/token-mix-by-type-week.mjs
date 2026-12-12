// Measure token-mix-by-type-week: tokens per type (fresh input, cache write, cache read, output) and each type's est. cost share.
import { hasPreRemovalPi } from '../measure-kit.mjs';

/** List-price weights per token type, one set for every model: a share of the bill, not dollars. */
const TYPES = /** @type {const} */ ([
  { key: 'in', field: 'in', weight: 1 },
  { key: 'cache-write', field: 'cacheWrite', weight: 1.25 },
  { key: 'cache-read', field: 'cacheRead', weight: 0.1 },
  { key: 'out', field: 'out', weight: 5 },
]);

/** @typedef {{ in: number, out: number, cacheRead: number, cacheWrite: number }} Tokens */

/** @param {{ tokens?: Partial<Record<keyof Tokens, unknown>> | null }} r @returns {Tokens | null} */
function tokensOf(r) {
  const t = r.tokens;
  if (!t || typeof t !== 'object') return null;
  for (const { field } of TYPES) if (typeof t[field] !== 'number' || !Number.isFinite(t[field])) return null;
  return /** @type {Tokens} */ (t);
}

/** @param {{ 'session-cost': Array<{ tokens?: Partial<Record<keyof Tokens, unknown>> | null }> }} rows @param {{ period: string }} ctx */
function compute(rows, { period }) {
  const all = rows['session-cost'];
  if (!all.length) return [];
  const known = /** @type {Tokens[]} */ (all.map(tokensOf).filter(t => t !== null));
  const sum = Object.fromEntries(TYPES.map(({ field }) => [field, known.reduce((a, t) => a + t[field], 0)]));
  const weighted = TYPES.map(({ weight, field }) => weight * sum[field]);
  const estTotal = weighted.reduce((a, b) => a + b, 0);
  const missing = [...(hasPreRemovalPi(period) ? ['pi'] : []), ...(known.length < all.length ? ['tokens'] : [])];
  const n = known.length;
  return [
    ...TYPES.map(({ key, field }) => ({ suffix: `tokens.${key}`, value: known.length ? sum[field] : null, n, unit: 'tokens', missing })),
    ...TYPES.map(({ key }, i) => ({ suffix: `share.${key}`, value: estTotal > 0 ? weighted[i] / estTotal : null, n, num: weighted[i], den: estTotal, unit: 'share', missing })),
  ];
}

/** @param {string} session @param {Record<string, unknown> | null} tokens @param {Record<string, unknown>} [extra] */
const row = (session, tokens, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-25T00:00:00.000Z',
  platform: 'claude-code', session, agent: 'main', tokens, ...extra,
});
const T1 = { in: 100, out: 10, cacheRead: 800, cacheWrite: 80 };
const T2 = { in: 100, out: 20, cacheRead: 200, cacheWrite: 20 };

/** Two days of one week: a day's tokens and weighted parts add up to the week's. */
const ROLLUP = { now: 0, rows: { 'session-cost': [row('s1', T1, { v: 2, day: '2026-11-25' }), row('s2', T2, { v: 2, day: '2026-11-26', at: '2026-11-26T00:00:00.000Z' })] } };

export default {
  id: 'token-mix-by-type-week',
  combine: /** @param {string} s */ s => (s.startsWith('tokens.') ? 'sum' : 'ratio'),
  rollupCase: ROLLUP,
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['tokens.in', 'tokens.out', 'tokens.cacheRead', 'tokens.cacheWrite'] } },
  window: 'day-or-week',
  unit: 'tokens',
  compute,
  cases: [{
    now: 0,
    rows: { 'session-cost': [row('s1', T1), row('s2', T2), row('s3', null)] },
    expected: [
      { id: 'token-mix-by-type-week.tokens.in', period: '2026-W48', value: 200, n: 2, unit: 'tokens', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.tokens.cache-write', period: '2026-W48', value: 100, n: 2, unit: 'tokens', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.tokens.cache-read', period: '2026-W48', value: 1000, n: 2, unit: 'tokens', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.tokens.out', period: '2026-W48', value: 30, n: 2, unit: 'tokens', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.share.in', period: '2026-W48', value: 200 / 575, n: 2, num: 200, den: 575, unit: 'share', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.share.cache-write', period: '2026-W48', value: 125 / 575, n: 2, num: 125, den: 575, unit: 'share', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.share.cache-read', period: '2026-W48', value: 100 / 575, n: 2, num: 100, den: 575, unit: 'share', missing: ['tokens'] },
      { id: 'token-mix-by-type-week.share.out', period: '2026-W48', value: 150 / 575, n: 2, num: 150, den: 575, unit: 'share', missing: ['tokens'] },
    ],
  }],
};
