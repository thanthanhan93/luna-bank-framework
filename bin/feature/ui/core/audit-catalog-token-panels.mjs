// Cost panels Token mix and Session cost distribution. Used by: bin/feature/ui/core/audit-catalog.mjs.
import { esc } from './api.mjs';
import { F, barChart, detailTable, legend, panel } from './charts.mjs';
import { extractSeries, parseRowPeriod } from './audit-data.mjs';

/** @typedef {import('./audit-catalog-panels-more.mjs').AuditPanelDef} AuditPanelDef */
/** @typedef {import('./audit-data.mjs').MeasureRow} MeasureRow */
/** @typedef {import('./dashboard-shell.mjs').DashShellState} DashShellState */
/** @typedef {import('./charts.mjs').PanelSpec} PanelSpec */

const MIX_TYPES = [
  { key: 'in', name: 'Fresh input', c: 'var(--c1)' },
  { key: 'cache-write', name: 'Cache write', c: 'var(--c2)' },
  { key: 'cache-read', name: 'Cache read', c: 'var(--c3)' },
  { key: 'out', name: 'Output', c: 'var(--c4)' },
];

/** Axis label, table label and measure suffix of each session cost bucket. */
const DIST_BUCKETS = [
  { key: 'lt-0p10', axis: '<0.1', label: '<$0.10' },
  { key: '0p10-0p50', axis: '0.1–0.5', label: '$0.10–0.50' },
  { key: '0p50-1', axis: '0.5–1', label: '$0.50–1' },
  { key: '1-2', axis: '1–2', label: '$1–2' },
  { key: '2-5', axis: '2–5', label: '$2–5' },
  { key: '5-10', axis: '5–10', label: '$5–10' },
  { key: '10-20', axis: '10–20', label: '$10–20' },
  { key: '20-50', axis: '20–50', label: '$20–50' },
  { key: 'ge-50', axis: '50+', label: '≥$50' },
];
const DIST_WEEKS = 4;
const TOP_SESSIONS = 10;

/** @param {number | null} v */
const pct1 = (v) => (v == null ? '–' : (v * 100).toFixed(1) + '%');

/**
 * @param {Array<{ periods: string[], values: Array<number | null> }>} list
 * @param {string[]} periods
 * @returns {Array<Array<number | null>>}
 */
const alignTo = (list, periods) => list.map((s) => periods.map((p) => {
  const i = s.periods.indexOf(p);
  return i >= 0 ? s.values[i] : null;
}));

/**
 * @param {MeasureRow[]} results
 * @param {AuditPanelDef} def
 * @param {DashShellState} state
 * @param {PanelSpec[]} drawQueue
 * @returns {string}
 */
export function renderTokenMixPanel(results, def, state, drawQueue) {
  const mode = state.mixMode === 'tok' ? 'tok' : 'share';
  const tokenSeries = MIX_TYPES.map((t) => extractSeries(results, def.measureId, { per: state.per, suffix: `tokens.${t.key}` }));
  const shareSeries = MIX_TYPES.map((t) => extractSeries(results, def.measureId, { per: state.per, suffix: `share.${t.key}` }));
  const base = tokenSeries.find((s) => s.periods.length) ?? tokenSeries[0];
  const periods = base.periods;
  const tokens = alignTo(tokenSeries, periods);
  const shares = alignTo(shareSeries, periods);
  const hasData = periods.length > 0 && tokens.some((v) => v.some((x) => x != null));
  const chosen = mode === 'share' ? shares : tokens;
  const series = MIX_TYPES.map((t, j) => ({ name: t.name, c: t.c, v: chosen[j] }));
  const toggle = `<span class="seg sm" role="group" aria-label="Token mix unit">${[['share', 'Est. cost share'], ['tok', 'Tokens']].map(([k, label]) => `<button type="button" data-mix="${k}" aria-pressed="${mode === k}">${label}</button>`).join('')}</span>`;
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    now: def.now,
    tools: hasData ? toggle : undefined,
    leg: hasData ? legend(MIX_TYPES.map((t) => [t.name, t.c])) : undefined,
    draw: hasData
      ? (w) => barChart(w, { x: periods, run: base.run, series, f: mode === 'share' ? F.pct : F.tok, stacked: true, h: 190, bw: 38, max: mode === 'share' ? 1 : undefined })
      : undefined,
    html: hasData ? '' : '<div class="row"><span class="grow mute">No recorded periods yet.</span></div>',
    table: hasData
      ? () => [
          ['period', ...MIX_TYPES.map((t) => `${t.name} tok`), ...MIX_TYPES.map((t) => `${t.name} %`)],
          ...periods.map((p, i) => [p, ...tokens.map((v) => F.tok(v[i])), ...shares.map((v) => pct1(v[i]))]),
        ]
      : undefined,
  }, drawQueue, { lens: state.lens });
}

/**
 * @param {MeasureRow[]} results
 * @param {AuditPanelDef} def
 * @param {DashShellState} state
 * @param {PanelSpec[]} drawQueue
 * @returns {string}
 */
export function renderCostDistributionPanel(results, def, state, drawQueue) {
  /** @param {string} suffix */
  const weekly = (suffix) => extractSeries(results, def.measureId, { per: 'week', suffix });
  const nSeries = DIST_BUCKETS.map((b) => weekly(`n.${b.key}`));
  const usdSeries = DIST_BUCKETS.map((b) => weekly(`usd.${b.key}`));
  const base = nSeries.find((s) => s.periods.length) ?? nSeries[0];
  const ended = base.periods.filter((_, i) => !base.run[i]).slice(-DIST_WEEKS);
  /** @param {Array<Array<number | null>>} aligned @returns {Array<number | null>} */
  const sumWindow = (aligned) => aligned.map((vs) => (vs.some((v) => v != null) ? vs.reduce((/** @type {number} */ a, v) => a + (v ?? 0), 0) : null));
  const sessions = sumWindow(alignTo(nSeries, ended));
  const usd = sumWindow(alignTo(usdSeries, ended));
  const hasData = ended.length > 0 && sessions.some((v) => v != null);
  const title = `${def.title}, last ${ended.length > 1 ? `${ended.length} weeks` : 'week'}`;

  /** @type {Array<{ week: string, platform: string, session: string, role: string, project: string, usd: number }>} */
  const topRows = [];
  const inWindow = new Set(ended);
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || r.value == null) continue;
    const parsed = parseRowPeriod(r);
    if (parsed.kind !== 'week' || !inWindow.has(parsed.period) || !parsed.baseId.startsWith(`${def.measureId}.top.`)) continue;
    const covers = /** @type {{ platform?: string, session?: string, role?: string, project?: string } | undefined} */ (/** @type {Record<string, unknown>} */ (r).covers);
    topRows.push({ week: parsed.period, platform: covers?.platform ?? '', session: covers?.session ?? '', role: covers?.role ?? '', project: covers?.project ?? '', usd: Number(r.value) });
  }
  topRows.sort((a, b) => b.usd - a.usd || a.session.localeCompare(b.session));
  const top = topRows.slice(0, TOP_SESSIONS);

  /** @param {string} id @param {string} name @param {string} h @param {Array<number | null>} vals @param {(v: number) => string} f */
  const mini = (id, name, h, vals, f) => {
    drawQueue.push({
      id,
      t: name,
      help: '',
      draw: (w) => barChart(w, { x: DIST_BUCKETS.map((b) => b.axis), series: [{ name, c: 'var(--seq-3)', v: vals }], f, h: 190, bw: 30 }),
    });
    return `<div class="mini"><h4>${esc(h)}</h4><div data-v="${esc(id)}"></div></div>`;
  };

  const body = hasData
    ? `<div class="minis" style="display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))">${mini(`${def.id}-n`, 'Sessions', 'Sessions per bucket (USD per session)', sessions, F.n)}${mini(`${def.id}-usd`, 'USD', 'USD per bucket (USD per session)', usd, F.usd)}</div>`
    : '<div class="row"><span class="grow mute">No recorded periods yet.</span></div>';
  const panelHtml = panel({
    id: def.id,
    t: title,
    span: def.span,
    help: def.help,
    now: def.now,
    html: body,
    table: hasData
      ? () => [['bucket (USD per session)', 'sessions', 'USD'], ...DIST_BUCKETS.map((b, i) => [b.label, F.n(sessions[i]), F.usd(usd[i])])]
      : undefined,
  }, drawQueue, { lens: state.lens });
  if (!top.length) return panelHtml;
  return panelHtml + detailTable(`Top ${top.length} sessions, last ${ended.length > 1 ? `${ended.length} weeks` : 'week'}`, [
    ['#', 'session', 'role', 'week', 'CLI', 'project', 'USD'],
    ...top.map((s, i) => [i + 1, s.session, s.role, s.week, s.platform, s.project, F.usd(s.usd)]),
  ]);
}
