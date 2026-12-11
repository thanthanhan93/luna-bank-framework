// Count invalidated knowledge notes by day and scope.
import { invalidDate } from '../../../entity/note.mjs';
import { periodKind } from '../../../entity/period.mjs';

export default {
  id: 'knowledge-notes-invalidated-per-week', combine: 'sum', row: 'bank-memory / Knowledge growth',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'notes', current: true,
  /** @param {Record<string, unknown>} _rows @param {{ forever: { 'bank-tree'?: { notes?: { scope: string, fm: Record<string, unknown> }[] } } }} ctx */
  compute: (_rows, { forever }) => {
    const notes = forever['bank-tree']?.notes ?? [];
    const byDayScope = /** @type {Map<string, number>} */ (new Map());
    for (const note of notes) {
      const invalid = invalidDate(note.fm);
      const d = typeof invalid === 'string' ? invalid.slice(0, 10) : '';
      if (periodKind(d) !== 'day') continue;
      const key = `${d}\0${note.scope}`;
      byDayScope.set(key, (byDayScope.get(key) ?? 0) + 1);
    }
    return [...byDayScope].sort((a, b) => a[0].localeCompare(b[0])).map(([key, count]) => {
      const [period, suffix] = key.split('\0');
      return { period, suffix, value: count, n: count };
    });
  },
  cases: [{
    now: Date.parse('2026-11-16T12:00:00Z'),
    rows: {},
    forever: {
      'bank-tree': {
        notes: [
          { scope: 'global', fm: { invalid_at: '2026-11-15' } },
          { scope: 'global', fm: { invalid_at: '2026-11-15' } },
          { scope: 'global', fm: { invalid_at: '2026-11-11' } },
          { scope: 'global', fm: { invalid_at: '2026-01-01' } },
        ],
      },
    },
    expected: [
      { id: 'knowledge-notes-invalidated-per-week.global', period: '2026-01-01', value: 1, n: 1, unit: 'notes', missing: [] },
      { id: 'knowledge-notes-invalidated-per-week.global', period: '2026-11-11', value: 1, n: 1, unit: 'notes', missing: [] },
      { id: 'knowledge-notes-invalidated-per-week.global', period: '2026-11-15', value: 2, n: 2, unit: 'notes', missing: [] },
    ],
  }],
};
