// Measure knowledge notes with missing or overlong summaries.
import { isInvalid, SUMMARY_MAX } from '../../../entity/note.mjs';

export default {
  id: 'knowledge-summary-defects-share', combine: 'recompute', row: 'bank-memory / Knowledge quality',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'share', current: true,
  /** @param {Record<string, unknown>} _rows @param {{ forever: { 'bank-tree'?: { notes?: { scope: string, fm: Record<string, unknown> }[] } } }} ctx */
  compute: (_rows, { forever }) => {
    const scopes = /** @type {Map<string, { defects: number, n: number }>} */ (new Map());
    for (const note of (forever['bank-tree']?.notes ?? [])) {
      if (isInvalid(note.fm)) continue;
      const counts = scopes.get(note.scope) ?? { defects: 0, n: 0 };
      const summary = note.fm.summary;
      counts.n++;
      if (typeof summary !== 'string' || !summary.trim() || summary.length > SUMMARY_MAX) counts.defects++;
      scopes.set(note.scope, counts);
    }
    return [...scopes].sort().map(([suffix, { defects, n }]) => ({ suffix, value: defects / n, n }));
  },
  cases: [{ now: Date.parse('2026-11-16T00:00:00Z'), rows: {}, forever: { 'bank-tree': { notes: [{ scope: 'alpha', fm: { summary: 'good' } }, { scope: 'alpha', fm: {} }, { scope: 'alpha', fm: { summary: 'x'.repeat(81) } }, { scope: 'alpha', fm: { invalid_at: '2026-11-15' } }, { scope: 'beta', fm: { summary: 'good' } }] } }, expected: [{ id: 'knowledge-summary-defects-share.alpha', period: 'days-0-0', value: 2 / 3, n: 3, unit: 'share', missing: [] }, { id: 'knowledge-summary-defects-share.beta', period: 'days-0-0', value: 0, n: 1, unit: 'share', missing: [] }] }],
};
