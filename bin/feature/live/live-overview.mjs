// Server-side reader for Live Overview dashboard data from ledger, guards, curate, tasks, and workers. Used by: bin/feature/live/serve.mjs.
import { readActions, isPrMerge } from '../../entity/action-ledger.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { readSignals, signalStem } from '../../entity/guard-signal.mjs';
import { projectList } from '../../entity/project.mjs';
import { items, doneItems } from '../../entity/backlog.mjs';
import { readRunEnds } from '../../entity/run-state.mjs';
import { BANK } from '../../infra/roots.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { today } from '../../infra/time.mjs';
import orcaErrorCollector from '../audit/collect/orca-dispatch-error.mjs';
import { readLiveTasks } from './live-tasks.mjs';
import { readLiveWorkers } from './live-workers.mjs';

const WIN_DAYS = /** @type {Record<string, number>} */ ({ today: 1, '7d': 7, '2w': 14, '1m': 30 });
const SLOT_MS = 15 * 60 * 1000;
const ORCA_REFRESH_MIN_INTERVAL_MS = 60_000;
/** @type {Map<string, { lastStart: number, inFlight: boolean }>} */
const orcaRefreshState = new Map();

/** @param {string} bank */
function scheduleOrcaRefresh(bank) {
  const nowMs = Date.now();
  const state = orcaRefreshState.get(bank);
  if (state && (state.inFlight || nowMs - state.lastStart < ORCA_REFRESH_MIN_INTERVAL_MS)) return;
  const next = { lastStart: nowMs, inFlight: true };
  orcaRefreshState.set(bank, next);
  void orcaErrorCollector.collect({ bank }).catch(() => {}).finally(() => {
    next.inFlight = false;
  });
}

/**
 * Memoize the ledger and backlog reads so tasks, workers and the overview read each project once per request.
 *
 * @param {import('./live-tasks.mjs').LiveReads} base
 * @returns {import('./live-tasks.mjs').LiveReads}
 */
function shareReads(base) {
  /** @type {Map<string, any>} */
  const memo = new Map();
  /** @template T @param {string} key @param {() => T} read @returns {T} */
  const once = (key, read) => {
    if (!memo.has(key)) memo.set(key, read());
    return memo.get(key);
  };
  return {
    readActions: (o = {}) => once(`a|${o.project}|${o.since}|${o.bank}|${o.now?.getTime()}|${o.item || ''}|${o.actor || ''}|${o.session || ''}`, () => base.readActions(o)),
    items: (p, o) => once(`i|${p}|${o?.states ?? true}`, () => base.items(p, o)),
    doneItems: (p, days, nowMs) => once(`d|${p}|${days}|${nowMs ?? ''}`, () => base.doneItems(p, days, nowMs)),
  };
}

/**
 * Read live overview data across all projects for the selected window.
 *
 * @param {{ bank?: string, win?: string, now?: number, orcaRefresh?: boolean, reads?: import('./live-tasks.mjs').LiveReads }} [opts]
 */
export async function readLiveOverview({ bank = BANK, win = 'today', now = Date.now(), orcaRefresh = true, reads = { readActions, items, doneItems } } = {}) {
  const projs = projectList(bank);
  const shared = shareReads(reads);
  const taskWin = win === '7d' ? '7d' : 'today';
  const tasks = readLiveTasks({ bank, win: taskWin, now, reads: shared });
  const workers = readLiveWorkers({ bank, win, now, contextFill: false, reads: shared });

  const days = WIN_DAYS[win] ?? 1;
  const nowDate = new Date(now);
  const localMidnightMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const bucketStartMs = localMidnightMs - (days - 1) * DAY_MS;
  const windowStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 2 * days).getTime();

  /** @type {Array<{ t: string, project: string, cli: string, session: string, role: string, action?: string, item?: string, detail?: string, isMerge?: boolean }>} */
  const ledgerRows = [];
  const seenActivity = new Set();
  // Fixed 24h steps from local midnight of now minus (days - 1) * DAY_MS; server and browser share a localhost timezone (source: bin/feature/ui/core/live-overview.mjs).
  const bucketOf = win === 'today'
    ? /** @param {number} ms */ (ms) => String(Math.floor(ms / SLOT_MS))
    : /** @param {number} ms */ (ms) => String(Math.floor((ms - bucketStartMs) / DAY_MS));
  for (const p of projs) {
    const rows = shared.readActions({ project: p, since: '62d', bank, now: new Date(now) });
    for (const r of rows) {
      const isMerge = isPrMerge(r);
      if (isMerge || r.action === 'violation') {
        ledgerRows.push({
          t: r.t,
          project: p,
          cli: r.cli || '?',
          session: r.session || '',
          role: r.role || '?',
          action: r.action,
          item: r.item || '',
          detail: r.detail || '',
          isMerge,
        });
        continue;
      }
      const ms = Date.parse(r.t);
      if (!Number.isFinite(ms) || ms < windowStart) continue;
      const cli = r.cli || '?';
      const session = r.session || '';
      const role = r.role || '?';
      const sessionKey = session ? `s:${session}` : `r:${role}:${String(r.t).slice(0, 16)}`;
      const key = `${p}|${cli}|${sessionKey}|${bucketOf(ms)}`;
      if (seenActivity.has(key)) continue;
      seenActivity.add(key);
      ledgerRows.push({
        t: r.t,
        project: p,
        cli,
        session,
        role,
      });
    }
  }

  const cutoffDate = today(new Date(now - 62 * DAY_MS));
  /** @type {Array<{ date: string, project: string, guard: string, kind: string, cli: string, effect: string, detail: string }>} */
  const guardSignals = [];
  try {
    for (const s of readSignals(bank, { withProject: true, withFile: true, kinds: ['error'], sinceDate: cutoffDate })) {
      const date = s.file ? signalStem(s.file).date : '';
      if (date && date < cutoffDate) continue;
      guardSignals.push({
        date,
        project: s.project || 'global',
        guard: s.guard,
        kind: s.kind,
        cli: s.cli || '?',
        effect: s.effect || '',
        detail: s.detail || '',
      });
    }
  } catch {}

  let orcaErrors = /** @type {Array<{ ts: string, project: string, item: string | null, cli: string, role: string, class: string, error: string }>} */ ([]);
  try {
    const collected = await orcaErrorCollector.collect({ bank, cacheOnly: true });
    const cutoffMs = now - 62 * DAY_MS;
    orcaErrors = collected
      .filter((r) => Date.parse(r.ts) >= cutoffMs)
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
      .map((r) => ({ ts: r.ts, project: r.project, item: r.item, cli: r.cli, role: r.role, class: r.class, error: r.error }));
  } catch {}
  if (orcaRefresh) scheduleOrcaRefresh(bank);

  const cutoffMs = now - 62 * DAY_MS;
  const curateRuns = readRunEnds(curateDir(bank))
    .filter((r) => typeof r?.at === 'number' && r.at >= cutoffMs)
    .map((r) => ({
      run: String(r.run || ''),
      project: String(r.project || ''),
      state: String(r.state || ''),
      step: String(r.step || ''),
      class: String(r.class || ''),
      costUsd: typeof r.costUsd === 'number' ? r.costUsd : 0,
      durationMs: typeof r.durationMs === 'number' ? r.durationMs : 0,
      at: Number(r.at),
    }));

  const dispatches = workers.dispatches
    .filter((d) => !d.doneAt)
    .map((d) => ({
      t: d.t,
      project: d.project,
      cli: d.cli,
      session: d.session,
      dispatchId: d.dispatchId,
      role: d.role,
    }));

  // The client (shapeLiveTasks) reads only meta.verdict from task events.
  /** @type {Record<string, Array<{ t: string, action: string, role: string, cli: string, detail: string, meta?: { verdict: unknown } }>>} */
  const byItem = {};
  for (const [id, evs] of Object.entries(tasks.byItem)) {
    byItem[id] = evs.map(({ meta, ...e }) => (meta?.verdict !== undefined ? { ...e, meta: { verdict: meta.verdict } } : e));
  }

  return {
    win,
    now,
    byItem,
    dispatches,
    idleMs: workers.idleMs,
    ledgerRows,
    guardSignals,
    orcaErrors,
    curateRuns,
  };
}
