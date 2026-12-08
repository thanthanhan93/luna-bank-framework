// Pure shaper for Live Curate screen: in-flight pipeline, run funnel, extractor batch times, and windowed run strip. Used by: bin/feature/ui/views/live-curate.mjs.
import { F } from './charts.mjs';

export const CUR_STEPS = /** @type {const} */ (['Extract', 'Ground', 'Draft', 'Write', 'Verify']);

const STEP_INDEX = /** @type {Record<string, number>} */ ({
  extract: 0,
  ground: 1,
  draft: 2,
  write: 3,
  verify: 4,
});

const BATCH_SLOW_MS = 80_000;
const RUN_SLOW_MS = 600_000;

/**
 * @typedef {{
 *   run: string,
 *   project: string,
 *   step: string,
 *   stepKey: string,
 *   elapsedMs: number,
 *   costUsd: number | null,
 *   costUnknown: number,
 *   startedAt: number | null,
 *   manual: boolean,
 * }} LiveCurateInFlight
 * @typedef {{
 *   run: string,
 *   project: string,
 *   state: string,
 *   step: string,
 *   class: string,
 *   durationMs: number | null,
 *   costUsd: number | null,
 *   at: number | null,
 * }} LiveCurateLastRun
 * @typedef {{
 *   win: string,
 *   now: number,
 *   inFlight: LiveCurateInFlight | null,
 *   lastRun: LiveCurateLastRun | null,
 *   summary: {
 *     runs: number,
 *     prevRuns: number | null,
 *     failed: number,
 *     prevFailed: number | null,
 *     spendUsd: number,
 *     prevSpendUsd: number | null,
 *     accepted: number,
 *     acceptedPerRun: number | null,
 *     prevAcceptedPerRun: number | null,
 *   },
 *   funnel: {
 *     run: string | null,
 *     claims: number,
 *     grouped: number,
 *     drafts: number,
 *     applied: number,
 *     committed: number,
 *   },
 *   batches: Array<{ attempt: number, durationMs: number, ok: boolean, running: boolean }>,
 *   runs: Array<{
 *     run: string,
 *     project: string,
 *     state: string,
 *     ok: boolean,
 *     step: string,
 *     failClass: string,
 *     durationMs: number,
 *     costUsd: number,
 *     applied: number,
 *     at: number,
 *   }>,
 * }} LiveCuratePayload
 */

/** @param {number | null | undefined} ms */
export function fmtElapsed(ms) {
  if (ms == null || !Number.isFinite(ms)) return '–';
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

/** @param {{ apiData?: LiveCuratePayload | null, win?: string }} [input] */
export function shapeLiveCurate({ apiData = null, win = 'today' } = {}) {
  const inFlight = apiData?.inFlight ?? null;
  const lastRun = apiData?.lastRun ?? null;
  const sum = apiData?.summary ?? {
    runs: 0,
    prevRuns: null,
    failed: 0,
    prevFailed: null,
    spendUsd: 0,
    prevSpendUsd: null,
    accepted: 0,
    acceptedPerRun: null,
    prevAcceptedPerRun: null,
  };

  const stepIndex = inFlight ? (STEP_INDEX[inFlight.stepKey] ?? 0) : -1;
  const stepName = stepIndex >= 0 ? CUR_STEPS[stepIndex] : '';
  const elapsedText = inFlight ? fmtElapsed(inFlight.elapsedMs) : '–';
  const runCostText = inFlight?.costUsd != null ? F.usd(inFlight.costUsd) : '–';
  const spendText = F.usd(sum.spendUsd);

  const kpis = [
    inFlight
      ? {
          l: 'Run in flight',
          v: `step ${stepIndex + 1} of ${CUR_STEPS.length}`,
          cur: null,
          prev: null,
          sub: `${stepName}, ${elapsedText}`,
        }
      : {
          l: 'Run in flight',
          v: 'idle',
          cur: null,
          prev: null,
          sub: lastRun ? `last: ${lastRun.state}` : 'no runs yet',
        },
    { l: 'Runs', cur: sum.runs, prev: sum.prevRuns, good: /** @type {const} */ ('flat'), f: F.n },
    { l: 'Failed runs', cur: sum.failed, prev: sum.prevFailed, good: /** @type {const} */ ('down'), f: F.n },
    { l: 'Curate spend', cur: sum.spendUsd, prev: sum.prevSpendUsd, good: /** @type {const} */ ('down'), f: F.usd },
    sum.acceptedPerRun == null
      ? { l: 'Accepted per run', v: '–', sub: 'no runs in window' }
      : {
          l: 'Accepted per run',
          v: sum.acceptedPerRun.toFixed(2),
          cur: sum.acceptedPerRun,
          prev: sum.prevAcceptedPerRun,
          good: /** @type {const} */ ('up'),
          f: (/** @type {number} */ v) => v.toFixed(2),
        },
  ];

  const f = apiData?.funnel ?? { run: null, claims: 0, grouped: 0, drafts: 0, applied: 0, committed: 0 };
  const rawSteps = [
    ['claims', f.claims],
    ['grouped', f.grouped],
    ['drafts', f.drafts],
    ['applied', f.applied],
    ['committed', f.committed],
  ];
  const funnelMax = Math.max(1, ...rawSteps.map((s) => Number(s[1] || 0)));
  const funnelSteps = rawSteps.map(([label, val], i) => {
    const count = Number(val || 0);
    const prevCount = i > 0 ? Number(rawSteps[i - 1][1] || 0) : 0;
    const pctPrev = i > 0 && prevCount > 0 ? Math.round((count / prevCount) * 100) : null;
    return { label: String(label), count, pctPrev, color: `var(--st${i + 1})` };
  });

  const rawBatches = apiData?.batches ?? [];
  const totalBatches = rawBatches.length;
  const batches = rawBatches.map((b, i) => ({
    label: `extract ${i + 1} of ${totalBatches}`,
    attempt: b.attempt,
    seconds: Math.max(0, Math.round(b.durationMs / 1000)),
    slow: !b.running && b.durationMs > BATCH_SLOW_MS,
    running: Boolean(b.running),
    ok: Boolean(b.ok),
  }));

  const lastRuns = (apiData?.runs ?? []).map((r, i) => {
    const min = Math.max(0, r.durationMs / 60_000);
    const failed = !r.ok;
    const slow = r.ok && r.durationMs > RUN_SLOW_MS;
    return {
      index: i + 1,
      run: r.run,
      project: r.project,
      state: r.state,
      step: r.step,
      failClass: r.failClass,
      minutes: min,
      costUsd: r.costUsd,
      applied: r.applied,
      failed,
      slow,
    };
  });

  const failCount = lastRuns.filter((r) => r.failed).length;
  const say = !apiData
    ? 'Reading curate state…'
    : inFlight
      ? `Run in flight at ${stepName} (${stepIndex + 1} of ${CUR_STEPS.length}); ${failCount} failed in ${win}.`
      : `Idle; ${sum.runs} run${sum.runs === 1 ? '' : 's'}, ${sum.failed} failed in ${win}.`;

  return {
    kpis,
    currentRun: {
      inFlight,
      lastRun,
      stepIndex,
      elapsedText,
      runCostText,
      spendText,
    },
    funnel: {
      run: f.run,
      max: funnelMax,
      steps: funnelSteps,
    },
    batches,
    lastRuns,
    say,
  };
}
