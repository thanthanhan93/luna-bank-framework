// Measure knowledge-read-count.
import { perPlatform } from '../measure-kit.mjs';

const row = (platform, session, reads, week = '2026-W45') => ({ v: 1, kind: 'bank-use', week, at: '2026-11-10T00:00:00.000Z', platform, session, project: 'p', searches: { calls: 0, known: 0, zero: 0 }, reads });
const NOW = Date.parse('2026-11-16T00:00:00Z');

export default {
  id: 'knowledge-read-count',
  row: 'bank-memory / Read use',
  inputs: { kinds: { 'bank-use': ['platform', 'reads'] } },
  window: 'week',
  unit: 'reads',
  compute: (rows, { period }) => perPlatform(rows['bank-use'], rs => rs.reduce((a, r) => a + r.reads.length, 0), 'reads', { period }),
  cases: [{
    rows: { 'bank-use': [row('claude-code', 's1', ['knowledge/a/x.md', 'knowledge/a/x.md']), row('claude-code', 's2', []), row('opencode', 'o1', ['knowledge/b/y.md'])] }, now: NOW,
    expected: [{ id: 'knowledge-read-count.claude-code', period: '2026-W45', value: 2, n: 2, unit: 'reads', missing: ['pi'] }, { id: 'knowledge-read-count.opencode', period: '2026-W45', value: 1, n: 1, unit: 'reads', missing: ['pi'] }],
  }, {
    rows: { 'bank-use': [row('opencode', 'o1', [])] }, now: NOW,
    expected: [{ id: 'knowledge-read-count.claude-code', period: '2026-W45', value: null, n: 0, unit: 'reads', missing: ['pi', 'source'] }, { id: 'knowledge-read-count.opencode', period: '2026-W45', value: 0, n: 1, unit: 'reads', missing: ['pi'] }],
  }, {
    rows: { 'bank-use': [row('opencode', 'o1', ['knowledge/b/y.md'], '2026-W48')] }, now: NOW,
    expected: [{ id: 'knowledge-read-count.claude-code', period: '2026-W48', value: null, n: 0, unit: 'reads', missing: ['source'] }, { id: 'knowledge-read-count.opencode', period: '2026-W48', value: 1, n: 1, unit: 'reads', missing: [] }],
  }],
};
