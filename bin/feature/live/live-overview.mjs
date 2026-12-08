// Server-side reader for Live Overview dashboard data from ledger, guards, curate, tasks, and workers. Used by: bin/feature/live/serve.mjs.
import { readActions, isPrMerge } from '../../entity/action-ledger.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { readSignals, signalStem } from '../../entity/guard-signal.mjs';
import { projectList } from '../../entity/project.mjs';
import { readRunEnds } from '../../entity/run-state.mjs';
import { BANK } from '../../infra/roots.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { today } from '../../infra/time.mjs';
import orcaErrorCollector from '../audit/collect/orca-dispatch-error.mjs';
import { readLiveTasks } from './live-tasks.mjs';
import { readLiveWorkers } from './live-workers.mjs';

/**
 * Read live overview data across all projects for the selected window.
 *
 * @param {{ bank?: string, win?: string, now?: number }} [opts]
 */
export async function readLiveOverview({ bank = BANK, win = 'today', now = Date.now() } = {}) {
  const projs = projectList(bank);
  const taskWin = win === '7d' ? '7d' : 'today';
  const tasks = readLiveTasks({ bank, win: taskWin, now });
  const workers = readLiveWorkers({ bank, win, now });

  /** @type {Array<{ t: string, project: string, cli: string, session: string, role: string, action: string, item: string, detail: string, isMerge: boolean }>} */
  const ledgerRows = [];
  for (const p of projs) {
    const rows = readActions({ project: p, since: '62d', bank, now: new Date(now) });
    for (const r of rows) {
      ledgerRows.push({
        t: r.t,
        project: p,
        cli: r.cli || '?',
        session: r.session || '',
        role: r.role || '?',
        action: r.action,
        item: r.item || '',
        detail: r.detail || '',
        isMerge: isPrMerge(r),
      });
    }
  }

  const cutoffDate = today(new Date(now - 62 * DAY_MS));
  /** @type {Array<{ date: string, project: string, guard: string, kind: string, cli: string, effect: string, detail: string }>} */
  const guardSignals = [];
  try {
    for (const s of readSignals(bank, { withProject: true, withFile: true })) {
      const date = s.file ? signalStem(s.file).date : '';
      if (date && date < cutoffDate) continue;
      if (s.kind !== 'error' && s.kind !== 'fire') continue;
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
    const collected = await orcaErrorCollector.collect({ bank });
    const cutoffMs = now - 62 * DAY_MS;
    orcaErrors = collected
      .filter((r) => Date.parse(r.ts) >= cutoffMs)
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
      .map((r) => ({ ts: r.ts, project: r.project, item: r.item, cli: r.cli, role: r.role, class: r.class, error: r.error }));
  } catch {}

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

  return {
    win,
    now,
    byItem: tasks.byItem,
    merges: tasks.merges,
    dispatches: workers.dispatches,
    idleMs: workers.idleMs,
    ledgerRows,
    guardSignals,
    orcaErrors,
    curateRuns,
  };
}
