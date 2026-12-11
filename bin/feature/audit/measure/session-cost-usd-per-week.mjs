// Measure session-cost-usd-per-week.
import { perPlatformSessions } from '../measure-kit.mjs';

/** @param {{ cost: number | null }[]} rows */
const costSum = rows => {
  const known = rows.filter(r => r.cost !== null);
  return known.length ? known.reduce((a, r) => a + /** @type {number} */ (r.cost), 0) : null;
};

const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
/** @param {string} platform @param {string} session @param {number | null} cost @param {Record<string, unknown>} [extra] */
const row = (platform, session, cost, extra = {}) => ({ v: 1, kind: 'session-cost', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', platform, session, agent: 'main', cost, tokens: tok, ...extra });
const ROWS = { 'session-cost': [row('claude-code', 's1', 1), row('claude-code', 's1', 2), row('claude-code', 's2', 3), row('opencode', 'ses_p', 4, { parent: null }), row('opencode', 'ses_c', 5, { parent: 'ses_p' }), row('agy', 'agy_p', 1.5, { parent: null, costEstimated: true }), row('agy', 'agy_c', 2.5, { parent: 'agy_p', costEstimated: true })] };
const POST = { 'session-cost': [row('claude-code', 's3', 2, { week: '2026-W48' }), row('opencode', 'ses_post', 3, { week: '2026-W48', parent: null }), row('agy', 'agy_post', 3, { week: '2026-W48', parent: null, costEstimated: true })] };
const NOW = Date.parse('2026-11-16T00:00:00Z');

const GAPS = { 'session-cost': [row('claude-code', 's1', null), row('claude-code', 's2', 3)] };
const AGY_UNK = { 'session-cost': [row('agy', 'agy_u', null, { week: '2026-W48', parent: null, costEstimated: true })] };
const AGY_PART = { 'session-cost': [row('agy', 'agy_u', null, { week: '2026-W48', parent: null, costEstimated: true }), row('agy', 'agy_k', 2.5, { week: '2026-W48', parent: null, costEstimated: true })] };

export default {
  id: 'session-cost-usd-per-week',
  combine: 'sum',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'cost', 'costEstimated'] } },
  window: 'day-or-week',
  unit: 'usd',
  /** @param {{ 'session-cost': Record<string, any>[] }} rows @param {{ period: string }} ctx */
  compute: (rows, { period }) => perPlatformSessions(rows['session-cost'], costSum, 'usd', period),
  cases: [{ rows: ROWS, now: NOW, expected: [{ id: 'session-cost-usd-per-week.claude-code', period: '2026-W45', value: 6, n: 2, unit: 'usd', missing: ['pi'] }, { id: 'session-cost-usd-per-week.opencode', period: '2026-W45', value: 9, n: 1, unit: 'usd', missing: ['pi'] }, { id: 'session-cost-usd-per-week.agy', period: '2026-W45', value: 4, n: 1, unit: 'usd', missing: ['pi', 'cost-estimated'] }] },
    { rows: GAPS, now: NOW, expected: [{ id: 'session-cost-usd-per-week.claude-code', period: '2026-W45', value: 3, n: 2, unit: 'usd', missing: ['pi', 'router-db'] }, { id: 'session-cost-usd-per-week.opencode', period: '2026-W45', value: null, n: 0, unit: 'usd', missing: ['pi', 'opencode-db'] }, { id: 'session-cost-usd-per-week.agy', period: '2026-W45', value: null, n: 0, unit: 'usd', missing: ['pi', 'agy-data'] }] },
    { rows: POST, now: NOW, expected: [{ id: 'session-cost-usd-per-week.claude-code', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: [] }, { id: 'session-cost-usd-per-week.opencode', period: '2026-W48', value: 3, n: 1, unit: 'usd', missing: [] }, { id: 'session-cost-usd-per-week.agy', period: '2026-W48', value: 3, n: 1, unit: 'usd', missing: ['cost-estimated'] }] },
    { rows: AGY_UNK, now: NOW, expected: [{ id: 'session-cost-usd-per-week.claude-code', period: '2026-W48', value: null, n: 0, unit: 'usd', missing: [] }, { id: 'session-cost-usd-per-week.opencode', period: '2026-W48', value: null, n: 0, unit: 'usd', missing: ['opencode-db'] }, { id: 'session-cost-usd-per-week.agy', period: '2026-W48', value: null, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'] }] },
    { rows: AGY_PART, now: NOW, expected: [{ id: 'session-cost-usd-per-week.claude-code', period: '2026-W48', value: null, n: 0, unit: 'usd', missing: [] }, { id: 'session-cost-usd-per-week.opencode', period: '2026-W48', value: null, n: 0, unit: 'usd', missing: ['opencode-db'] }, { id: 'session-cost-usd-per-week.agy', period: '2026-W48', value: 2.5, n: 2, unit: 'usd', missing: ['cost', 'cost-estimated'] }] }],
};
