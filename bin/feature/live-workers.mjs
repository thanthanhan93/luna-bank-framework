// Server-side reader for Live Workers dashboard data from action ledger. Used by: bin/feature/serve.mjs.
import { readActions } from '../entity/action-ledger.mjs';
import { projectList } from '../entity/project.mjs';
import { items, doneItems } from '../entity/backlog.mjs';
import { cfg } from '../infra/config.mjs';
import { BANK } from '../infra/roots.mjs';
import { readErrorCache } from './audit/collect/orca-dispatch-error.mjs';

/**
 * Read ledger dispatches, paired unit:done timestamps, Orca cached states, and last-sign summaries across all projects.
 *
 * @param {{ bank?: string, win?: string, now?: number }} [opts]
 */
export function readLiveWorkers({ bank = BANK, win = 'today', now = Date.now() } = {}) {
  const projs = projectList(bank);
  const idleMs = cfg('windows.session_idle_ms');
  const errorCache = readErrorCache(bank);
  /** @type {Array<{ t: string, project: string, item: string, key: string, role: string, cli: string, session: string, actor: string, detail: string, via: string, dispatchId: string, doneAt: string | null, orcaState: string, lastSign: string }>} */
  const dispatches = [];

  for (const p of projs) {
    const itemKeyById = new Map();
    if (bank === BANK) {
      for (const x of items(p)) itemKeyById.set(x.id, x.key || x.id);
      for (const d of doneItems(p, Infinity)) itemKeyById.set(d.id, /** @type {{ key?: string }} */ (d).key || d.id);
    }

    const rows = readActions({ project: p, since: '62d', bank, now: new Date(now) });
    /** @type {Map<string, number>} */
    const doneByDispatchId = new Map();
    /** @type {Map<string, string>} */
    const lastSignByItem = new Map();
    /** @type {Map<string, string>} */
    const lastSignByDispatch = new Map();

    for (const r of rows) {
      const ms = Date.parse(r.t);
      const did = typeof r.meta?.dispatch_id === 'string' ? r.meta.dispatch_id : '';
      if (r.action === 'unit:done' && did && Number.isFinite(ms)) {
        const prev = doneByDispatchId.get(did);
        if (prev === undefined || ms < prev) doneByDispatchId.set(did, ms);
      }
      if (r.action !== 'dispatch') {
        const sign = r.detail ? `${r.action}: ${r.detail}` : r.action;
        if (did) lastSignByDispatch.set(did, sign);
        if (r.item) lastSignByItem.set(r.item, sign);
      }
    }

    for (const r of rows) {
      if (r.action !== 'dispatch') continue;
      const startMs = Date.parse(r.t);
      if (!Number.isFinite(startMs)) continue;
      const did = typeof r.meta?.dispatch_id === 'string' ? r.meta.dispatch_id : '';
      const doneMs = did ? doneByDispatchId.get(did) : undefined;
      const finished = doneMs !== undefined && doneMs >= startMs;
      const cli = String(r.meta?.target_cli || r.cli || '?');
      const lastSign = (did && lastSignByDispatch.get(did)) || (r.item && lastSignByItem.get(r.item)) || r.detail || 'dispatch';
      dispatches.push({
        t: r.t,
        project: p,
        item: r.item || '',
        key: (r.item && itemKeyById.get(r.item)) || r.item || '',
        role: r.role || '?',
        cli,
        session: r.session || '',
        actor: r.actor || '',
        detail: r.detail || '',
        via: typeof r.meta?.via === 'string' ? r.meta.via : '',
        dispatchId: did,
        doneAt: finished ? new Date(doneMs).toISOString() : null,
        orcaState: (did && errorCache[did]?.state) || '',
        lastSign,
      });
    }
  }

  return { win, now, idleMs, dispatches };
}
