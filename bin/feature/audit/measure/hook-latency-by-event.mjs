// Measure hook-latency-by-event: p50 and p95 durationMs per hook event from Claude hook_success records.
import { median, percentile } from '../measure-kit.mjs';

/** @param {Record<string, any>} rows */
function compute(rows) {
  const all = rows['hook-latency'] ?? [];
  if (!all.length) return [];
  const byEvent = /** @type {Map<string, number[]>} */ (new Map());
  for (const r of all) {
    const ev = r.hookEvent || 'unknown';
    const list = byEvent.get(ev);
    const ds = Array.isArray(r.durations) ? r.durations.filter((/** @type {unknown} */ x) => typeof x === 'number') : [];
    if (list) list.push(...ds);
    else byEvent.set(ev, [...ds]);
  }
  const out = [];
  for (const [ev, ds] of [...byEvent].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!ds.length) continue;
    out.push(
      { suffix: `${ev}.p50`, value: median(ds), n: ds.length, unit: 'ms', missing: ['opencode', 'agy'] },
      { suffix: `${ev}.p95`, value: percentile(ds, 0.95), n: ds.length, unit: 'ms', missing: ['opencode', 'agy'] },
    );
  }
  return out;
}

export default {
  id: 'hook-latency-by-event',
  row: 'orchestrate / Time',
  inputs: { kinds: { 'hook-latency': ['platform', 'hookEvent', 'durations'] } },
  window: 'week',
  unit: 'ms',
  compute,
  cases: [{
    now: 0,
    rows: {
      'hook-latency': [
        { v: 1, kind: 'hook-latency', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's1', hookEvent: 'PostToolUse', durations: [100, 200, 300] },
        { v: 1, kind: 'hook-latency', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's2', hookEvent: 'SessionStart', durations: [2000, 4000] },
      ],
    },
    expected: [
      { id: 'hook-latency-by-event.PostToolUse.p50', period: '2026-W49', value: 200, n: 3, unit: 'ms', missing: ['opencode', 'agy'] },
      { id: 'hook-latency-by-event.PostToolUse.p95', period: '2026-W49', value: 300, n: 3, unit: 'ms', missing: ['opencode', 'agy'] },
      { id: 'hook-latency-by-event.SessionStart.p50', period: '2026-W49', value: 3000, n: 2, unit: 'ms', missing: ['opencode', 'agy'] },
      { id: 'hook-latency-by-event.SessionStart.p95', period: '2026-W49', value: 4000, n: 2, unit: 'ms', missing: ['opencode', 'agy'] },
    ],
  }],
};
