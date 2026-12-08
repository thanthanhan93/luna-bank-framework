// Live Curate dashboard screen: in-flight pipeline, run funnel, extractor batch times, and recent runs. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, hbars, legend, F } from '../core/charts.mjs';
import { registerScreen } from '../core/dashboard-shell.mjs';
import { CUR_STEPS, fmtElapsed, shapeLiveCurate } from '../core/live-curate.mjs';

/** @typedef {import('../core/live-curate.mjs').LiveCuratePayload} LiveCuratePayload */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

/** @type {{ win: string | null, data: LiveCuratePayload | null, loading: boolean, error: string | null }} */
let liveCurateState = {
  win: null,
  data: null,
  loading: false,
  error: null,
};
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setLiveCurateRefresh(fn) {
  onDataReady = fn;
}

/**
 * @param {LiveCuratePayload | null} data
 * @param {string} [win]
 */
export function setLiveCurateData(data, win = 'today') {
  liveCurateState = {
    win,
    data,
    loading: false,
    error: null,
  };
}

export function resetLiveCurateData() {
  liveCurateState = {
    win: null,
    data: null,
    loading: false,
    error: null,
  };
}

/**
 * @param {number} w
 * @param {ReturnType<typeof shapeLiveCurate>['funnel']} funnel
 */
function drawRunFunnel(w, funnel) {
  const h = 134;
  const n = funnel.steps.length;
  const gap = 10;
  const cw = Math.max(20, (w - gap * (n - 1)) / n);
  const mx = funnel.max;
  let s = `<svg width="${w}" height="${h}" role="img" aria-label="Curate run funnel"><g transform="translate(0,16)">`;
  funnel.steps.forEach((st, i) => {
    const x = i * (cw + gap);
    const hh = st.count > 0 ? Math.max(4, (st.count / mx) * 70) : 2;
    const y = 78 - hh;
    const tip = `${st.label}: ${st.count}${st.pctPrev != null ? ` (${st.pctPrev}% of previous)` : ''}`;
    s += `<rect class="mk" x="${x}" y="${y}" width="${cw}" height="${hh}" rx="3" fill="${st.color}" data-tip="${esc(tip)}"/>`;
    s += `<text class="labb" x="${x + cw / 2}" y="${y - 5}" text-anchor="middle">${st.count}</text>`;
    s += `<text class="lab" x="${x + cw / 2}" y="96" text-anchor="middle">${esc(st.label)}</text>`;
    if (st.pctPrev != null) {
      s += `<text class="tick" x="${x + cw / 2}" y="112" text-anchor="middle">${st.pctPrev}%</text>`;
    }
  });
  return s + '</g></svg>';
}

/**
 * @param {number} w
 * @param {ReturnType<typeof shapeLiveCurate>['lastRuns']} runs
 */
function drawLastRuns(w, runs) {
  const h = 96;
  if (!runs.length) {
    return `<svg width="${w}" height="${h}" role="img" aria-label="Last curate runs"><text class="tick" x="${w / 2}" y="50" text-anchor="middle">No runs in window</text></svg>`;
  }
  const bw = Math.max(4, Math.min(22, (w - 4) / runs.length - 3));
  const mx = Math.max(1, ...runs.map((r) => r.minutes));
  let s = `<svg width="${w}" height="${h}" role="img" aria-label="Last curate runs">`;
  runs.forEach((r, i) => {
    const x = i * (bw + 3);
    const hh = Math.max(3, (r.minutes / mx) * 62);
    const color = r.failed ? 'var(--crit)' : r.slow ? 'var(--warn)' : 'var(--seq-2)';
    const stLabel = r.failed ? `failed${r.step ? ` at ${r.step}` : ''}` : r.slow ? 'slow' : 'ok';
    const tip = `${r.run}: ${r.minutes.toFixed(1)} min, ${stLabel}, ${r.applied} kept, ${F.usd(r.costUsd)}`;
    s += `<rect class="mk" x="${x}" y="${76 - hh}" width="${bw}" height="${hh}" rx="2" fill="${color}" data-tip="${esc(tip)}"/>`;
    if (r.failed) {
      s += `<text class="labb" x="${x + bw / 2}" y="${72 - hh}" text-anchor="middle">✖</text>`;
    }
  });
  s += `<line class="base" x1="0" x2="${w}" y1="76" y2="76"/><text class="tick" x="0" y="92">older</text><text class="tick" x="${w}" y="92" text-anchor="end">latest</text>`;
  return s + '</svg>';
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveCurate({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const win = state.win;

  if (liveCurateState.win !== win && !liveCurateState.loading && typeof ui.api === 'function') {
    liveCurateState = { ...liveCurateState, win, loading: true, error: null };
    ui.api(`/api/live-curate?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        liveCurateState = { ...liveCurateState, win, data: await res.json(), loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        liveCurateState = { ...liveCurateState, win, loading: false, error: 'Failed to load live curate state.' };
        onDataReady();
      });
  }

  const shaped = shapeLiveCurate({ apiData: liveCurateState.data, win });
  const kpis = kpiStrip(shaped.kpis);
  const cr = shaped.currentRun;

  const pipeHtml = `<div class="pipe">${CUR_STEPS.map((s, i) => {
    const cls = cr.inFlight ? (i < cr.stepIndex ? 'done' : i === cr.stepIndex ? 'now' : '') : '';
    const statusWord = !cr.inFlight ? 'idle' : i < cr.stepIndex ? 'done' : i === cr.stepIndex ? 'running' : 'waiting';
    return `<div class="${cls}" data-tip="${esc(`${s}: ${statusWord}`)}">${cr.inFlight && i < cr.stepIndex ? '✓ ' : ''}${s}</div>`;
  }).join('')}</div>`;

  const currentRunBody = cr.inFlight
    ? `${pipeHtml}<div class="bigline"><div><b>${esc(cr.elapsedText)}</b><span>elapsed (${esc(cr.inFlight.project || 'curate')})</span></div><div><b>${esc(cr.runCostText)}</b><span>this run</span></div><div><b>${esc(cr.spendText)}</b><span>curate ${esc(win)}</span></div></div>`
    : `${pipeHtml}<div class="row"><span class="mute" style="white-space:normal;overflow-wrap:anywhere">No run in flight.${cr.lastRun ? ` Last run: ${cr.lastRun.run} (${cr.lastRun.state}, ${fmtElapsed(cr.lastRun.durationMs)}, ${F.usd(cr.lastRun.costUsd)}).` : ''}</span></div>`;

  const currentRunPanel = panel({
    id: 'live-curate-run',
    t: 'Current run',
    span: 5,
    help: 'know whether the run in flight is on time and on budget. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    html: currentRunBody,
    table: [
      ['field', 'value'],
      ['status', cr.inFlight ? `running (${CUR_STEPS[cr.stepIndex]})` : 'idle'],
      ['run', cr.inFlight?.run || cr.lastRun?.run || '–'],
      ['elapsed', cr.inFlight ? cr.elapsedText : fmtElapsed(cr.lastRun?.durationMs)],
      ['this run USD', cr.inFlight ? cr.runCostText : F.usd(cr.lastRun?.costUsd)],
      ['window spend', cr.spendText],
    ],
  }, queue, { lens: state.lens });

  const funnelPanel = panel({
    id: 'live-curate-funnel',
    t: 'Run funnel',
    span: 7,
    help: 'see where claims die on the way to a written rule, skill or note; each step has its own colour, the label under it names the step. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    draw: (w) => drawRunFunnel(w, shaped.funnel),
    table: [['step', 'count'], ...shaped.funnel.steps.map((s) => [s.label, s.count])],
  }, queue, { lens: state.lens });

  const batchBars = shaped.batches.map((b) => ({
    l: b.label,
    v: b.seconds,
    c: b.running ? 'var(--c7)' : b.slow ? 'var(--serious)' : 'var(--seq-2)',
    sub: b.running ? 'running' : b.slow ? '▲ slow' : '',
    tip: `${b.label}: ${b.running ? `running (${b.seconds}s)` : b.slow ? `${b.seconds}s ▲ slow` : `${b.seconds}s`}`,
  }));

  const batchRunId = cr.inFlight?.run || cr.lastRun?.run || shaped.funnel.run;
  const batchRunNote = batchRunId
    ? `<div class="mute" style="font-family:var(--font-mono);font-size:11.5px;margin-bottom:8px">run ${esc(batchRunId)}</div>`
    : '';
  const batchTitle = cr.inFlight ? 'Batch time, current run' : 'Batch time, latest run';
  const batchEmpty = cr.inFlight
    ? 'No extractor batches recorded for the current run.'
    : 'No extractor batches recorded for the latest run.';

  const batchPanel = panel({
    id: 'live-curate-batch',
    t: batchTitle,
    span: 4,
    help: 'spot the batch that is slow, so a timeout does not kill the run. Curate splits logs into extractor batches that run one after another; slow threshold 80 s. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    leg: legend([['done', 'var(--seq-2)'], ['slow (over 80 s)', 'var(--serious)'], ['running', 'var(--c7)']]),
    html: batchBars.length
      ? `${batchRunNote}${hbars(batchBars, { f: (v) => `${v}s`, lw: 100, vw: 105 })}`
      : `${batchRunNote}<div class="row"><span class="mute">${batchEmpty}</span></div>`,
    table: [['batch', 'seconds', 'state'], ...shaped.batches.map((b) => [b.label, b.seconds, b.running ? 'running' : b.slow ? 'slow' : 'done'])],
  }, queue, { lens: state.lens });

  const runsPanel = panel({
    id: 'live-curate-runs',
    t: 'Last runs',
    span: 8,
    help: 'see failures and slow runs in the recent history at a glance; bar height is duration. Grain: Rollup by window.',
    tools: '<span class="mute">Grain: Rollup by window</span>',
    leg: legend([['ok', 'var(--seq-2)'], ['slow', 'var(--warn)'], ['failed', 'var(--crit)']]),
    draw: (w) => drawLastRuns(w, shaped.lastRuns),
    table: () => [['run', 'minutes', 'state', 'kept', 'USD'], ...shaped.lastRuns.map((r) => [r.run, r.minutes.toFixed(1), r.failed ? 'failed' : r.slow ? 'slow' : 'ok', r.applied, F.usd(r.costUsd)])],
  }, queue, { lens: state.lens });

  return { say: liveCurateState.error || shaped.say, html: kpis + currentRunPanel + funnelPanel + batchPanel + runsPanel };
}

registerScreen('live', 'curate', renderLiveCurate);
