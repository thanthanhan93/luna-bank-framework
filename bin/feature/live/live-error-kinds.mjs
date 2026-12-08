// Live tool and adapter error counts and recent items per window. Used by: bin/feature/live/serve.mjs.
import { BANK } from '../../infra/roots.mjs';
import { CLIS } from '../../entity/guard.mjs';
import { readSignals } from '../../entity/guard-signal.mjs';
import { readToolEvents } from '../../entity/tool-event.mjs';
import { MAX_RECENT_ERRORS, isAdapterErrorSignal } from './adapter-status.mjs';
import { LIVE_WIN_DAYS, windowStartMs } from '../ui/core/orca-errors.mjs';

/**
 * @param {{ bank?: string, win?: string, now?: number }} [opts]
 */
export function liveErrorKinds({ bank = BANK, win = 'today', now = Date.now() } = {}) {
  const key = win in LIVE_WIN_DAYS ? win : 'today';
  const startMs = windowStartMs(key, now);

  /** @type {Record<string, number>} */
  const toolByCli = Object.fromEntries(CLIS.map(c => [c, 0]));
  /** @type {Array<{ ts: string, cli: string, tool: string, error: string }>} */
  const toolRecent = [];
  let toolTotal = 0;

  for (const r of readToolEvents(bank, { sinceMs: startMs, warn: () => {} })) {
    if (r.ok !== false) continue;
    toolTotal++;
    if (r.cli in toolByCli) toolByCli[r.cli]++;
    toolRecent.push({ ts: r.ts, cli: r.cli, tool: r.tool, error: r.error || '' });
  }
  toolRecent.sort((a, b) => (a.ts > b.ts ? -1 : a.ts < b.ts ? 1 : 0));

  /** @type {Record<string, number>} */
  const adapterByCli = Object.fromEntries(CLIS.map(c => [c, 0]));
  /** @type {Array<{ ts: string, cli: string, event: string, detail: string }>} */
  const adapterRecent = [];
  let adapterTotal = 0;

  let signals = /** @type {ReturnType<typeof readSignals>} */ ([]);
  try { signals = readSignals(bank, { warn: () => {} }); } catch {}
  for (const r of signals) {
    if (!isAdapterErrorSignal(r)) continue;
    const ms = Date.parse(r.ts);
    if (!Number.isFinite(ms) || ms < startMs) continue;
    const cli = /** @type {string} */ (r.cli);
    adapterTotal++;
    adapterByCli[cli]++;
    adapterRecent.push({ ts: r.ts, cli, event: r.event || '-', detail: r.detail || '' });
  }
  adapterRecent.sort((a, b) => (a.ts > b.ts ? -1 : a.ts < b.ts ? 1 : 0));

  return {
    win: key,
    tool: { total: toolTotal, byCli: toolByCli, recent: toolRecent.slice(0, MAX_RECENT_ERRORS) },
    adapter: { total: adapterTotal, byCli: adapterByCli, recent: adapterRecent.slice(0, MAX_RECENT_ERRORS) },
  };
}
