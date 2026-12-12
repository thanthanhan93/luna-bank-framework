// Measure backlog-throughput-and-merge-time: daily ledger counts of backlog done, dispatches and first merges per PR.
import { isPrMerge, parsePrMerge } from '../../../entity/action-ledger.mjs';

/** @param {{ project?: string, detail?: string }} e */
const prKey = e => `${e.project ?? ''}\0${parsePrMerge(e.detail)}`;

/** @param {Map<string, number>} firstMerge @param {{ project?: string, detail?: string }} e @param {number} ms */
const isFirstMerge = (firstMerge, e, ms) => firstMerge.get(prKey(e)) === ms && firstMerge.delete(prKey(e));

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const events = forever?.['action-ledger'] ?? [];
  if (!events.length) return [];
  const byDay = /** @type {Map<string, { done: number, dispatch: number, merge: number }>} */ (new Map());
  const ensure = (/** @type {string} */ d) => {
    let g = byDay.get(d);
    if (!g) byDay.set(d, g = { done: 0, dispatch: 0, merge: 0 });
    return g;
  };
  const firstMerge = /** @type {Map<string, number>} */ (new Map());
  for (const e of events) {
    const ms = Date.parse(e?.t);
    if (!Number.isFinite(ms) || !isPrMerge(e)) continue;
    const prev = firstMerge.get(prKey(e));
    if (prev === undefined || ms < prev) firstMerge.set(prKey(e), ms);
  }
  for (const e of events) {
    const ms = Date.parse(e?.t);
    if (!Number.isFinite(ms)) continue;
    const d = new Date(ms).toISOString().slice(0, 10);
    if (e.action === 'backlog:done') ensure(d).done++;
    else if (e.action === 'dispatch' && e.meta?.via !== 'subagent') ensure(d).dispatch++;
    else if (isPrMerge(e) && isFirstMerge(firstMerge, e, ms)) ensure(d).merge++;
  }
  const out = [];
  for (const [day, g] of [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    out.push(
      { period: day, suffix: 'backlog-done', value: g.done, n: g.done, unit: 'items' },
      { period: day, suffix: 'dispatch', value: g.dispatch, n: g.dispatch, unit: 'items' },
      { period: day, suffix: 'merge', value: g.merge, n: g.merge, unit: 'items' },
    );
  }
  return out;
}

export default {
  id: 'backlog-throughput-and-merge-time',
  combine: 'sum',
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
      { id: 'backlog-throughput-and-merge-time.backlog-done', period: '2026-11-25', value: 1, n: 1, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-11-25', value: 1, n: 1, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.merge', period: '2026-11-25', value: 1, n: 1, unit: 'items', missing: [] },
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
      { id: 'backlog-throughput-and-merge-time.backlog-done', period: '2026-11-28', value: 0, n: 0, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-11-28', value: 0, n: 0, unit: 'items', missing: [] },
      { id: 'backlog-throughput-and-merge-time.merge', period: '2026-11-28', value: 2, n: 2, unit: 'items', missing: [] },
    ],
  }],
};
