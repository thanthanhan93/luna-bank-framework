// Live session cost dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { aggregateLiveCost } from '../core/dashboard.mjs';
import { kpiStrip, panel, barChart, hbars, scrollBox, detailTable, seriesTable, cliLegend, roleLegend, CLIS, cliC, roleC, COST_ROLES, F } from '../core/charts.mjs';
import { vsPreviousLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @typedef {import('../core/dashboard.mjs').LiveCostRow} LiveCostRow */
/** @type {{ win: 'today' | '7d' | null, data: { rows: LiveCostRow[], missing?: string[], now?: number } | null, loading: boolean, error: string | null }} */
let liveCostState = { win: null, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/**
 * Register a callback invoked when async live-cost data finishes loading.
 *
 * @param {() => void} fn
 */
export function setLiveCostRefresh(fn) {
  onDataReady = fn;
}

/**
 * Seed live cost data (used by tests).
 *
 * @param {{ rows: LiveCostRow[], missing?: string[], now?: number } | null} data
 * @param {'today' | '7d'} [win]
 */
export function setLiveCostData(data, win = 'today') {
  liveCostState = { win, data, loading: false, error: null };
}

export function resetLiveCostData() {
  liveCostState = { win: null, data: null, loading: false, error: null };
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveCost({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const win = state.win === '7d' ? '7d' : 'today';
  if (liveCostState.win !== win && !liveCostState.loading) {
    liveCostState = { win, data: null, loading: true, error: null };
    ui.api(`/api/live-cost?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        const json = await res.json();
        liveCostState = { win, data: json, loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        liveCostState = { win, data: null, loading: false, error: 'Failed to load live session cost.' };
        onDataReady();
      });
  }

  const unit = state.costUnit === 'tok' ? 'tok' : 'usd';
  const fmtVal = unit === 'usd' ? F.usd : F.tok;
  const unitSeg = `<span class="seg sm"><button type="button" data-cu="usd" aria-pressed="${unit === 'usd'}">USD</button><button type="button" data-cu="tok" aria-pressed="${unit === 'tok'}">tokens</button></span>`;

  if (liveCostState.loading || !liveCostState.data) {
    const msg = liveCostState.error || 'Reading live session transcripts…';
    const kpis = kpiStrip([
      { l: 'Burn rate', v: '–' },
      { l: win === '7d' ? 'Cost (7 days)' : 'Cost today', v: '–' },
      { l: win === '7d' ? 'Tokens (7 days)' : 'Tokens today', v: '–' },
      { l: 'Active sessions', v: '–' },
    ]);
    const pHtml = panel({
      id: 'live-cost-status',
      t: 'Live session cost',
      span: 12,
      help: 'track live session spend and tokens across claude, opencode and agy. Grain: Rollup by window.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  const agg = aggregateLiveCost(liveCostState.data, win, unit);
  const winLabel = win === '7d' ? '7 days' : 'today';
  const missingRouter = (liveCostState.data.missing || []).includes('router-db');

  const kpis = kpiStrip([
    {
      l: 'Burn rate',
      v: agg.burnRate == null ? '–' : (agg.runningCount > 0 ? `${fmtVal(agg.burnRate)}/h` : fmtVal(0) + '/h'),
      sub: `${agg.runningCount} running`,
    },
    {
      l: win === '7d' ? 'Cost (7 days)' : 'Cost today',
      cur: agg.totalUsd,
      prev: null,
      f: F.usd,
      sub: missingRouter ? 'partial (no router DB)' : `${agg.sessionCount} sessions`,
    },
    {
      l: win === '7d' ? 'Tokens (7 days)' : 'Tokens today',
      cur: agg.totalTokens,
      prev: null,
      f: F.tok,
      sub: `${F.tok(agg.totalIn)} in · ${F.tok(agg.totalCacheRead)} cache`,
    },
    {
      l: 'Active sessions',
      cur: agg.runningCount,
      prev: null,
      f: F.n,
      sub: `${agg.sessionCount} in ${winLabel}`,
    },
  ], vsPreviousLabel(state));

  const burnPanel = panel({
    id: 'live-burn',
    t: win === '7d' ? `Daily spend (${unit === 'usd' ? 'USD' : 'tokens'})` : `Hourly spend (${unit === 'usd' ? 'USD' : 'tokens'})`,
    span: 8,
    tools: unitSeg,
    help: 'spot a runaway session early; the running period is drawn hollow and dashed and never graded. Grain: Rollup by window.',
    draw: (w) => barChart(w, {
      x: agg.series.labels,
      run: agg.series.run,
      f: fmtVal,
      h: 180,
      series: [{ name: unit === 'usd' ? 'USD' : 'tokens', c: 'var(--seq-3)', v: agg.series.values }],
    }),
    table: () => seriesTable(agg.series.labels, [{ name: unit === 'usd' ? 'USD' : 'tokens', v: agg.series.values }], fmtVal),
  }, queue, { lens: state.lens });

  const cliPanel = panel({
    id: 'live-by-cli',
    t: 'Cost by CLI',
    span: 4,
    tools: unitSeg,
    help: 'compare spend across claude, opencode and agy using fixed CLI colours. Grain: Rollup by window.',
    leg: cliLegend(),
    draw: (w) => barChart(w, {
      x: [...CLIS],
      f: fmtVal,
      h: 180,
      stacked: true,
      series: CLIS.map((cli, idx) => ({
        name: cli,
        c: cliC(cli),
        v: CLIS.map((_, j) => (idx === j ? (unit === 'usd' ? agg.byCli[cli].usd : agg.byCli[cli].tokens) : 0)),
      })),
    }),
    table: () => [
      ['CLI', 'Sessions', 'Tokens', 'USD'],
      ...CLIS.map((cli) => [cli, F.n(agg.byCli[cli].sessions), F.tok(agg.byCli[cli].tokens), F.usd(agg.byCli[cli].usd)]),
    ],
  }, queue, { lens: state.lens });

  const taskPanel = panel({
    id: 'live-cost-per-task',
    t: 'Cost per task, by role',
    span: 12,
    tools: unitSeg,
    help: 'see which task costs money and whether it goes to lead, implementer, reviewer, researcher, curate, user (the owner session) or other; the dispatcher is excluded; the owner session shows as user so no spend is hidden. Grain: Rollup by window.',
    leg: roleLegend(COST_ROLES),
    html: scrollBox(
      [['Item', 'width:180px;flex:none'], ['Cost by role', 'flex:1'], [unit === 'usd' ? 'USD' : 'Tokens', 'width:70px;text-align:right']],
      hbars(agg.costPerTask.map((t) => ({
        l: t.item,
        v: t.total,
        segs: COST_ROLES.map((r) => ({ name: r, v: t.byRole[r], c: roleC(r) })),
        tip: `${t.item}: ${fmtVal(t.total)} (${COST_ROLES.map((r) => `${r} ${fmtVal(t.byRole[r])}`).join(', ')})`,
      })), { f: fmtVal, lw: 180, vw: 70, mono: true }),
    ),
    table: () => [
      ['Item', ...COST_ROLES.map((r) => r[0].toUpperCase() + r.slice(1)), 'Total'],
      ...agg.costPerTask.map((t) => [t.item, ...COST_ROLES.map((r) => fmtVal(t.byRole[r])), fmtVal(t.total)]),
    ],
  }, queue, { lens: state.lens });

  const irTable = detailTable(
    `Item × role breakdown (${agg.itemRoleRows.length})`,
    [
      ['Item', 'Role', 'CLI', 'Sessions', 'Tokens', 'USD', 'Status'],
      ...agg.itemRoleRows.map((r) => [
        r.item,
        r.role,
        [...r.clis].join(', '),
        F.n(r.sessions),
        F.tok(r.tokens),
        F.usd(r.usd),
        r.running ? 'running' : 'idle',
      ]),
    ],
  );

  const say = `${agg.runningCount} running · ${F.usd(agg.totalUsd)} (${F.tok(agg.totalTokens)} tokens) in ${winLabel}`;
  return { say, html: kpis + burnPanel + cliPanel + taskPanel + irTable };
}

registerScreen('live', 'cost', renderLiveCost);
