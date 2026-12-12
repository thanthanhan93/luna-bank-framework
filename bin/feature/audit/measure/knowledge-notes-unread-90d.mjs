// Measure knowledge-notes-unread-90d: live notes with no Read in the last 13 ISO weeks; `covers.notes` lists them.
import { invalidDate } from '../../../entity/note.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { DAY_MS } from '../../../infra/config.mjs';
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';

const NOW = Date.parse('2026-11-16T00:00:00Z');
const OVERLAP_POST_REMOVAL = Date.parse('2026-11-23T00:00:00Z');
const OVERLAP_CUTOFF_EDGE = Date.parse('2027-02-15T00:00:00Z');
const CLEARED = Date.parse('2027-02-22T00:00:00Z');
const TREE = {
  'bank-tree': {
    notes: [
      { rel: 'knowledge/alpha/a.md', fm: {} },
      { rel: 'knowledge/alpha/b.md', fm: {} },
      { rel: 'knowledge/alpha/dead.md', fm: { invalid_at: '2026-10-01' } },
    ],
  },
};

/** @param {{ 'bank-use'?: { platform: string, week: string, reads?: string[] }[] }} rows @param {{ now: number, forever?: { 'bank-tree'?: { notes?: { rel: string, fm: Record<string, unknown> }[] } } }} ctx */
export function compute(rows, { now, forever }) {
  const notes = (forever?.['bank-tree']?.notes ?? []).filter(n => !invalidDate(n.fm));
  const bankUse = rows['bank-use'] ?? [];
  const weeks = new Set(Array.from({ length: 13 }, (_, i) => isoWeek(new Date(now - (i + 1) * 7 * DAY_MS))));
  const minWeek = [...weeks].sort()[0];
  const pi = hasPreRemovalPiWeek(minWeek) ? ['pi'] : [];
  return ['claude-code', 'opencode'].map(pf => {
    const mine = bankUse.filter(r => r.platform === pf);
    if (!mine.length) return { suffix: pf, value: null, n: 0, missing: [...pi, 'source'] };
    const oldest = mine.map(r => r.week).sort()[0];
    const missing = [...pi, ...(oldest > minWeek ? ['history-90d'] : [])];
    const read = new Set(mine.filter(r => weeks.has(r.week)).flatMap(r => r.reads ?? []));
    const unread = notes.filter(n => !read.has(n.rel)).map(n => n.rel);
    return { suffix: pf, value: unread.length, n: notes.length, missing, covers: { notes: unread } };
  });
}

export default {
  id: 'knowledge-notes-unread-90d',
  combine: 'recompute',
  row: 'bank-memory / Read use',
  inputs: { kinds: { 'bank-use': ['platform', 'reads'] }, forever: ['bank-tree'] },
  window: 'all',
  unit: 'notes',
  current: true,
  compute,
  cases: [{
    rows: {
      'bank-use': [
        { platform: 'claude-code', session: 's1', week: '2026-W45', reads: ['knowledge/alpha/a.md'] },
        { platform: 'claude-code', session: 's2', week: '2026-W34', reads: [] },
        { platform: 'opencode', session: 'o1', week: '2026-W45', reads: [] },
      ],
    },
    now: NOW,
    forever: TREE,
    expected: [
      { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 1, n: 2, unit: 'notes', missing: ['pi'], covers: { notes: ['knowledge/alpha/b.md'] } },
      { id: 'knowledge-notes-unread-90d.opencode', period: 'all', value: 2, n: 2, unit: 'notes', missing: ['pi', 'history-90d'], covers: { notes: ['knowledge/alpha/a.md', 'knowledge/alpha/b.md'] } },
    ],
  }, {
    rows: { 'bank-use': [{ platform: 'claude-code', session: 's1', week: '2026-W47', reads: ['knowledge/alpha/a.md'] }] },
    now: OVERLAP_POST_REMOVAL,
    forever: TREE,
    expected: [
      { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 1, n: 2, unit: 'notes', missing: ['pi', 'history-90d'], covers: { notes: ['knowledge/alpha/b.md'] } },
      { id: 'knowledge-notes-unread-90d.opencode', period: 'all', value: null, n: 0, unit: 'notes', missing: ['pi', 'source'] },
    ],
  }, {
    rows: {
      'bank-use': [
        { platform: 'claude-code', session: 's1', week: '2026-W47', reads: [] },
        { platform: 'claude-code', session: 's2', week: '2027-W06', reads: ['knowledge/alpha/a.md'] },
      ],
    },
    now: OVERLAP_CUTOFF_EDGE,
    forever: TREE,
    expected: [
      { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 1, n: 2, unit: 'notes', missing: ['pi'], covers: { notes: ['knowledge/alpha/b.md'] } },
      { id: 'knowledge-notes-unread-90d.opencode', period: 'all', value: null, n: 0, unit: 'notes', missing: ['pi', 'source'] },
    ],
  }, {
    rows: {
      'bank-use': [
        { platform: 'claude-code', session: 's1', week: '2026-W48', reads: [] },
        { platform: 'claude-code', session: 's2', week: '2027-W07', reads: ['knowledge/alpha/a.md'] },
      ],
    },
    now: CLEARED,
    forever: TREE,
    expected: [
      { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 1, n: 2, unit: 'notes', missing: [], covers: { notes: ['knowledge/alpha/b.md'] } },
      { id: 'knowledge-notes-unread-90d.opencode', period: 'all', value: null, n: 0, unit: 'notes', missing: ['source'] },
    ],
  }],
};
