// Measure bank-search-calls-per-session.
import { share, perPlatform } from '../measure-kit.mjs';

/** @param {string} platform @param {string} session @param {number} calls @param {string} [week] */
const row = (platform, session, calls, week = '2026-W45') => ({ v: 1, kind: 'bank-use', week, at: '2026-11-10T00:00:00.000Z', platform, session, project: 'p', searches: { calls, known: calls, zero: 0 }, reads: [] });
const NOW = Date.parse('2026-11-16T00:00:00Z');

export default {
  id: 'bank-search-calls-per-session',
  combine: 'mean',
  row: 'bank-memory / Read use',
  inputs: { kinds: { 'bank-use': ['platform', 'searches.calls'] } },
  window: 'day-or-week',
  unit: 'calls/session',
  /** @param {{ 'bank-use': { platform: string, searches: { calls: number } }[] }} rows @param {{ period: string }} ctx */
  compute: (rows, { period }) => perPlatform(
    rows['bank-use'],
    (/** @type {{ searches: { calls: number } }[]} */ rs) => share(rs.reduce((/** @type {number} */ a, /** @type {{ searches: { calls: number } }} */ r) => a + r.searches.calls, 0), rs.length),
    'calls/session',
    { period },
  ),
  cases: [{
    rows: { 'bank-use': [row('claude-code', 's1', 3), row('claude-code', 's2', 0), row('opencode', 'o1', 1)] }, now: NOW,
    expected: [{ id: 'bank-search-calls-per-session.claude-code', period: '2026-W45', value: 1.5, n: 2, unit: 'calls/session', missing: ['pi'] }, { id: 'bank-search-calls-per-session.opencode', period: '2026-W45', value: 1, n: 1, unit: 'calls/session', missing: ['pi'] }],
  }, {
    rows: { 'bank-use': [row('claude-code', 's1', 2)] }, now: NOW,
    expected: [{ id: 'bank-search-calls-per-session.claude-code', period: '2026-W45', value: 2, n: 1, unit: 'calls/session', missing: ['pi'] }, { id: 'bank-search-calls-per-session.opencode', period: '2026-W45', value: null, n: 0, unit: 'calls/session', missing: ['pi', 'source'] }],
  }, {
    rows: { 'bank-use': [row('claude-code', 's1', 2, '2026-W48')] }, now: NOW,
    expected: [{ id: 'bank-search-calls-per-session.claude-code', period: '2026-W48', value: 2, n: 1, unit: 'calls/session', missing: [] }, { id: 'bank-search-calls-per-session.opencode', period: '2026-W48', value: null, n: 0, unit: 'calls/session', missing: ['source'] }],
  }],
};
