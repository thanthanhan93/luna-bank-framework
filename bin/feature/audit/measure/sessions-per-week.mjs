// Measure `sessions-per-week` (docs/spec/audit/instruments.md): distinct sessions of the `session-cost` rows of an ISO week, per platform; an opencode child session counts as its parent.
import { perPlatformSessions } from '../measure-kit.mjs';

const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
const row = (platform, session, cost, extra = {}) => ({ v: 1, kind: 'session-cost', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', platform, session, agent: 'main', cost, tokens: tok, ...extra });
const ROWS = { 'session-cost': [row('claude-code', 's1', 1), row('claude-code', 's1', 2), row('claude-code', 's2', 3), row('opencode', 'ses_p', 4, { parent: null }), row('opencode', 'ses_c', 5, { parent: 'ses_p' })] };
const NOW = Date.parse('2026-11-16T00:00:00Z');

export default {
  id: 'sessions-per-week',
  row: 'bank-memory / Every platform',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'cost'] } },
  window: 'week',
  unit: 'sessions',
  compute: rows => perPlatformSessions(rows['session-cost'], (_rows, sessions) => sessions.size, 'sessions'),
  cases: [{ rows: ROWS, now: NOW, expected: [{ id: 'sessions-per-week.claude-code', period: '2026-W45', value: 2, n: 2, unit: 'sessions', missing: ['pi'] }, { id: 'sessions-per-week.opencode', period: '2026-W45', value: 1, n: 1, unit: 'sessions', missing: ['pi'] }] }],
};
