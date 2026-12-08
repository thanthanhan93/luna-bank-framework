// Live hook latency per CLI and event: p50/p95 over a window from latency signals (opencode, agy) and Claude transcripts. Used by: bin/feature/live/serve.mjs.
import { BANK } from '../../infra/roots.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { readSignals } from '../../entity/guard-signal.mjs';
import { recentTranscripts } from '../../source/claude.mjs';
import { agentFiles, readJsonl } from '../../../tools/session-analysis/session-analysis.mjs';
import { median, percentile } from '../audit/measure-kit.mjs';
import { bankHookSample } from '../audit/audit-session-telemetry.mjs';

export const HOOK_LATENCY_WIN_DAYS = /** @type {Record<string, number>} */ ({ today: 1, '7d': 7, '2w': 14, '1m': 30 });
const CLI_ORDER = ['claude', 'opencode', 'agy'];

/** @param {{ bank?: string, win?: string, now?: number, root?: string }} [opts] */
export function hookLatencyLive({ bank = BANK, win = 'today', now = Date.now(), root } = {}) {
  const key = win in HOOK_LATENCY_WIN_DAYS ? win : 'today';
  const sinceMs = now - HOOK_LATENCY_WIN_DAYS[key] * DAY_MS;
  const samples = /** @type {Map<string, number[]>} */ (new Map());
  /** @param {string} cli @param {string} event @param {number} ms */
  const add = (cli, event, ms) => {
    const k = `${cli}\u0000${event}`;
    const list = samples.get(k);
    if (list) list.push(ms);
    else samples.set(k, [ms]);
  };

  for (const r of readSignals(bank, { warn: () => {} })) {
    if (r.kind !== 'latency' || (r.cli !== 'opencode' && r.cli !== 'agy') || !r.event || typeof r.ms !== 'number') continue;
    if (Date.parse(r.ts) >= sinceMs) add(r.cli, r.event, r.ms);
  }
  for (const s of recentTranscripts(sinceMs, ...(root ? [root] : []))) {
    for (const a of agentFiles(s.transcript_path)) {
      for (const rec of readJsonl(a.file)) {
        const hook = bankHookSample(rec);
        if (hook && Date.parse(rec.timestamp) >= sinceMs) add('claude', hook.event, hook.ms);
      }
    }
  }

  const rows = [...samples].map(([k, ms]) => {
    const [cli, event] = k.split('\u0000');
    return { cli, event, p50: median(ms), p95: percentile(ms, 0.95), n: ms.length };
  }).sort((a, b) => CLI_ORDER.indexOf(a.cli) - CLI_ORDER.indexOf(b.cli) || a.event.localeCompare(b.event));
  return { win: key, rows };
}
