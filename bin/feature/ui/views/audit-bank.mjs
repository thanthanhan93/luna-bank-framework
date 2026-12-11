// Audit bank dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded } from '../core/audit-cache.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, buildKpiItem, renderCatalogPanel } from '../core/audit-catalog.mjs';
import {
  shapeSessionStartComposition,
  shapeRuleSkillStock,
  shapeCleanupBatches,
  shapeCleanupActions,
  shapeNeverLoadedSkills,
  shapeUnreadNotes90d,
} from '../core/audit-shaping.mjs';
import {
  F, kpiStrip, panel, barChart, segBars, legend, seriesTable, tableHTML, groupHeader, layerC,
} from '../core/charts.mjs';
import { vsPreviousLabel, periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @param {string} id */
const panelDef = (id) => /** @type {import('../core/audit-catalog-panels.mjs').AuditPanelDef} */ (AUDIT_PANELS.find((p) => p.id === id));

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderStartCompositionPanel(results, state, queue) {
  const def = panelDef('a-ssc');
  const shaped = shapeSessionStartComposition(results, { per: state.per });
  const series = [
    { name: 'rules', c: layerC('rule'), v: shaped.rules },
    { name: 'index (knowledge)', c: layerC('knowledge'), v: shaped.index },
    { name: 'skills', c: layerC('skill'), v: shaped.skills },
  ];
  const has = shaped.periods.length > 0 && !shaped.allMissing;
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    leg: legend(series.map((s) => [s.name, s.c])),
    tools: shaped.storedWeekly ? '<span class="gap" data-tip="Stored weekly; daily view shows weekly values.">stored weekly</span>' : undefined,
    draw: has ? (w) => barChart(w, { x: shaped.periods, run: shaped.run, stacked: true, f: F.n, h: 180, series }) : undefined,
    html: has ? '' : '<div class="row"><span class="grow mute">No recorded periods yet.</span></div>',
    table: has ? () => seriesTable(shaped.periods, series, F.n) : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderStockPanel(results, state, queue) {
  const def = panelDef('a-stock');
  const shaped = shapeRuleSkillStock(results, { per: state.per });
  const series = [
    { name: 'Rule', c: layerC('rule'), v: shaped.ruleTokens },
    { name: 'Skill', c: layerC('skill'), v: shaped.skillTokens },
  ];
  const has = shaped.periods.length > 0 && !shaped.allMissing;
  const scopeHtml = shaped.scopeRows.length
    ? tableHTML([['scope', 'Rules', 'Skills', 'tokens'], ...shaped.scopeRows.slice(0, 6).map((r) => [r.scope, r.rules, r.skills, F.tok(r.tokens)])])
    : '';
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    leg: legend(series.map((s) => [s.name, s.c])),
    html: has
      ? `<div data-v="a-stock-c"></div>${scopeHtml ? `<div style="margin-top:8px">${scopeHtml}</div>` : ''}`
      : '<div class="row"><span class="grow mute">No stock snapshots yet.</span></div>',
    draw: has
      ? (() => {
          queue.push({
            id: 'a-stock-c',
            t: def.title,
            help: '',
            draw: (w) => segBars(w, { x: shaped.periods, run: shaped.run, h: 170, f: F.tok, series }),
          });
          return undefined;
        })()
      : undefined,
    table: has ? () => seriesTable(shaped.periods, series, F.tok) : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderCleanupPanels(results, state, queue) {
  const defB = panelDef('a-cleanup');
  const batches = shapeCleanupBatches(results).batches;
  const hasB = batches.length > 0;
  const batchHtml = panel({
    id: defB.id,
    t: defB.title,
    span: defB.span,
    help: defB.help,
    now: defB.now,
    draw: hasB
      ? (w) => barChart(w, { x: batches.map((b) => b.label), series: [{ name: 'tokens saved', c: layerC('rule'), v: batches.map((b) => b.tokens) }], f: F.tok, h: 170 })
      : undefined,
    html: hasB ? '' : '<div class="row"><span class="grow mute">No cleanup batches recorded yet.</span></div>',
    table: hasB ? () => [['batch', 'tokens saved'], ...batches.map((b) => [b.label, F.tok(b.tokens)])] : undefined,
  }, queue, { lens: state.lens });

  const defA = panelDef('a-cleanact');
  const acts = shapeCleanupActions(results, { per: state.per });
  const hasA = acts.periods.length > 0 && acts.kinds.length > 0;
  const colors = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];
  const actSeries = acts.kinds.map((k, i) => ({ name: k.kind, c: colors[i % colors.length], v: k.counts }));
  const actHtml = panel({
    id: defA.id,
    t: defA.title,
    span: defA.span,
    help: defA.help,
    leg: hasA ? legend(actSeries.map((s) => [s.name, s.c])) : undefined,
    draw: hasA ? (w) => barChart(w, { x: acts.periods, run: acts.run, stacked: true, f: F.n, h: 170, series: actSeries }) : undefined,
    html: hasA ? '' : '<div class="row"><span class="grow mute">No cleanup actions recorded yet.</span></div>',
    table: hasA ? () => seriesTable(acts.periods, actSeries, F.n) : undefined,
  }, queue, { lens: state.lens });

  return batchHtml + actHtml;
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderNeverLoadedPanel(results, state, queue) {
  const skills = shapeNeverLoadedSkills(results);
  return panel({
    id: 'a-never',
    t: `Skills never loaded (${skills.length})`,
    span: 6,
    help: 'find skills no session ever loaded; candidates to demote, merge or delete.',
    html: skills.length
      ? `<div class="pills">${skills.map((n) => `<span class="pill" data-tip="${esc(n + ': 0 loads recorded')}">${esc(n)}</span>`).join('')}</div>`
      : '<div class="row"><span class="grow mute">All tracked skills have been loaded at least once.</span></div>',
    table: skills.length ? () => [['skill'], ...skills.map((n) => [n])] : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderUnreadNotesPanel(results, state, queue) {
  const def = panelDef('a-unread');
  const { unread, total, read } = shapeUnreadNotes90d(results);
  const dotCount = Math.min(total, 300);
  const unreadDots = total > 0 ? Math.round((unread / total) * dotCount) : 0;
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    html: total > 0
      ? `<div class="unitdots" data-tip="${unread} of ${total} active notes have no read in 90 days">${Array.from({ length: dotCount }, (_, i) => `<i class="ud" style="background:${i < unreadDots ? layerC('knowledge') : 'var(--grid)'}"></i>`).join('')}</div>${legend([[`never read (${unread})`, layerC('knowledge')], [`read (${read})`, 'var(--grid)']])}`
      : '<div class="row"><span class="grow mute">No active knowledge notes found.</span></div>',
    table: total > 0 ? () => [['status', 'notes'], ['never read (90d)', unread], ['read', read], ['total active', total]] : undefined,
  }, queue, { lens: state.lens });
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditBank({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const cache = ensureAuditMeasuresLoaded();

  if (cache.loading || !cache.data) {
    const msg = cache.error || 'Computing bank audit measures…';
    const kpis = kpiStrip([{ l: 'Session-start context', v: '–' }, { l: 'Orchestrate prompt size', v: '–' }]);
    const pHtml = panel({
      id: 'a-ssc',
      t: 'Bank part of session-start context, by part',
      span: 12,
      help: 'see which part of the always-loaded context grows.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  const results = cache.data.results || [];
  const kpis = kpiStrip(
    (AUDIT_KPIS.bank || []).map((d) => buildKpiItem(results, d, state.per)),
    vsPreviousLabel(state),
  );

  const html = [
    kpis,
    groupHeader('Session-start context', 'what every session loads before it starts'),
    renderStartCompositionPanel(results, state, queue),
    renderCatalogPanel(results, panelDef('a-ssmax'), state, queue),
    groupHeader('Stock and cleanup', 'rules and skills on disk, what was added and what cleanup removed'),
    renderStockPanel(results, state, queue),
    renderCleanupPanels(results, state, queue),
    renderCatalogPanel(results, panelDef('a-addrem'), state, queue),
    groupHeader('Use', 'is what the bank holds actually read'),
    renderCatalogPanel(results, panelDef('a-reads'), state, queue),
    renderCatalogPanel(results, panelDef('a-zero'), state, queue),
    renderCatalogPanel(results, panelDef('a-skillmiss'), state, queue),
    renderCatalogPanel(results, panelDef('a-searchcalls'), state, queue),
    renderCatalogPanel(results, panelDef('a-notes-created'), state, queue),
    renderCatalogPanel(results, panelDef('a-notes-invalidated'), state, queue),
    renderNeverLoadedPanel(results, state, queue),
    renderUnreadNotesPanel(results, state, queue),
  ].join('');

  return {
    say: `Context size, stock and cleanup, and whether the bank gets used, per ${periodLabel(state.per)}.`,
    html,
  };
}

registerScreen('audit', 'bank', renderAuditBank);
