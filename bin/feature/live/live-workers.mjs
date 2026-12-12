// Server-side reader for Live Workers dashboard data from action ledger. Used by: bin/feature/live/serve.mjs.
import { readActions } from '../../entity/action-ledger.mjs';
import { projectList } from '../../entity/project.mjs';
import { items, doneItems } from '../../entity/backlog.mjs';
import { cfg } from '../../infra/config.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readErrorCache } from '../audit/collect/orca-dispatch-error.mjs';
import { readLiveContextFill } from './live-context-fill.mjs';

/**
 * Read ledger dispatches, paired unit:done timestamps, Orca cached states, last-sign summaries, and child-session context fill across all projects.
 *
 * @param {{ bank?: string, win?: string, now?: number, contextFill?: boolean, reads?: import('./live-tasks.mjs').LiveReads, claudeRoot?: string, opencodeDb?: string, agyDir?: string }} [opts]
 */
export function readLiveWorkers({ bank = BANK, win = 'today', now = Date.now(), contextFill = true, reads = { readActions, items, doneItems }, claudeRoot, opencodeDb, agyDir } = {}) {
  const projs = projectList(bank);
  const idleMs = cfg('windows.session_idle_ms');
  const errorCache = readErrorCache(bank);
  /** @type {Array<{ t: string, project: string, item: string, key: string, role: string, cli: string, session: string, childSession: string, actor: string, detail: string, via: string, dispatchId: string, doneAt: string | null, orcaState: string, lastSign: string }>} */
  const dispatches = [];

  for (const p of projs) {
    const itemKeyById = new Map();
    if (bank === BANK) {
      for (const x of reads.items(p, { states: false })) itemKeyById.set(x.id, x.key || x.id);
      for (const d of reads.doneItems(p, Infinity)) itemKeyById.set(d.id, /** @type {{ key?: string }} */ (d).key || d.id);
    }

    const rows = reads.readActions({ project: p, since: '62d', bank, now: new Date(now) });
    /** @type {Map<string, { ms: number, childSession: string }>} */
    const doneByDispatchId = new Map();
    /** @type {Map<string, Array<{ ms: number, childSession: string }>>} */
    const doneBySubagent = new Map();
    /** @type {Map<string, string>} */
    const lastSignByItem = new Map();
    /** @type {Map<string, string>} */
    const lastSignByDispatch = new Map();

    for (const r of rows) {
      const ms = Date.parse(r.t);
      const did = typeof r.meta?.dispatch_id === 'string' ? r.meta.dispatch_id : '';
      if (r.action === 'unit:done' && Number.isFinite(ms)) {
        const childSession = typeof r.meta?.child_session === 'string' ? r.meta.child_session : '';
        if (did) {
          const prev = doneByDispatchId.get(did);
          if (!prev || ms < prev.ms) doneByDispatchId.set(did, { ms, childSession });
        } else if (r.meta?.via === 'subagent' && childSession) {
          const dones = doneBySubagent.get(childSession) ?? [];
          dones.push({ ms, childSession });
          doneBySubagent.set(childSession, dones);
        }
      }
      if (r.action !== 'dispatch') {
        const sign = r.detail ? `${r.action}: ${r.detail}` : r.action;
        if (did) lastSignByDispatch.set(did, sign);
        if (r.item) lastSignByItem.set(r.item, sign);
      }
    }

    for (const dones of doneBySubagent.values()) dones.sort((a, b) => a.ms - b.ms);

    for (const r of rows) {
      if (r.action !== 'dispatch') continue;
      const startMs = Date.parse(r.t);
      if (!Number.isFinite(startMs)) continue;
      const did = typeof r.meta?.dispatch_id === 'string' ? r.meta.dispatch_id : '';
      const rowChild = typeof r.meta?.child_session === 'string' ? r.meta.child_session : '';
      const done = did ? doneByDispatchId.get(did) : rowChild && r.meta?.via === 'subagent' ? doneBySubagent.get(rowChild)?.find((d) => d.ms >= startMs) : undefined;
      const finished = done !== undefined && done.ms >= startMs;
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
        childSession: finished && done.childSession ? done.childSession : rowChild,
        actor: r.actor || '',
        detail: r.detail || '',
        via: typeof r.meta?.via === 'string' ? r.meta.via : '',
        dispatchId: did,
        doneAt: finished ? new Date(done.ms).toISOString() : null,
        orcaState: (did && errorCache[did]?.state) || '',
        lastSign,
      });
    }
  }

  const childSessions = contextFill ? [...new Set(dispatches.map((d) => d.childSession).filter(Boolean))] : [];
  const contextFillRows = childSessions.length
    ? readLiveContextFill({ sessions: childSessions, claudeRoot, opencodeDb, agyDir })
    : [];

  return { win, now, idleMs, dispatches, contextFill: contextFillRows };
}
