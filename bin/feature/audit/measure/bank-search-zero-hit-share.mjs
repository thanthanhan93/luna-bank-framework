// Measure bank-search-zero-hit-share.
import { share, perPlatform } from '../measure-kit.mjs';

/** @param {string} platform @param {string} session @param {number} known @param {number} zero @param {string} [week] */
const row = (platform, session, known, zero, week = '2026-W45') => ({ v: 1, kind: 'bank-use', week, at: '2026-11-10T00:00:00.000Z', platform, session, project: 'p', searches: { calls: known + 1, known, zero }, reads: [] });
const NOW = Date.parse('2026-11-16T00:00:00Z');

export default {
  id: 'bank-search-zero-hit-share',
  combine: 'mean',
  row: 'bank-memory / Read use',
  inputs: { kinds: { 'bank-use': ['platform', 'searches.known', 'searches.zero'] } },
  window: 'day-or-week',
  unit: 'share',
  /** @param {{ 'bank-use': { platform: string, searches: { known: number, zero: number } }[] }} rows @param {{ period: string }} ctx */
  compute: (rows, { period }) => perPlatform(
    rows['bank-use'],
    (/** @type {{ searches: { known: number, zero: number } }[]} */ rs) => share(
      rs.reduce((/** @type {number} */ a, /** @type {{ searches: { known: number, zero: number } }} */ r) => a + r.searches.zero, 0),
      rs.reduce((/** @type {number} */ a, /** @type {{ searches: { known: number, zero: number } }} */ r) => a + r.searches.known, 0),
    ),
    'share',
    { n: (/** @type {{ searches: { known: number, zero: number } }[]} */ rs) => rs.reduce((/** @type {number} */ a, /** @type {{ searches: { known: number, zero: number } }} */ r) => a + r.searches.known, 0), period },
  ),
  cases: [{
    rows: { 'bank-use': [row('claude-code', 's1', 3, 1), row('claude-code', 's2', 1, 1), row('opencode', 'o1', 2, 0)] }, now: NOW,
    expected: [{ id: 'bank-search-zero-hit-share.claude-code', period: '2026-W45', value: 0.5, n: 4, unit: 'share', missing: ['pi'] }, { id: 'bank-search-zero-hit-share.opencode', period: '2026-W45', value: 0, n: 2, unit: 'share', missing: ['pi'] }],
  }, {
    rows: { 'bank-use': [row('claude-code', 's1', 0, 0)] }, now: NOW,
    expected: [{ id: 'bank-search-zero-hit-share.claude-code', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['pi'] }, { id: 'bank-search-zero-hit-share.opencode', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['pi', 'source'] }],
  }, {
    rows: { 'bank-use': [row('claude-code', 's1', 2, 1, '2026-W48')] }, now: NOW,
    expected: [{ id: 'bank-search-zero-hit-share.claude-code', period: '2026-W48', value: 0.5, n: 2, unit: 'share', missing: [] }, { id: 'bank-search-zero-hit-share.opencode', period: '2026-W48', value: null, n: 0, unit: 'share', missing: ['source'] }],
  }],
};
