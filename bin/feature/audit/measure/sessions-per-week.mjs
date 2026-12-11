// Measure sessions-per-week.
import { perPlatformSessions } from '../measure-kit.mjs';

const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
/**
 * @param {string} platform
 * @param {string} session
 * @param {number | null} cost
 * @param {Record<string, unknown>} [extra]
 */
const row = (platform, session, cost, extra = {}) => ({ v: 1, kind: 'session-cost', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', platform, session, agent: 'main', cost, tokens: tok, ...extra });
const ROWS = { 'session-cost': [row('claude-code', 's1', 1), row('claude-code', 's1', 2), row('claude-code', 's2', 3), row('opencode', 'ses_p', 4, { parent: null }), row('opencode', 'ses_c', 5, { parent: 'ses_p' }), row('agy', 'agy_p', 1.5, { parent: null, costEstimated: true }), row('agy', 'agy_c', 2.5, { parent: 'agy_p', costEstimated: true })] };
const POST = { 'session-cost': [row('claude-code', 's3', 1, { week: '2026-W48' }), row('opencode', 'ses_post', 2, { week: '2026-W48', parent: null }), row('agy', 'agy_post', 3, { week: '2026-W48', parent: null, costEstimated: true })] };
const NOW = Date.parse('2026-11-16T00:00:00Z');

const GAPS = { 'session-cost': [row('claude-code', 's1', null), row('claude-code', 's2', 3)] };

/** Day rows of one week: a session's rows share one day, so per-day distinct sessions add up to the week's. */
const ROLLUP = { now: NOW, rows: { 'session-cost': [
  row('claude-code', 's1', 1, { week: '2026-W48', day: '2026-11-25' }), row('claude-code', 's1', 2, { week: '2026-W48', day: '2026-11-25' }), row('claude-code', 's2', 3, { week: '2026-W48', day: '2026-11-26' }),
  row('opencode', 'ses_p', 4, { week: '2026-W48', day: '2026-11-25', parent: null }), row('opencode', 'ses_c', 5, { week: '2026-W48', day: '2026-11-25', parent: 'ses_p' }), row('opencode', 'ses_q', 1, { week: '2026-W48', day: '2026-11-26', parent: null }),
] } };

export default {
  id: 'sessions-per-week',
  rollupCase: ROLLUP,
  combine: 'sum',
  row: 'bank-memory / Every platform',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'cost', 'costEstimated'] } },
  window: 'day-or-week',
  unit: 'sessions',
  /**
   * @param {{ 'session-cost': Array<Record<string, unknown>> }} rows
   * @param {{ period: string }} ctx
   */
  compute: (rows, { period }) => perPlatformSessions(rows['session-cost'], (/** @type {unknown} */ _rows, /** @type {Set<string>} */ sessions) => sessions.size, 'sessions', period),
  cases: [{ rows: ROWS, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W45', value: 2, n: 2, unit: 'sessions', missing: ['pi'] }, { id: 'sessions-per-week.opencode', period: '2026-W45', value: 1, n: 1, unit: 'sessions', missing: ['pi'] }, { id: 'sessions-per-week.agy', period: '2026-W45', value: 1, n: 1, unit: 'sessions', missing: ['pi', 'cost-estimated'] }] },
    { rows: GAPS, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W45', value: 2, n: 2, unit: 'sessions', missing: ['pi', 'router-db'] }, { id: 'sessions-per-week.opencode', period: '2026-W45', value: null, n: 0, unit: 'sessions', missing: ['pi', 'opencode-db'] }, { id: 'sessions-per-week.agy', period: '2026-W45', value: null, n: 0, unit: 'sessions', missing: ['pi', 'agy-data'] }] },
    { rows: POST, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] }, { id: 'sessions-per-week.opencode', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] }, { id: 'sessions-per-week.agy', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: ['cost-estimated'] }] }],
};
