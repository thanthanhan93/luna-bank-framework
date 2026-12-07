// Declarative audit panel catalog and generic renderer for Overview, Tasks, and upcoming Audit topics. Used by: bin/feature/ui/views/audit-overview.mjs, bin/feature/ui/views/audit-tasks.mjs.
import { esc } from './api.mjs';
import {
  CLIS, cliC, kpiStrip, panel, lineChart, barChart, segBars, seriesTable, legend, fmtU,
} from './charts.mjs';
import { vsPreviousLabel } from './dashboard-shell.mjs';
import { extractSeries, computeKpi } from './audit-data.mjs';

/**
 * Kept measure ids belonging to U2-U4 topics (removed as each unit adds rows to AUDIT_PANELS).
 * @type {ReadonlyArray<string>}
 */
export const PENDING_TOPICS = [
  // Workers (6)
  'sessions-per-week',
  'sessions-per-cli-role-week',
  'silent-exits-by-role',
  'unit-minutes-by-role',
  'compactions-by-role',
  'idle-time-and-cache-rewrite-by-role',
  // Cost (9)
  'session-cost-usd-per-week',
  'cost-per-merged-pr',
  'cost-by-cli',
  'cost-by-model',
  'role-model-cost-week',
  'cost-by-project',
  'session-cache-hit-share',
  'subagent-cost-share',
  'orchestrate-usd-per-run',
  // Rules (3; reviewer-findings-by-kind is in audit-rules.mjs)
  'role-invariants',
  'guard-block-fires-per-session',
  'guard-inject-fires-per-session',
  // Reliability (6)
  'tool-errors-per-session',
  'role-map-misses-per-week',
  'hook-latency-by-event',
  'adapter-fix-commit-rate',
  'failing-tests-per-week',
  'flaky-tests-per-week',
  // Bank (14)
  'session-start-chars',
  'session-start-composition',
  'orchestrate-prompt-bytes',
  'rule-skill-stock',
  'cleanup-actions-per-month',
  'cleanup-tokens-saved-per-batch',
  'rule-skill-stock-flow',
  'knowledge-read-count',
  'bank-search-calls-per-session',
  'bank-search-zero-hit-share',
  'skill-miss-share',
  'knowledge-notes-unread-90d',
  'knowledge-notes-created-per-week',
  'knowledge-notes-invalidated-per-week',
  // Curate (13)
  'curate-success-share',
  'curate-failed-run-share',
  'curate-dropped-items-per-run',
  'curate-omissions-per-run',
  'curate-fix-prs-per-month',
  'curate-duration-and-manual-share',
  'curate-usd-burned',
  'curate-role-cost-and-timeouts',
  'curate-usd-per-kept-item',
  'curate-written-invalidated-share',
  'curate-accept-share',
  'curate-accepted-items-per-run',
  'curate-decline-reasons-by-layer',
];

/**
 * @typedef {{
 *   label: string,
 *   measureId: string,
 *   suffix?: string,
 *   agg: 'sum' | 'mean',
 *   good: 'up' | 'down' | 'flat',
 *   unit: 'n' | 'usd' | 'pct' | 'h' | 'm' | 'tok',
 *   nograde?: boolean,
 * }} AuditKpiDef
 * @typedef {{
 *   id: string,
 *   topic: string,
 *   title: string,
 *   help: string,
 *   span: number,
 *   form: 'line' | 'bar' | 'stacked-bar',
 *   measureId: string,
 *   series?: ReadonlyArray<{ suffix?: string, label: string, color?: string }>,
 *   split?: 'none' | 'cli',
 *   good: 'up' | 'down' | 'flat',
 *   agg: 'sum' | 'mean',
 *   unit: 'n' | 'usd' | 'pct' | 'h' | 'm' | 'tok',
 *   now?: string,
 *   gap?: string,
 *   cap?: number,
 * }} AuditPanelDef
 */

/** @type {Record<string, ReadonlyArray<AuditKpiDef>>} */
export const AUDIT_KPIS = {
  overview: [
    { label: 'PRs merged', measureId: 'backlog-throughput-and-merge-time', suffix: 'merge', agg: 'sum', good: 'up', unit: 'n' },
    { label: 'Session cost', measureId: 'session-cost-usd-per-week', agg: 'sum', good: 'down', unit: 'usd' },
    { label: 'Cost per merged PR', measureId: 'cost-per-merged-pr', agg: 'mean', good: 'down', unit: 'usd' },
    { label: 'Violations', measureId: 'role-invariants', agg: 'sum', good: 'down', unit: 'n' },
    { label: 'Silent exits', measureId: 'silent-exits-by-role', agg: 'sum', good: 'down', unit: 'n' },
    { label: 'Curate runs that succeed', measureId: 'curate-success-share', agg: 'mean', good: 'up', unit: 'pct' },
  ],
  tasks: [
    { label: 'PRs merged', measureId: 'backlog-throughput-and-merge-time', suffix: 'merge', agg: 'sum', good: 'up', unit: 'n' },
    { label: 'Handoff to merge', measureId: 'orchestrate-handoff-to-merge-hours-median', agg: 'mean', good: 'down', unit: 'h' },
    { label: 'Right first time', measureId: 'review-first-pass-and-rounds', suffix: 'first-pass-approval', agg: 'mean', good: 'up', unit: 'pct' },
    { label: 'Review rounds', measureId: 'review-first-pass-and-rounds', suffix: 'rounds-median', agg: 'mean', good: 'down', unit: 'n' },
    { label: 'Fix PRs per merge', measureId: 'fix-prs-per-merged-pr', agg: 'mean', good: 'down', unit: 'n' },
    { label: 'Owner turns per run', measureId: 'orchestrate-owner-turns-per-run', agg: 'mean', good: 'down', unit: 'n' },
    { label: 'No rework (14d)', measureId: 'hq-no-rework-share-proxy', agg: 'mean', good: 'up', unit: 'pct', nograde: true },
  ],
};

/** @type {ReadonlyArray<AuditPanelDef>} */
export const AUDIT_PANELS = [
  {
    id: 'a-merges',
    topic: 'tasks',
    title: 'Backlog throughput and PRs merged',
    help: 'see whether the system ships more or less across dispatch, backlog done, and real PR merges.',
    span: 6,
    form: 'stacked-bar',
    measureId: 'backlog-throughput-and-merge-time',
    series: [
      { suffix: 'merge', label: 'PRs merged', color: 'var(--c1)' },
      { suffix: 'dispatch', label: 'Dispatched', color: 'var(--c2)' },
      { suffix: 'backlog-done', label: 'Backlog done', color: 'var(--c3)' },
    ],
    split: 'none',
    good: 'up',
    agg: 'sum',
    unit: 'n',
    now: 'tasks',
  },
  {
    id: 'a-handoff',
    topic: 'tasks',
    title: 'Handoff to merge, median',
    help: 'see whether a dispatched item reaches merge faster.',
    span: 6,
    form: 'line',
    measureId: 'orchestrate-handoff-to-merge-hours-median',
    split: 'cli',
    good: 'down',
    agg: 'mean',
    unit: 'h',
    now: 'tasks',
  },
  {
    id: 'a-first',
    topic: 'tasks',
    title: 'Right the first time',
    help: 'see whether reviewers approve on the first pass more often.',
    span: 4,
    form: 'line',
    measureId: 'review-first-pass-and-rounds',
    series: [{ suffix: 'first-pass-approval', label: 'First-pass approval', color: 'var(--seq-3)' }],
    split: 'none',
    good: 'up',
    agg: 'mean',
    unit: 'pct',
    cap: 1,
  },
  {
    id: 'a-rounds',
    topic: 'tasks',
    title: 'Review rounds to approve',
    help: 'see how many review rounds a PR needs before APPROVE.',
    span: 4,
    form: 'line',
    measureId: 'review-first-pass-and-rounds',
    series: [
      { suffix: 'rounds-median', label: 'Median rounds', color: 'var(--seq-3)' },
      { suffix: 'rounds-p95', label: 'p95 rounds', color: 'var(--seq-4)' },
    ],
    split: 'none',
    good: 'down',
    agg: 'mean',
    unit: 'n',
  },
  {
    id: 'a-turns',
    topic: 'tasks',
    title: 'Owner turns per run',
    help: 'see how much you still have to steer each run; counted by code from transcripts.',
    span: 4,
    form: 'line',
    measureId: 'orchestrate-owner-turns-per-run',
    split: 'none',
    good: 'down',
    agg: 'mean',
    unit: 'n',
  },
  {
    id: 'a-fix',
    topic: 'tasks',
    title: 'Fix PRs per merged PR',
    help: 'see how often a merged PR needs a follow-up fix.',
    span: 6,
    form: 'line',
    measureId: 'fix-prs-per-merged-pr',
    split: 'none',
    good: 'down',
    agg: 'mean',
    unit: 'n',
  },
  {
    id: 'a-rework',
    topic: 'tasks',
    title: 'Merged PRs with no rework in 14 days',
    help: 'see the share of merged PRs that did not trigger a follow-up fix PR within 14 days.',
    span: 6,
    form: 'line',
    measureId: 'hq-no-rework-share-proxy',
    split: 'none',
    good: 'up',
    agg: 'mean',
    unit: 'pct',
    cap: 1,
  },
];

/** @type {ReadonlyArray<{ topic: string, label: string, measureId: string, suffix?: string, agg: 'sum' | 'mean', good: 'up' | 'down' | 'flat', unit: 'n' | 'usd' | 'pct' | 'h' | 'm' | 'tok' }>} */
export const REPORT_CARD_MEASURES = [
  // Tasks
  { topic: 'tasks', label: 'PRs merged', measureId: 'backlog-throughput-and-merge-time', suffix: 'merge', agg: 'sum', good: 'up', unit: 'n' },
  { topic: 'tasks', label: 'Handoff to merge', measureId: 'orchestrate-handoff-to-merge-hours-median', agg: 'mean', good: 'down', unit: 'h' },
  { topic: 'tasks', label: 'Right first time', measureId: 'review-first-pass-and-rounds', suffix: 'first-pass-approval', agg: 'mean', good: 'up', unit: 'pct' },
  { topic: 'tasks', label: 'Review rounds', measureId: 'review-first-pass-and-rounds', suffix: 'rounds-median', agg: 'mean', good: 'down', unit: 'n' },
  { topic: 'tasks', label: 'Fix PRs per merge', measureId: 'fix-prs-per-merged-pr', agg: 'mean', good: 'down', unit: 'n' },
  { topic: 'tasks', label: 'Owner turns per run', measureId: 'orchestrate-owner-turns-per-run', agg: 'mean', good: 'down', unit: 'n' },
  // Workers
  { topic: 'workers', label: 'Sessions per week', measureId: 'sessions-per-week', agg: 'sum', good: 'flat', unit: 'n' },
  { topic: 'workers', label: 'Silent exits', measureId: 'silent-exits-by-role', agg: 'sum', good: 'down', unit: 'n' },
  { topic: 'workers', label: 'Compactions per session', measureId: 'compactions-by-role', agg: 'mean', good: 'down', unit: 'n' },
  // Cost
  { topic: 'cost', label: 'Session cost', measureId: 'session-cost-usd-per-week', agg: 'sum', good: 'down', unit: 'usd' },
  { topic: 'cost', label: 'Cost per merged PR', measureId: 'cost-per-merged-pr', agg: 'mean', good: 'down', unit: 'usd' },
  { topic: 'cost', label: 'Cache hit share', measureId: 'session-cache-hit-share', agg: 'mean', good: 'up', unit: 'pct' },
  { topic: 'cost', label: 'Cost per orchestrate run', measureId: 'orchestrate-usd-per-run', agg: 'mean', good: 'down', unit: 'usd' },
  // Rules
  { topic: 'rules', label: 'Role-invariant violations', measureId: 'role-invariants', agg: 'sum', good: 'down', unit: 'n' },
  { topic: 'rules', label: 'Guard blocks per session', measureId: 'guard-block-fires-per-session', agg: 'mean', good: 'down', unit: 'n' },
  { topic: 'rules', label: 'Reviewer findings per PR', measureId: 'reviewer-findings-by-kind', agg: 'mean', good: 'down', unit: 'n' },
  // Reliability
  { topic: 'reliability', label: 'Tool errors per session', measureId: 'tool-errors-per-session', agg: 'mean', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Role-map misses', measureId: 'role-map-misses-per-week', agg: 'sum', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Adapter fix commit rate', measureId: 'adapter-fix-commit-rate', agg: 'mean', good: 'down', unit: 'pct' },
  { topic: 'reliability', label: 'Failing tests', measureId: 'failing-tests-per-week', agg: 'sum', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Flaky tests', measureId: 'flaky-tests-per-week', agg: 'sum', good: 'down', unit: 'n' },
  // Bank
  { topic: 'bank', label: 'Session-start chars', measureId: 'session-start-chars', agg: 'mean', good: 'down', unit: 'n' },
  { topic: 'bank', label: 'Orchestrate prompt bytes', measureId: 'orchestrate-prompt-bytes', agg: 'mean', good: 'down', unit: 'n' },
  { topic: 'bank', label: 'Knowledge reads', measureId: 'knowledge-read-count', agg: 'sum', good: 'up', unit: 'n' },
  { topic: 'bank', label: 'Bank search zero-hit', measureId: 'bank-search-zero-hit-share', agg: 'mean', good: 'down', unit: 'pct' },
  { topic: 'bank', label: 'Skill miss share', measureId: 'skill-miss-share', agg: 'mean', good: 'down', unit: 'pct' },
  { topic: 'bank', label: 'Notes created', measureId: 'knowledge-notes-created-per-week', agg: 'sum', good: 'up', unit: 'n' },
  // Curate
  { topic: 'curate', label: 'Curate success share', measureId: 'curate-success-share', agg: 'mean', good: 'up', unit: 'pct' },
  { topic: 'curate', label: 'Curate failed share', measureId: 'curate-failed-run-share', agg: 'mean', good: 'down', unit: 'pct' },
  { topic: 'curate', label: 'USD burned on failed runs', measureId: 'curate-usd-burned', agg: 'sum', good: 'down', unit: 'usd' },
  { topic: 'curate', label: 'Drafts accepted', measureId: 'curate-accept-share', agg: 'mean', good: 'up', unit: 'pct' },
  { topic: 'curate', label: 'Notes invalidated', measureId: 'curate-written-invalidated-share', agg: 'mean', good: 'down', unit: 'pct' },
];

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {AuditKpiDef} def
 * @param {'day' | 'week' | 'month'} per
 * @returns {import('./charts.mjs').KpiItem}
 */
export function buildKpiItem(results, def, per) {
  const series = extractSeries(results, def.measureId, { per, agg: def.agg, suffix: def.suffix });
  const kpi = computeKpi(series);
  /** @param {number} v */
  const f = (v) => fmtU(def.unit, v);
  if (series.allMissing) return { l: def.label, v: '–', gap: 'collector' };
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

/**
 * @param {import('./audit-data.mjs').MeasureRow[]} results
 * @param {AuditPanelDef} def
 * @param {import('./dashboard-shell.mjs').DashShellState} state
 * @param {import('./charts.mjs').PanelSpec[]} drawQueue
 * @returns {string}
 */
export function renderCatalogPanel(results, def, state, drawQueue) {
  const per = state.per;
  /** @param {number} v */
  const f = (v) => fmtU(def.unit, v);

  /** @type {Array<{ name: string, c: string, v: Array<number | null> }>} */
  let chartSeries = [];
  /** @type {string[]} */
  let periods = [];
  /** @type {boolean[]} */
  let run = [];
  let allMissing = false;
  let storedWeekly = false;
  let isNonPeriod = false;

  if (def.series?.length) {
    const shapedList = def.series.map((s) => ({
      spec: s,
      shaped: extractSeries(results, def.measureId, { per, agg: def.agg, suffix: s.suffix }),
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
    const cliSeries = CLIS.map((c) => ({
      cli: c,
      shaped: extractSeries(results, def.measureId, { per, agg: def.agg, suffix: `cli.${c}` }),
    })).filter((x) => x.shaped.periods.length > 0);
    if (cliSeries.length) {
      const base = cliSeries[0].shaped;
      periods = base.periods;
      run = base.run;
      allMissing = cliSeries.every((x) => x.shaped.allMissing);
      storedWeekly = cliSeries.some((x) => x.shaped.storedWeekly);
      chartSeries = cliSeries.map((x) => ({
        name: x.cli,
        c: cliC(x.cli),
        v: periods.map((p) => {
          const idx = x.shaped.periods.indexOf(p);
          return idx >= 0 ? x.shaped.values[idx] : null;
        }),
      }));
    }
  }

  if (!chartSeries.length) {
    const shaped = extractSeries(results, def.measureId, { per, agg: def.agg });
    periods = shaped.periods;
    run = shaped.run;
    allMissing = shaped.allMissing;
    storedWeekly = shaped.storedWeekly;
    isNonPeriod = shaped.isNonPeriod;
    chartSeries = [{ name: def.title, c: allMissing ? 'var(--ghost)' : 'var(--seq-3)', v: shaped.values }];
  }

  const gap = allMissing ? (def.gap || 'collector') : undefined;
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
    leg: chartSeries.length > 1 ? legend(chartSeries.map((s) => [s.name, s.c])) : undefined,
    draw: hasData
      ? (w) => (def.form === 'bar' || def.form === 'stacked-bar'
          ? barChart(w, { x: periods, series: chartSeries, f, run, stacked: def.form === 'stacked-bar', h: 170 })
          : lineChart(w, { x: periods, series: chartSeries, f, run, h: 170, cap: def.cap }))
      : undefined,
    html: hasData
      ? ''
      : isNonPeriod && nonPeriodVal != null
        ? `<div class="row"><span class="kv" style="font-size:22px;font-weight:700">${esc(f(nonPeriodVal))}</span><span class="mute">current rolling window</span></div>`
        : `<div class="row"><span class="grow mute">${allMissing ? 'Collector needed for this measure.' : 'No recorded periods yet.'}</span></div>`,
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
  const panels = AUDIT_PANELS.filter((p) => p.topic === topic)
    .map((p) => renderCatalogPanel(results, p, state, drawQueue))
    .join('');
  return {
    say: opts.say || `${topic} audit summary.`,
    html: kpis + panels,
  };
}

export { segBars };
