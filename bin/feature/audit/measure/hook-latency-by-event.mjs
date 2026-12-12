// Measure hook-latency-by-event: p50 and p95 latency in ms of completed hook runs per CLI and hook event (Claude hook_success records, opencode and agy latency signals), and the Claude failed-run count (timeout cancels and non-blocking errors).
import { median, percentile } from '../measure-kit.mjs';

const CLI_OF = /** @type {Record<string, string>} */ ({ 'claude-code': 'claude', opencode: 'opencode', agy: 'agy' });

/** @param {Record<string, any>} rows */
function compute(rows) {
  const all = rows['hook-latency'] ?? [];
  if (!all.length) return [];
  const byKey = /** @type {Map<string, { cli: string, ev: string, ds: number[], failed: number | null }>} */ (new Map());
  for (const r of all) {
    const cli = CLI_OF[r.platform];
    if (!cli) continue;
    const ev = r.hookEvent || 'unknown';
    const g = byKey.get(`${cli}.${ev}`) ?? { cli, ev, ds: /** @type {number[]} */ ([]), failed: null };
    if (Array.isArray(r.durations)) g.ds.push(...r.durations.filter((/** @type {unknown} */ x) => typeof x === 'number'));
    if (typeof r.failed === 'number') g.failed = (g.failed ?? 0) + r.failed;
    byKey.set(`${cli}.${ev}`, g);
  }
  const missing = ['opencode', 'agy'].filter(cli => !all.some((/** @type {{ platform: string }} */ r) => r.platform === cli));
  const out = /** @type {Array<{ suffix: string, value: number | null, n: number, unit: string, missing: string[] }>} */ ([]);
  for (const [key, { ds, failed }] of [...byKey].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (failed !== null) out.push({ suffix: `${key}.failed`, value: failed, n: ds.length + failed, unit: 'runs', missing });
    if (!ds.length) continue;
    out.push(
      { suffix: `${key}.p50`, value: median(ds), n: ds.length, unit: 'ms', missing },
      { suffix: `${key}.p95`, value: percentile(ds, 0.95), n: ds.length, unit: 'ms', missing },
    );
  }
  return out;
}

export default {
  id: 'hook-latency-by-event',
  combine: 'recompute',
  row: 'orchestrate / Time',
  inputs: { kinds: { 'hook-latency': ['platform', 'hookEvent', 'durations', 'failed'] } },
  window: 'day-or-week',
  coarser: true,
  unit: 'ms',
  compute,
  cases: [{
    now: 0,
    rows: {
      'hook-latency': [
        { v: 2, kind: 'hook-latency', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's1', hookEvent: 'PostToolUse', durations: [100, 200, 300], failed: 1 },
        { v: 2, kind: 'hook-latency', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's2', hookEvent: 'SessionStart', durations: [2000, 4000], failed: 0 },
        { v: 2, kind: 'hook-latency', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'opencode', session: 'ses_a', hookEvent: 'PostToolUse', durations: [10, 30], failed: null },
      ],
    },
    expected: [
      { id: 'hook-latency-by-event.claude.PostToolUse.failed', period: '2026-W49', value: 1, n: 4, unit: 'runs', missing: ['agy'] },
      { id: 'hook-latency-by-event.claude.PostToolUse.p50', period: '2026-W49', value: 200, n: 3, unit: 'ms', missing: ['agy'] },
      { id: 'hook-latency-by-event.claude.PostToolUse.p95', period: '2026-W49', value: 300, n: 3, unit: 'ms', missing: ['agy'] },
      { id: 'hook-latency-by-event.claude.SessionStart.failed', period: '2026-W49', value: 0, n: 2, unit: 'runs', missing: ['agy'] },
      { id: 'hook-latency-by-event.claude.SessionStart.p50', period: '2026-W49', value: 3000, n: 2, unit: 'ms', missing: ['agy'] },
      { id: 'hook-latency-by-event.claude.SessionStart.p95', period: '2026-W49', value: 4000, n: 2, unit: 'ms', missing: ['agy'] },
      { id: 'hook-latency-by-event.opencode.PostToolUse.p50', period: '2026-W49', value: 20, n: 2, unit: 'ms', missing: ['agy'] },
      { id: 'hook-latency-by-event.opencode.PostToolUse.p95', period: '2026-W49', value: 30, n: 2, unit: 'ms', missing: ['agy'] },
    ],
  }],
};
