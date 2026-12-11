// Audit rules dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { shapeFindingsByKind } from '../core/audit-rules.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, buildKpiItem, renderCatalogPanel } from '../core/audit-catalog.mjs';
import { kpiStrip, panel, barChart, seriesTable, findingKindLegend, FKINDS, FKC, CLIS, F } from '../core/charts.mjs';
import { registerScreen, vsPreviousLabel } from '../core/dashboard-shell.mjs';

/** @typedef {import('../core/audit-rules.mjs').MeasureResultRow} MeasureResultRow */
/** @type {{ fetched: boolean, data: { results: MeasureResultRow[] } | null, loading: boolean, error: string | null }} */
let auditRulesState = { fetched: false, data: null, loading: false, error: null };
/** @type {string} */
let selectedCli = 'all';
/** @type {() => void} */
let onDataReady = () => {};

const CLI_OPTIONS = /** @type {const} */ ([
  ['all', 'All CLIs'],
  ...CLIS.map((c) => /** @type {const} */ ([c, c])),
]);

/**
 * Register a callback invoked when async audit-rules data finishes loading.
 *
 * @param {() => void} fn
 */
export function setAuditRulesRefresh(fn) {
  onDataReady = fn;
}

/**
 * Seed audit rules measure data (used by tests).
 *
 * @param {{ results: MeasureResultRow[] } | null} data
 */
export function setAuditRulesData(data) {
  auditRulesState = { fetched: true, data, loading: false, error: null };
}

export function resetAuditRulesData() {
  auditRulesState = { fetched: false, data: null, loading: false, error: null };
  selectedCli = 'all';
}

/** @param {string} cli */
export function setAuditRulesCli(cli) {
  selectedCli = cli === 'all' || CLIS.includes(cli) ? cli : 'all';
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditRules({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  if (!auditRulesState.fetched && !auditRulesState.loading) {
    auditRulesState = { fetched: true, data: null, loading: true, error: null };
    ui.api('/api/audit-measure?id=reviewer-findings-by-kind')
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        const json = await res.json();
        auditRulesState = { fetched: true, data: json, loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        auditRulesState = { fetched: true, data: null, loading: false, error: 'Failed to load reviewer findings.' };
        onDataReady();
      });
  }

  if (auditRulesState.loading || !auditRulesState.data) {
    const msg = auditRulesState.error || 'Computing reviewer findings by kind…';
    const kpis = kpiStrip([{ l: 'Reviewer findings per PR', v: '–' }]);
    const pHtml = panel({
      id: 'a-find',
      t: 'Reviewer findings per PR, by implementer CLI',
      span: 12,
      help: 'see the kinds of findings reviewers raise per PR, split by the CLI that wrote the code. Grain: Rollup by period.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  const shaped = shapeFindingsByKind(auditRulesState.data.results, { per: state.per });
  const { kpi } = shaped;
  const cli = selectedCli;
  const cliData = shaped.byCli[cli] || shaped.byCli.all;

  const cache = ensureAuditMeasuresLoaded();
  const extraResults = cache.data?.results || null;
  const findingsKpi = kpi.cur == null
    ? { l: 'Reviewer findings per PR', v: '–' }
    : {
        l: 'Reviewer findings per PR',
        cur: kpi.cur,
        prev: kpi.prev,
        good: /** @type {const} */ ('down'),
        f: F.n,
        sub: kpi.curWeek ? `${kpi.curWeek} · ${kpi.n ?? 0} PRs` : undefined,
      };
  const catalogKpis = extraResults
    ? AUDIT_KPIS.rules.map((d) => buildKpiItem(extraResults, d, state.per))
    : [];
  const kpis = kpiStrip([...catalogKpis, findingsKpi], extraResults ? vsPreviousLabel(state) : 'previous week');

  const cliSeg = `<span class="seg sm" role="group" aria-label="Implementer CLI">${CLI_OPTIONS.map(([k, label]) => `<button type="button" data-fcli="${k}" aria-pressed="${cli === k}">${esc(label)}</button>`).join('')}</span>`;
  const chartSeries = FKINDS.map(([k, label]) => ({ name: label, c: FKC[k], v: cliData.kinds[k] }));
  const hasPeriods = shaped.periods.length > 0;

  const findPanel = panel({
    id: 'a-find',
    t: 'Reviewer findings per PR, by implementer CLI',
    span: 12,
    tools: cliSeg,
    help: 'see the kinds of findings reviewers raise per PR, split by the CLI that wrote the code. Grain: Rollup by period.',
    leg: findingKindLegend(),
    draw: hasPeriods
      ? (w) => barChart(w, { x: shaped.periods, run: shaped.run, stacked: true, f: F.n, h: 200, series: chartSeries })
      : undefined,
    html: hasPeriods ? '' : '<div class="row"><span class="grow mute">No reviewer findings recorded yet.</span></div>',
    table: () => seriesTable(shaped.periods, chartSeries, F.n),
  }, queue, { lens: state.lens });

  const catalogPanels = extraResults
    ? AUDIT_PANELS.filter((p) => p.topic === 'rules').map((p) => renderCatalogPanel(extraResults, p, state, queue)).join('')
    : '';

  const say = kpi.cur == null
    ? 'No ended weeks of reviewer findings yet'
    : `${F.n(kpi.cur)} findings/PR in ${kpi.curWeek} (${kpi.n ?? 0} PRs)`;
  return { say, html: kpis + findPanel + catalogPanels };
}

registerScreen('audit', 'rules', renderAuditRules);
