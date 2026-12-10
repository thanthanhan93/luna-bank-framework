// Measure backlog-throughput-and-merge-time: weekly ledger flow and merge hours.
import { isPrMerge, parsePrMerge } from '../../../entity/action-ledger.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';
import { median } from '../measure-kit.mjs';

/** @param {{ project?: string, detail?: string }} e */
const prKey = e => `${e.project ?? ''}\0${parsePrMerge(e.detail)}`;

/** @param {Map<string, number>} firstMerge @param {{ project?: string, detail?: string }} e @param {number} ms */
const isFirstMerge = (firstMerge, e, ms) => firstMerge.get(prKey(e)) === ms && firstMerge.delete(prKey(e));

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const events = forever?.['action-ledger'] ?? [];
  if (!events.length) return [];
  const byWeek = /** @type {Map<string, { done: number, dispatch: number, merge: number, hours: number[] }>} */ (new Map());
  const ensure = (/** @type {string} */ w) => {
    let g = byWeek.get(w);
    if (!g) byWeek.set(w, g = { done: 0, dispatch: 0, merge: 0, hours: [] });
    return g;
  };
  const firstMerge = /** @type {Map<string, number>} */ (new Map());
  for (const e of events) {
    const ms = Date.parse(e?.t);
    if (!Number.isFinite(ms) || !isPrMerge(e)) continue;
    const prev = firstMerge.get(prKey(e));
    if (prev === undefined || ms < prev) firstMerge.set(prKey(e), ms);
  }
  const byItem = /** @type {Map<string, { action: string, ms: number, w: string }[]>} */ (new Map());
  for (const e of events) {
    const ms = Date.parse(e?.t);
    if (!Number.isFinite(ms)) continue;
    const w = isoWeek(new Date(ms));
    const isItemDispatch = e.action === 'dispatch' && e.meta?.via !== 'subagent';
    const isMerge = isPrMerge(e);
    if (e.action === 'backlog:done') ensure(w).done++;
    else if (isItemDispatch) ensure(w).dispatch++;
    else if (isMerge && isFirstMerge(firstMerge, e, ms)) ensure(w).merge++;
    if (e.item && e.item !== '?' && (isItemDispatch || isMerge)) {
      const key = `${e.project ?? ''}\0${e.item}`;
      const list = byItem.get(key);
      if (list) list.push({ action: e.action, ms, w });
      else byItem.set(key, [{ action: e.action, ms, w }]);
    }
  }
  for (const list of byItem.values()) {
    list.sort((a, b) => a.ms - b.ms);
    const d = list.find(x => x.action === 'dispatch');
    const m = d && list.find(x => x.action === 'merge' && x.ms >= d.ms);
    if (d && m) ensure(m.w).hours.push((m.ms - d.ms) / 36e5);
  }
  const out = [];
  for (const [week, g] of [...byWeek].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    out.push(
      { period: week, suffix: 'backlog-done', value: g.done, n: g.done, unit: 'items' },
      { period: week, suffix: 'dispatch', value: g.dispatch, n: g.dispatch, unit: 'items' },
      { period: week, suffix: 'merge', value: g.merge, n: g.merge, unit: 'items' },
      { period: week, suffix: 'dispatch-to-merge-hours-median', value: median(g.hours), n: g.hours.length, unit: 'hours' },
    );
  }
  return out;
}

export default {
  id: 'backlog-throughput-and-merge-time',
  row: 'orchestrate / Time',
  inputs: { kinds: {}, forever: ['action-ledger'] },
  window: 'week',
  unit: 'items',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', t: '2026-11-25T10:00:00.000Z', action: 'dispatch', item: 'item-1', meta: { via: 'orca' } },
        { project: 'p', t: '2026-11-25T10:30:00.000Z', action: 'dispatch', item: 'item-1', meta: { via: 'subagent' } },
        { project: 'p', t: '2026-11-25T11:00:00.000Z', action: 'merge', item: 'item-1', detail: '5ab1c6b0 merge origin/main' },
        { project: 'p', t: '2026-11-25T11:30:00.000Z', action: 'merge', item: '', detail: 'bcda1d53 Merge pull request #42 from user/branch' },
        { project: 'p', t: '2026-11-25T12:00:00.000Z', action: 'merge', item: 'item-1', detail: 'PR 42 merged 2026-11-25' },
        { project: 'p', t: '2026-11-25T12:05:00.000Z', action: 'backlog:done', item: 'item-1' },
      ],
    },
    expected: [
      { id: 'backlog-throughput-and-merge-time.backlog-done', period: '2026-W48', value: 1, n: 1, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-W48', value: 1, n: 1, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 1, n: 1, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.dispatch-to-merge-hours-median', period: '2026-W48', value: 2, n: 1, unit: 'hours', missing: [] },
    ],
  }, {
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', t: '2026-11-28T08:41:26.242Z', action: 'merge', item: 'item-2', detail: 'PR 694 merged 2026-11-28' },
        { project: 'p', t: '2026-11-28T08:41:27.124Z', action: 'merge', item: 'item-2', detail: 'PR 694 merged 2026-11-28' },
        { project: 'q', t: '2026-11-28T09:00:00.000Z', action: 'merge', item: 'item-3', detail: 'PR 694 merged 2026-11-28' },
      ],
    },
    expected: [
      { id: 'backlog-throughput-and-merge-time.backlog-done', period: '2026-W48', value: 0, n: 0, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-W48', value: 0, n: 0, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 2, n: 2, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.dispatch-to-merge-hours-median', period: '2026-W48', value: null, n: 0, unit: 'hours', missing: [] },
    ],
  }],
};
