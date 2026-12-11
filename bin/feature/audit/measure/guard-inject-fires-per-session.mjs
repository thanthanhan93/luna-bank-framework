// Measure guard-inject-fires-per-session.
import { guardFiresPerSession } from '../measure-kit.mjs';

/** @param {string} platform @param {string} guard @param {{ block: number, inject: number }} effects @param {string} [week] */
const g = (platform, guard, effects, week = '2026-W45') => ({ v: 2, kind: 'guard', week, at: '2026-11-10T00:00:00.000Z', platform, project: 'p', guard, kinds: { run: 0, fire: 0, error: 0, dispatcher: 0 }, results: { changed: 0, unchanged: 0, failed: 0 }, effects });
/** @param {string} platform @param {number} sessions @param {string} [week] */
const s = (platform, sessions, week = '2026-W45') => ({ v: 1, kind: 'guard-sessions', week, at: '2026-11-10T00:00:00.000Z', platform, sessions });
const NOW = Date.parse('2026-11-16T00:00:00Z');
const ROWS = { guard: [g('claude-code', 'gd', { block: 1, inject: 0 }), g('claude-code', 'gd', { block: 0, inject: 2 }), g('opencode', 'gd', { block: 0, inject: 1 })], 'guard-sessions': [s('claude-code', 2), s('opencode', 1)] };
const POST = { guard: [g('claude-code', 'gd', { block: 0, inject: 2 }, '2026-W48'), g('opencode', 'gd', { block: 0, inject: 1 }, '2026-W48')], 'guard-sessions': [s('claude-code', 2, '2026-W48'), s('opencode', 1, '2026-W48')] };
const V1 = { guard: [{ v: 1, kind: 'guard', week: '2026-W44', at: '2026-11-03T00:00:00.000Z', project: 'p', guard: 'gd', kinds: { run: 1, fire: 1, error: 0, dispatcher: 0 }, results: { changed: 0, unchanged: 0, failed: 0 } }] };
/** @param {string} pf @param {number} value @param {number} n @param {string} [week] */
const out = (pf, value, n, week = '2026-W45') => ({ id: 'guard-inject-fires-per-session.gd.' + pf, period: week, value, n, unit: 'fires/session', missing: ['eval-rule', ...(pf === 'claude-code' && week <= '2026-W47' ? ['pi-split'] : [])] });

export default {
  id: 'guard-inject-fires-per-session',
  combine: 'recompute',
  row: 'bank-memory / Followed',
  inputs: { kinds: { guard: ['platform', 'guard', 'effects.inject'], 'guard-sessions': ['platform', 'sessions'] } },
  window: 'day-or-week',
  unit: 'fires/session',
  /** @param {Record<string, any>} rows @param {{ period: string }} ctx */
  compute: (rows, { period }) => guardFiresPerSession(rows, 'inject', period),
  cases: [{ rows: ROWS, now: NOW, expected: [out('claude-code', 1, 2), out('opencode', 1, 1)] },
    { rows: V1, now: NOW, expected: [{ id: 'guard-inject-fires-per-session', period: '2026-W44', value: null, n: 0, unit: 'fires/session', missing: ['guard.effects.inject', 'guard.platform'] }] },
    { rows: POST, now: NOW, expected: [out('claude-code', 1, 2, '2026-W48'), out('opencode', 1, 1, '2026-W48')] }],
};
