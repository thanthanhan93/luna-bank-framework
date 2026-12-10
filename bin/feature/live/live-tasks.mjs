// Server-side reader for Live Tasks dashboard data from action ledger and backlog. Used by: bin/feature/live/serve.mjs.
import { readActions, isPrMerge, parsePrMerge } from '../../entity/action-ledger.mjs';
import { projectList } from '../../entity/project.mjs';
import { items, doneItems } from '../../entity/backlog.mjs';
import { BANK } from '../../infra/roots.mjs';

/** @typedef {{ readActions: typeof readActions, items: typeof items, doneItems: typeof doneItems }} LiveReads */

const RELEVANT_ACTIONS = new Set([
  'dispatch',
  'commit',
  'review',
  'pr:open',
  'unit:done',
  'merge',
  'backlog:claim',
  'backlog:status',
]);

/**
 * Read live-task ledger events and recent PR merges across all projects.
 *
 * @param {{ bank?: string, win?: 'today' | '7d', now?: number, reads?: LiveReads }} [opts]
 */
export function readLiveTasks({ bank = BANK, win = 'today', now = Date.now(), reads = { readActions, items, doneItems } } = {}) {
  const projs = projectList(bank);
  /** @type {Record<string, Array<{ t: string, action: string, role: string, cli: string, detail: string, meta?: Record<string, unknown> }>>} */
  const byItem = {};
  /** @type {Array<{ project: string, item: string, key: string, title: string, pr: number, t: string, detail: string, cli: string, ownerApproved?: boolean }>} */
  const merges = [];

  for (const p of projs) {
    const liveIds = bank === BANK
      ? new Set(
        reads.items(p)
          .filter((x) => x.status === 'running' || x.status === 'review')
          .map((x) => x.id),
      )
      : null;
    const doneById = bank === BANK
      ? new Map(reads.doneItems(p, Infinity).map((d) => [d.id, d]))
      : new Map();
    const rows = reads.readActions({ project: p, since: '30d', bank, now: new Date(now) });

    for (const r of rows) {
      if (isPrMerge(r)) {
        const pr = parsePrMerge(r.detail);
        if (pr != null) {
          const done = r.item ? doneById.get(r.item) : undefined;
          const ownerApproved = typeof r.meta?.owner_approved === 'boolean' ? r.meta.owner_approved : undefined;
          merges.push({
            project: p,
            item: r.item || '',
            key: done?.key || r.item || `PR #${pr}`,
            title: done?.title || r.detail || `PR #${pr}`,
            pr,
            t: r.t,
            detail: r.detail || '',
            cli: r.cli || '?',
            ...(ownerApproved !== undefined ? { ownerApproved } : {}),
          });
        }
      }
      if (!r.item || !RELEVANT_ACTIONS.has(r.action)) continue;
      if (liveIds && !liveIds.has(r.item) && r.action !== 'merge') continue;
      if (!byItem[r.item]) byItem[r.item] = [];
      byItem[r.item].push({
        t: r.t,
        action: r.action,
        role: r.role || '?',
        cli: r.cli || '?',
        detail: r.detail || '',
        ...(r.meta && typeof r.meta === 'object' ? { meta: r.meta } : {}),
      });
    }
  }

  return { win, now, byItem, merges };
}
