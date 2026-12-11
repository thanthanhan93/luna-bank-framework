// Measure invalidated curate-written paths per write day.
import { isInvalid } from '../../../entity/note.mjs';
import { perDay, share } from '../measure-kit.mjs';

export default {
  id: 'curate-written-invalidated-share', combine: 'mean', row: 'curate / Survives',
  inputs: { kinds: {}, forever: ['bank-tree'] }, window: { days: [0, 0] }, unit: 'share', current: true,
  /** @param {Record<string, unknown>} _rows @param {{ forever: Record<string, any> }} ctx */
  compute: (_rows, { forever }) => {
    const tree = forever['bank-tree'];
    if (!tree) return [];
    if (!tree.curateHistory) throw new Error('no curate commits');
    const corrected = new Set(tree.logs.flatMap((/** @type {{ text: string }} */ x) => x.text.split('\n').map(l => /^- CORRECTS (\S+?):/.exec(l)?.[1]).filter(Boolean)));
    return perDay(tree.items.map((/** @type {{ date: string, exists: boolean, path: string, fm: Record<string, unknown> }} */ item) => ({ date: item.date, k: !item.exists || corrected.has(item.path) || isInvalid(item.fm) ? 1 : 0 })), 'share').map(r => ({ ...r, value: share(r.value, r.n) }));
  },
  cases: [{ now: 0, rows: {}, forever: { 'bank-tree': { curateHistory: 'commit', logs: [{ text: '- CORRECTS rules/global/b.md: wrong' }], items: [{ path: 'knowledge/global/a.md', date: '2026-01-01', exists: true, fm: {} },
      { path: 'rules/global/b.md', date: '2026-01-01', exists: true, fm: {} },
      { path: 'skills/global/c.md', date: '2026-02-01', exists: false, fm: {} }, { path: 'knowledge/global/d.md', date: '2026-02-01', exists: true, fm: { invalid_at: '2026-02-03' } }] } }, expected: [{ id: 'curate-written-invalidated-share.2026-01-01', period: 'days-0-0', value: 0.5, n: 2, unit: 'share', missing: [] }, { id: 'curate-written-invalidated-share.2026-02-01', period: 'days-0-0', value: 1, n: 2, unit: 'share', missing: [] }] }],
};
