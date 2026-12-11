// Audit reliability dashboard screen: weekly stacked Orca errors by class. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { panel, barChart, lineChart, seriesTable, legend, ekGlyph, F } from '../core/charts.mjs';
import { registerScreen } from '../core/dashboard-shell.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { renderCatalogTopic } from '../core/audit-catalog.mjs';
import { shapeAuditOrcaErrors } from '../core/orca-errors.mjs';
import { shapeAuditHookLatency, auditHookLatencyTable } from '../core/hook-latency.mjs';

/** @typedef {import('../core/orca-errors.mjs').OrcaErrorsPayload} OrcaErrorsPayload */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */
/** @typedef {import('../core/hook-latency.mjs').HookLatencyMeasureRow} HookLatencyMeasureRow */

const HELP_TEXT = 'see which Orca error class grows from week to week; the running week is drawn hollow and dashed. Grain: Rollup by period.';

/** @type {{ loaded: boolean, data: OrcaErrorsPayload | null, loading: boolean, error: string | null }} */
let auditOrcaState = { loaded: false, data: null, loading: false, error: null };
const LAT_HELP = 'see whether the bank SessionStart hook gets slower on each CLI; the band runs p50 to p95 and the running week is drawn hollow. Grain: Rollup by period.';
/** @type {{ fetched: boolean, data: { results: HookLatencyMeasureRow[] } | null, loading: boolean, error: string | null }} */
let latState = { fetched: false, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setAuditReliabilityRefresh(fn) {
  onDataReady = fn;
}

/** @param {OrcaErrorsPayload | null} data */
export function setAuditReliabilityData(data) {
  auditOrcaState = { loaded: true, data, loading: false, error: null };
}

export function resetAuditReliabilityData() {
  auditOrcaState = { loaded: false, data: null, loading: false, error: null };
}

/** @param {{ results: HookLatencyMeasureRow[] } | null} data */
export function setAuditHookLatencyData(data) {
  latState = { fetched: true, data, loading: false, error: null };
}

export function resetAuditHookLatencyData() {
  latState = { fetched: false, data: null, loading: false, error: null };
}

/** @param {PanelSpec[]} queue @param {import('../core/dashboard-shell.mjs').DashShellState} state */
function hookLatencyPanel(queue, state) {
  const base = { id: 'a-lat', t: 'Hook latency per week, p50 to p95', span: 6, now: 'reliability', help: LAT_HELP };
  if (latState.loading || !latState.data) {
    const msg = latState.error || 'Reading hook latency…';
    return panel({ ...base, html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>` }, queue, { lens: state.lens });
  }
  const shaped = shapeAuditHookLatency(latState.data.results, { per: state.per });
  if (!shaped.weeks.length) {
    return panel({ ...base, html: '<div class="row"><span class="grow mute">No hook latency recorded yet.</span></div>', table: () => [['week', 'cli', 'p50 s', 'p95 s']] }, queue, { lens: state.lens });
  }
  const note = shaped.absent.length ? `<div class="legend"><span class="mute">${esc(shaped.absent.join(', '))}: no data yet</span></div>` : '';
  return panel({
    ...base,
    leg: legend(shaped.series.map((s) => [s.name, s.c])) + note,
    draw: (w) => lineChart(w, { x: shaped.weeks, run: shaped.run, h: 180, f: (v) => `${v.toFixed(1)} s`, series: shaped.series }),
    table: () => auditHookLatencyTable(shaped),
  }, queue, { lens: state.lens });
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditReliability(ctx) {
  const orca = renderAuditOrcaErrors(ctx);
  const { state, drawQueue } = ctx;
  const cache = ensureAuditMeasuresLoaded();
  if (cache.loading || !cache.data) return orca;
  const cat = renderCatalogTopic('reliability', cache.data.results || [], state, /** @type {PanelSpec[]} */ (drawQueue), {
    say: `Adapter churn, tool errors, hook latency and test health, per ${state.per}.`,
  });
  return { say: `${cat.say} ${orca.say}`, html: cat.html + orca.html };
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditOrcaErrors({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  if (!auditOrcaState.loaded && !auditOrcaState.loading) {
    auditOrcaState = { loaded: false, data: null, loading: true, error: null };
    ui.api('/api/orca-errors')
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        auditOrcaState = { loaded: true, data: /** @type {OrcaErrorsPayload} */ (await res.json()), loading: false, error: null };
      })
      .catch(() => {
        auditOrcaState = { loaded: true, data: null, loading: false, error: 'Failed to load Orca errors.' };
      })
      .finally(() => {
        onDataReady();
      });
  }

  if (!latState.fetched && !latState.loading) {
    latState = { fetched: true, data: null, loading: true, error: null };
    ui.api('/api/audit-measure?id=hook-latency-by-event')
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        latState = { fetched: true, data: await res.json(), loading: false, error: null };
      })
      .catch(() => {
        latState = { fetched: true, data: null, loading: false, error: 'Failed to load hook latency.' };
      })
      .finally(() => {
        onDataReady();
      });
  }

  if (auditOrcaState.loading || !auditOrcaState.data) {
    const msg = auditOrcaState.error || 'Reading Orca errors…';
    const pHtml = panel({
      id: 'a-errkind',
      t: 'Errors by kind',
      span: 12,
      now: 'reliability',
      help: HELP_TEXT,
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: pHtml + hookLatencyPanel(queue, state) };
  }

  const shaped = shapeAuditOrcaErrors(auditOrcaState.data, Date.now(), { per: state.per });
  if (!shaped.weeks.length) {
    const pHtml = panel({
      id: 'a-errkind',
      t: 'Errors by kind',
      span: 12,
      now: 'reliability',
      help: HELP_TEXT,
      html: '<div class="row"><span class="grow mute">No Orca dispatch errors recorded.</span></div>',
      table: () => [['period', 'count']],
    }, queue, { lens: state.lens });
    return { say: '0 Orca errors recorded.', html: pHtml + hookLatencyPanel(queue, state) };
  }

  const total = auditOrcaState.data.total ?? auditOrcaState.data.rows?.length ?? 0;
  const pHtml = panel({
    id: 'a-errkind',
    t: 'Errors by kind',
    span: 12,
    now: 'reliability',
    help: HELP_TEXT,
    leg: legend(shaped.series.map((s) => [s.name, s.c, false, ekGlyph('orca')])),
    draw: (w) => barChart(w, {
      x: shaped.weeks,
      run: shaped.run,
      series: shaped.series,
      stacked: true,
      f: F.n,
      h: 180,
    }),
    table: () => seriesTable(shaped.weeks, shaped.series, F.n),
  }, queue, { lens: state.lens });

  return {
    say: `${F.n(total)} Orca error${total === 1 ? '' : 's'} across ${shaped.weeks.length} week${shaped.weeks.length === 1 ? '' : 's'}.`,
    html: pHtml + hookLatencyPanel(queue, state),
  };
}

registerScreen('audit', 'reliability', renderAuditReliability);
