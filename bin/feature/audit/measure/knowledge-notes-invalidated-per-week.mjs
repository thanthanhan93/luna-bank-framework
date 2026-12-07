// Count recently invalidated knowledge notes by scope.
import { invalidDate } from '../../../entity/note.mjs';
import { DAY_MS } from '../../../infra/config.mjs';
import { today } from '../../../infra/time.mjs';

export default {
  id: 'knowledge-notes-invalidated-per-week', row: 'bank-memory / Knowledge growth',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'notes', current: true,
  /** @param {Record<string, unknown>} _rows @param {{ now: number, forever: { 'bank-tree'?: { notes?: { scope: string, fm: Record<string, unknown> }[] } } }} ctx */
  compute: (_rows, { now, forever }) => {
    const notes = forever['bank-tree']?.notes ?? [], from = today(new Date(now - 7 * DAY_MS));
    const scopes = /** @type {Map<string, { value: number, n: number }>} */ (new Map());
    for (const note of notes) {
      const item = scopes.get(note.scope) ?? { value: 0, n: 0 };
      item.n++;
      const invalid = invalidDate(note.fm);
      const date = typeof invalid === 'string' ? invalid.slice(0, 10) : '';
      if (date && date >= from) item.value++;
      scopes.set(note.scope, item);
    }
    return [...scopes].sort().map(([suffix, counts]) => ({ suffix, ...counts }));
  },
  cases: [{ now: Date.parse('2026-11-16T12:00:00Z'), rows: {}, forever: { 'bank-tree': { notes: [{ scope: 'global', fm: { invalid_at: '2026-11-15' } }, { scope: 'global', fm: { invalid_at: '2026-11-11' } }, { scope: 'global', fm: { invalid_at: '2026-11-07' } }, { scope: 'global', fm: { invalid_at: '2026-01-01' } }] } }, expected: [{ id: 'knowledge-notes-invalidated-per-week.global', period: 'days-0-0', value: 2, n: 4, unit: 'notes', missing: [] }] }],
};
