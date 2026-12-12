// Declarative audit panel catalog and generic renderer for Overview, Tasks, and upcoming Audit topics. Used by: bin/feature/ui/views/audit-overview.mjs, bin/feature/ui/views/audit-tasks.mjs.
import { esc } from './api.mjs';
import {
  CLIS, ROLES, MODELS, ACTC, cliC, roleC, modelC, kpiStrip, panel, lineChart, barChart, segBars, seriesTable, legend, cliLegend, roleLegend, modelLegend, fmtU,
} from "./charts.mjs";
import { vsPreviousLabel } from "./dashboard-shell.mjs";
import { extractSeries, computeKpi } from "./audit-data.mjs";
import { periodKind } from "../../../entity/period.mjs";
import { TEST_KINDS, TEST_KIND_LABELS } from "../../../entity/test-kind.mjs";
import {
  aggregateSuffixSeries, groupSeriesBySuffix, shapeGuardFires, extractBandSeries,
  shapeRuleSkillStock, classifyCli, classifyRole, classifyModel,
} from "./audit-shaping.mjs";
import { AUDIT_KPIS, REPORT_CARD_MEASURES, collectorGap } from "./audit-catalog-kpis.mjs";
import { AUDIT_PANELS } from "./audit-catalog-panels.mjs";
import { renderTokenMixPanel, renderCostDistributionPanel } from "./audit-catalog-token-panels.mjs";
import { shapeUnitWeeks, drawUnitWeeks, OTHER_ROLE } from "./audit-unit-weeks.mjs";
import { renderItemBarsPanel, renderKindBandsPanel } from "./audit-catalog-items.mjs";

export { AUDIT_KPIS, REPORT_CARD_MEASURES, AUDIT_PANELS, collectorGap };

/** @typedef {import("./audit-catalog-kpis.mjs").AuditKpiDef} AuditKpiDef */
/** @typedef {import("./audit-catalog-panels.mjs").AuditPanelDef} AuditPanelDef */

/** @param {string} suffix @param {import('./audit-data.mjs').MeasureRow} row @param {string | undefined} unit */
function matchesIdleUnit(suffix, row, unit) {
  if (unit === 'usd') return suffix.endsWith('.rewrite-usd') && (!row.unit || row.unit === 'usd');
  if (unit === 'm') return suffix.endsWith('.idle-minutes') && (!row.unit || row.unit === 'minutes');
  return true;
}

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {{ measureId: string, suffix?: string, metricSuffix?: string, merge?: import('./audit-data.mjs').Agg, aggMode?: string, unit?: string }} def
 * @param {'day' | 'week' | 'month'} per
 */
export function extractMeasureSeries(results, def, per) {
  const metricFilter = def.metricSuffix ? (/** @type {string} */ s) => s.endsWith(`.${def.metricSuffix}`) : undefined;
  if (def.aggMode === 'sum-suffix' && def.measureId === 'reviewer-findings-by-kind') {
    return aggregateSuffixSeries(results, def.measureId, { per, merge: 'sum', filter: (s) => !s.startsWith('cli.') });
  }
  if (def.aggMode === 'sum-suffix' && def.measureId === 'idle-time-and-cache-rewrite-by-role') {
    return aggregateSuffixSeries(results, def.measureId, { per, merge: 'sum', filter: (s, r) => matchesIdleUnit(s, r, def.unit) });
  }
  if (def.aggMode === 'sum-suffix') return aggregateSuffixSeries(results, def.measureId, { per, merge: 'sum', filter: metricFilter });
  if (def.aggMode === 'mean-suffix') return aggregateSuffixSeries(results, def.measureId, { per, merge: def.merge, filter: metricFilter });
  if (def.aggMode === 'max-suffix') return aggregateSuffixSeries(results, def.measureId, { per, merge: 'max', filter: metricFilter });
  if (def.aggMode === 'stock-total') {
    const s = shapeRuleSkillStock(results, { per });
    const values = s.periods.map((_, i) => {
      const r = s.ruleTokens[i];
      const k = s.skillTokens[i];
      return r == null && k == null ? null : (r ?? 0) + (k ?? 0);
    });
    return {
      kind: /** @type {'day' | 'week' | 'month'} */ (per === 'month' ? 'month' : s.periods.length && periodKind(s.periods[0]) === 'day' ? 'day' : 'week'),
      periods: s.periods,
      run: s.run,
      values,
      counts: values.map(() => null),
      unit: 'tok',
      missingFields: [],
      allMissing: s.allMissing,
      storedWeekly: s.storedWeekly,
      isNonPeriod: false,
    };
  }
  if (def.aggMode === 'violations') {
    return aggregateSuffixSeries(results, def.measureId, {
      per,
      merge: 'sum',
      filter: (s, r) => !s.startsWith('checked.') && (r.unit === 'violations' || !s.startsWith('precision.')),
    });
  }
  if (def.aggMode === 'reliable-violations') {
    return aggregateSuffixSeries(results, def.measureId, {
      per,
      merge: 'sum',
      filter: (s, r) => !s.startsWith('checked.') && !s.startsWith('precision.') && /** @type {{ covers?: { reportCard?: boolean } }} */ (r).covers?.reportCard === true,
    });
  }
  if (def.aggMode === 'guard-fires') return shapeGuardFires(results, def.measureId, { per });
  return extractSeries(results, def.measureId, { per, suffix: def.suffix });
}

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {AuditKpiDef} def
 * @param {'day' | 'week' | 'month'} per
 * @returns {import('./charts.mjs').KpiItem}
 */
export function buildKpiItem(results, def, per) {
  const series = extractMeasureSeries(results, def, per);
  const kpi = computeKpi(series);
  /** @param {number} v */
  const f = (v) => fmtU(def.unit, v);
  const itemGap = series.allMissing || !series.periods.length ? collectorGap(def.measureId) : undefined;
  if (itemGap) return { l: def.label, v: '–', gap: itemGap };
  if (series.allMissing || (!series.periods.length && def.gap)) return { l: def.label, v: '–', gap: def.gap || 'collector' };
  if (kpi.cur == null) return { l: def.label, v: '–' };
  if (def.nograde || kpi.isNonPeriod) {
    return { l: def.label, v: f(kpi.cur), sub: kpi.isNonPeriod ? 'window' : (kpi.curPeriod || undefined) };
  }
  return {
    l: def.label,
    cur: kpi.cur,
    prev: kpi.prev,
    good: def.good,
    f,
    sub: kpi.curPeriod || undefined,
  };
}

/** @param {string} k */
const testKindC = (k) => `var(--tk-${k})`;
const PROJ_COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c-other)'];

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {AuditPanelDef} def
 * @param {import('./dashboard-shell.mjs').DashShellState} state
 * @param {import('./charts.mjs').PanelSpec[]} drawQueue
 * @returns {string}
 */
function renderBandMinisPanel(results, def, state, drawQueue) {
  const rolePanels = shapeUnitWeeks(results, def.measureId)
    .map((mini) => ({ mini, has: mini.clis.length > 0 }))
    .filter((r) => r.has || r.mini.role !== OTHER_ROLE)
    .map((r) => {
      const vid = `um-${r.mini.role}`;
      if (r.has) drawQueue.push({ id: vid, t: r.mini.role, help: '', draw: (w) => drawUnitWeeks(w, r.mini) });
      return { ...r, vid };
    });

  const anyData = rolePanels.some((r) => r.has);
  const bodyHtml = anyData
    ? `<div class="minis" style="display:grid;gap:14px;grid-template-columns:repeat(3,minmax(0,1fr))">${rolePanels.map((r) => `<div class="mini"><h4><i class="cliDot" style="background:${roleC(r.mini.role)}"></i> ${esc(r.mini.role)}</h4><div data-v="${esc(r.vid)}">${r.has ? '' : '<span class="mute">No data yet.</span>'}</div></div>`).join('')}</div>`
    : '<div class="row"><span class="grow mute">No recorded weeks yet.</span></div>';

  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    now: def.now,
    leg: anyData ? cliLegend() + '<span class="mute">bar = p50 (dot) to p95 per week · faded dashed = fewer than 5 units · dashed outline = running week</span>' : undefined,
    html: bodyHtml,
    table: anyData
      ? () => [
          ['role', 'cli', 'week', 'p50 min', 'p95 min', 'n'],
          ...rolePanels.flatMap((r) => r.mini.clis.flatMap((c) => c.points.flatMap((p) => (p ? [[r.mini.role === 'other' ? `other (${p.orig})` : r.mini.role, c.cli, p.week, p.p50.toFixed(1), p.p95.toFixed(1), p.low ? `${p.n} (low)` : String(p.n)], ...p.foldedRows.map((f) => [f.role, f.cli, f.week, f.p50.toFixed(1), f.p95.toFixed(1), f.n < 5 ? `${f.n} (low)` : String(f.n)])] : [])))),
        ]
      : undefined,
  }, drawQueue, { lens: state.lens });
}

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {AuditPanelDef} def
 * @param {import('./dashboard-shell.mjs').DashShellState} state
 * @param {import('./charts.mjs').PanelSpec[]} drawQueue
 * @returns {string}
 */
function renderGuardsStackedPanel(results, def, state, drawQueue) {
  const per = state.per;
  const blk = shapeGuardFires(results, def.measureId, { per });
  const inj = shapeGuardFires(results, def.extraMeasureId || 'guard-inject-fires-per-session', { per });
  const periods = blk.periods.length >= inj.periods.length ? blk.periods : inj.periods;
  const run = blk.periods.length >= inj.periods.length ? blk.run : inj.run;
  const align = (/** @type {import('./audit-data.mjs').ShapedSeries} */ s) => periods.map((p) => {
    const i = s.periods.indexOf(p);
    return i >= 0 ? s.values[i] : null;
  });
  const series = [
    { name: 'block', c: ACTC.block, v: align(blk) },
    { name: 'inject', c: ACTC.inject, v: align(inj) },
  ];
  const hasData = periods.length > 0;
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    now: def.now,
    leg: legend([['block', ACTC.block], ['inject', ACTC.inject]]),
    draw: hasData ? (w) => segBars(w, { x: periods, run, f: (v) => v.toFixed(2), h: 170, series }) : undefined,
    html: hasData ? '' : '<div class="row"><span class="grow mute">No recorded periods yet.</span></div>',
    table: hasData ? () => seriesTable(periods, series, (v) => v.toFixed(2)) : undefined,
  }, drawQueue, { lens: state.lens });
}

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {AuditPanelDef} def
 * @param {import('./dashboard-shell.mjs').DashShellState} state
 * @param {import('./charts.mjs').PanelSpec[]} drawQueue
 * @returns {string}
 */
export function renderCatalogPanel(results, def, state, drawQueue) {
  if (def.form === 'band-minis') return renderBandMinisPanel(results, def, state, drawQueue);
  if (def.form === 'guards-stacked') return renderGuardsStackedPanel(results, def, state, drawQueue);
  if (def.form === 'token-mix') return renderTokenMixPanel(results, def, state, drawQueue);
  if (def.form === 'cost-distribution') return renderCostDistributionPanel(results, def, state, drawQueue);
  if (def.form === 'item-bars') return renderItemBarsPanel(results, def, state, drawQueue);
  if (def.form === 'kind-bands') return renderKindBandsPanel(results, def, state, drawQueue);

  const per = state.per;
  /** @param {number} v */
  const f = (v) => fmtU(def.unit, v);

  /** @type {Array<{ name: string, c: string, v: Array<number | null>, hi?: Array<number | null> }>} */
  let chartSeries = [];
  /** @type {string[]} */
  let periods = [];
  /** @type {boolean[]} */
  let run = [];
  let allMissing = false;
  let storedWeekly = false;
  let isNonPeriod = false;
  let legHtml = /** @type {string | undefined} */ (undefined);

  if (def.aggMode === 'max-suffix' || def.aggMode === 'sum-suffix' || def.aggMode === 'mean-suffix') {
    const shaped = extractMeasureSeries(results, def, per);
    periods = shaped.periods;
    run = shaped.run;
    allMissing = shaped.allMissing;
    storedWeekly = shaped.storedWeekly;
    isNonPeriod = shaped.isNonPeriod;
    chartSeries = [{ name: def.title, c: allMissing ? 'var(--ghost)' : 'var(--seq-3)', v: shaped.values }];
  } else if (def.form === 'band') {
    const shaped = extractBandSeries(results, def.measureId, (s) => {
      const dot = s.lastIndexOf('.');
      if (dot < 0) return null;
      const stat = s.slice(dot + 1);
      if (stat !== 'p50' && stat !== 'p95') return null;
      return { group: s.slice(0, dot), stat };
    }, { per });
    periods = shaped.periods;
    run = shaped.run;
    storedWeekly = shaped.storedWeekly;
    const keys = [...shaped.bands.keys()];
    chartSeries = keys.map((k, idx) => {
      const b = shaped.bands.get(k);
      return { name: k, c: `var(--c${(idx % 7) + 1})`, v: b?.p50 || [], hi: b?.p95 || [] };
    });
  } else if (def.series?.length) {
    const shapedList = def.series.map((s) => ({
      spec: s,
      shaped: extractSeries(results, def.measureId, { per, suffix: s.suffix }),
    }));
    const base = shapedList.find((x) => x.shaped.periods.length > 0)?.shaped || shapedList[0].shaped;
    periods = base.periods;
    run = base.run;
    allMissing = shapedList.every((x) => x.shaped.allMissing);
    storedWeekly = shapedList.some((x) => x.shaped.storedWeekly);
    isNonPeriod = shapedList.every((x) => x.shaped.isNonPeriod);
    chartSeries = shapedList.map((x) => ({
      name: x.spec.label,
      c: x.spec.color || 'var(--seq-3)',
      v: periods.map((p) => {
        const idx = x.shaped.periods.indexOf(p);
        return idx >= 0 ? x.shaped.values[idx] : null;
      }),
    }));
  } else if (def.split === 'cli') {
    const grouped = groupSeriesBySuffix(results, def.measureId, (s) => {
      const c = classifyCli(s);
      return c === 'other' ? null : c;
    }, { per, merge: def.merge, keys: CLIS });
    periods = grouped.periods;
    run = grouped.run;
    allMissing = grouped.allMissing;
    storedWeekly = grouped.storedWeekly;
    chartSeries = CLIS.filter((c) => grouped.groups.has(c)).map((c) => ({
      name: c,
      c: cliC(c),
      v: grouped.groups.get(c) || [],
    }));
    if (chartSeries.length > 1) legHtml = cliLegend();
  } else if (def.split === 'role' || def.split === 'cli-role') {
    const keys = [...ROLES, 'other'];
    const grouped = groupSeriesBySuffix(results, def.measureId, (s, r) => {
      if (def.filterMode === 'violations' && (s.startsWith('checked.') || r.unit !== 'violations')) return null;
      if (def.metricSuffix && !s.endsWith(`.${def.metricSuffix}`)) return null;
      if (def.measureId === 'idle-time-and-cache-rewrite-by-role' && !matchesIdleUnit(s, r, def.unit)) return null;
      if (def.split === 'cli-role') {
        if (s.startsWith('coverage.') || s.startsWith('item.')) return null;
        const parts = s.split('.');
        return parts.length >= 2 ? classifyRole(parts[1]) : null;
      }
      const first = s.split('.')[0];
      return classifyRole(first);
    }, { per, merge: def.merge, keys });
    periods = grouped.periods;
    run = grouped.run;
    allMissing = grouped.allMissing;
    storedWeekly = grouped.storedWeekly;
    chartSeries = keys.filter((k) => grouped.groups.has(k)).map((k) => ({
      name: k,
      c: roleC(k),
      v: grouped.groups.get(k) || [],
    }));
    if (chartSeries.length > 1) legHtml = roleLegend(keys.filter((k) => grouped.groups.has(k)));
  } else if (def.split === 'model') {
    const keys = [...MODELS, 'other'];
    const grouped = groupSeriesBySuffix(results, def.measureId, (s) => classifyModel(s), { per, merge: def.merge, keys });
    periods = grouped.periods;
    run = grouped.run;
    allMissing = grouped.allMissing;
    storedWeekly = grouped.storedWeekly;
    chartSeries = keys.filter((k) => grouped.groups.has(k)).map((k) => ({
      name: k,
      c: modelC(k),
      v: grouped.groups.get(k) || [],
    }));
    if (chartSeries.length > 1) legHtml = grouped.groups.has('other') ? legend(chartSeries.map((s) => [s.name, s.c])) : modelLegend();
  } else if (def.split === 'test-kind') {
    const grouped = groupSeriesBySuffix(results, def.measureId, (s) => (s.startsWith('kind.') ? s.slice(5) : null), { per, merge: def.merge, keys: TEST_KINDS });
    periods = grouped.periods;
    run = grouped.run;
    allMissing = grouped.allMissing;
    storedWeekly = grouped.storedWeekly;
    chartSeries = TEST_KINDS.filter((k) => grouped.groups.has(k)).map((k) => ({
      name: TEST_KIND_LABELS[k],
      c: testKindC(k),
      v: grouped.groups.get(k) || [],
    }));
    if (chartSeries.length > 1) legHtml = legend(TEST_KINDS.map((k) => [TEST_KIND_LABELS[k], testKindC(k)]));
  } else if (def.split === 'project') {
    const totals = /** @type {Map<string, number>} */ (new Map());
    const prefix = `${def.measureId}.`;
    for (const r of results || []) {
      if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(prefix) || r.value == null) continue;
      const proj = r.id.slice(prefix.length);
      totals.set(proj, (totals.get(proj) || 0) + Number(r.value));
    }
    const top3 = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => p);
    const keys = [...top3, 'other'];
    const grouped = groupSeriesBySuffix(results, def.measureId, (s) => (top3.includes(s) ? s : 'other'), { per, merge: def.merge, keys });
    periods = grouped.periods;
    run = grouped.run;
    allMissing = grouped.allMissing;
    storedWeekly = grouped.storedWeekly;
    chartSeries = keys.filter((k) => grouped.groups.has(k)).map((k, idx) => ({
      name: k,
      c: k === 'other' ? 'var(--c-other)' : PROJ_COLORS[idx] || 'var(--c-other)',
      v: grouped.groups.get(k) || [],
    }));
  } else if (def.filterMode === 'precision') {
    const shaped = aggregateSuffixSeries(results, def.measureId, { per, merge: 'mean', filter: (s) => s.startsWith('precision.') });
    periods = shaped.periods;
    run = shaped.run;
    allMissing = shaped.allMissing;
    storedWeekly = shaped.storedWeekly;
    chartSeries = periods.length ? [{ name: def.title, c: 'var(--seq-3)', v: shaped.values }] : [];
  } else if (def.measureId === 'session-cost-usd-per-week' || def.measureId === 'sessions-per-week') {
    const shaped = aggregateSuffixSeries(results, def.measureId, { per, merge: def.merge });
    periods = shaped.periods;
    run = shaped.run;
    allMissing = shaped.allMissing;
    storedWeekly = shaped.storedWeekly;
    chartSeries = periods.length ? [{ name: def.title, c: 'var(--seq-3)', v: shaped.values }] : [];
  }

  if (!chartSeries.length && def.filterMode !== 'precision') {
    const shaped = extractSeries(results, def.measureId, { per });
    periods = shaped.periods;
    run = shaped.run;
    allMissing = shaped.allMissing;
    storedWeekly = shaped.storedWeekly;
    isNonPeriod = shaped.isNonPeriod;
    chartSeries = [{ name: def.title, c: allMissing ? 'var(--ghost)' : 'var(--seq-3)', v: shaped.values }];
  }

  const itemGap = (allMissing || !periods.length) && !isNonPeriod ? collectorGap(def.measureId) : undefined;
  const missingData = allMissing || (!periods.length && !isNonPeriod && Boolean(def.gap)) || Boolean(itemGap);
  const gap = missingData ? (itemGap || def.gap || 'collector') : undefined;
  const tools = storedWeekly
    ? '<span class="gap" data-tip="Stored weekly; daily view shows weekly values.">stored weekly</span>'
    : undefined;
  const hasData = periods.length > 0 && !allMissing && !isNonPeriod;
  const nonPeriodVal = isNonPeriod ? chartSeries[0]?.v[0] : null;

  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    gap,
    tools,
    now: def.now,
    leg: legHtml || (chartSeries.length > 1 ? legend(chartSeries.map((s) => [s.name, s.c])) : undefined),
    draw: hasData
      ? (w) => (def.form === 'bar' || def.form === 'stacked-bar'
          ? barChart(w, { x: periods, series: chartSeries, f, run, stacked: def.form === 'stacked-bar', h: 170 })
          : lineChart(w, { x: periods, series: chartSeries, f, run, h: 170, cap: def.cap }))
      : undefined,
    html: hasData
      ? ''
      : isNonPeriod && nonPeriodVal != null
        ? `<div class="row"><span class="kv" style="font-size:22px;font-weight:700">${esc(f(nonPeriodVal))}</span><span class="mute">current rolling window</span></div>`
        : `<div class="row"><span class="grow mute">${missingData ? 'Collector needed for this measure.' : 'No recorded periods yet.'}</span></div>`,
    table: periods.length ? () => seriesTable(periods, chartSeries, f) : undefined,
  }, drawQueue, { lens: state.lens });
}

/**
 * @param {string} topic
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {import('./dashboard-shell.mjs').DashShellState} state
 * @param {import('./charts.mjs').PanelSpec[]} drawQueue
 * @param {{ say?: string }} [opts]
 * @returns {{ say: string, html: string }}
 */
export function renderCatalogTopic(topic, results, state, drawQueue, opts = {}) {
  const kpiDefs = AUDIT_KPIS[topic] || [];
  const kpis = kpiDefs.length
    ? kpiStrip(kpiDefs.map((d) => buildKpiItem(results, d, state.per)), vsPreviousLabel(state))
    : '';
  const panels = AUDIT_PANELS.filter((p) => p.topic === topic && p.form !== 'custom')
    .map((p) => renderCatalogPanel(results, p, state, drawQueue))
    .join('');
  return {
    say: opts.say || `${topic} audit summary.`,
    html: kpis + panels,
  };
}

export { segBars };
