// Measure sessions-per-week.
import { perPlatformSessions } from '../measure-kit.mjs';

const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
const row = (platform, session, cost, extra = {}) => ({ v: 1, kind: 'session-cost', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', platform, session, agent: 'main', cost, tokens: tok, ...extra });
const ROWS = { 'session-cost': [row('claude-code', 's1', 1), row('claude-code', 's1', 2), row('claude-code', 's2', 3), row('opencode', 'ses_p', 4, { parent: null }), row('opencode', 'ses_c', 5, { parent: 'ses_p' }), row('agy', 'agy_p', null, { parent: null }), row('agy', 'agy_c', null, { parent: 'agy_p' })] };
const POST = { 'session-cost': [row('claude-code', 's3', 1, { week: '2026-W48' }), row('opencode', 'ses_post', 2, { week: '2026-W48', parent: null }), row('agy', 'agy_post', null, { week: '2026-W48', parent: null })] };
const NOW = Date.parse('2026-11-16T00:00:00Z');

const GAPS = { 'session-cost': [row('claude-code', 's1', null), row('claude-code', 's2', 3)] };

export default {
  id: 'sessions-per-week',
  row: 'bank-memory / Every platform',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'cost'] } },
  window: 'week',
  unit: 'sessions',
  compute: (rows, { period }) => perPlatformSessions(rows['session-cost'], (_rows, sessions) => sessions.size, 'sessions', period),
  cases: [{ rows: ROWS, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W45', value: 2, n: 2, unit: 'sessions', missing: ['pi'] }, { id: 'sessions-per-week.opencode', period: '2026-W45', value: 1, n: 1, unit: 'sessions', missing: ['pi'] }, { id: 'sessions-per-week.agy', period: '2026-W45', value: 1, n: 1, unit: 'sessions', missing: ['pi', 'cost'] }] },
    { rows: GAPS, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W45', value: 2, n: 2, unit: 'sessions', missing: ['pi', 'router-db'] }, { id: 'sessions-per-week.opencode', period: '2026-W45', value: null, n: 0, unit: 'sessions', missing: ['pi', 'opencode-db'] }, { id: 'sessions-per-week.agy', period: '2026-W45', value: null, n: 0, unit: 'sessions', missing: ['pi', 'agy-data'] }] },
    { rows: POST, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] }, { id: 'sessions-per-week.opencode', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] }, { id: 'sessions-per-week.agy', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: ['cost'] }] }],
};
