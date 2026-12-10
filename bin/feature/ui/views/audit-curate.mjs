// Audit curate dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ensureAuditMeasuresLoaded, ensureAuditCurateLoaded } from '../core/audit-cache.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, buildKpiItem, renderCatalogPanel } from '../core/audit-catalog.mjs';
import { extractSeries } from '../core/audit-data.mjs';
import {
  shapeCurateRoleCost,
  shapeCurateAcceptedPerRun,
  shapeCurateDeclineByLayer,
} from '../core/audit-shaping-curate.mjs';
import {
  F, kpiStrip, panel, lineChart, hbars, legend, seriesTable, tableHTML, groupHeader, curateRoleC, layerC,
} from '../core/charts.mjs';
import { vsPreviousLabel, periodLabel, registerScreen } from '../core/dashboard-shell.mjs';

/** @type {'knowledge' | 'skill' | 'rule'} */
let funLayer = 'knowledge';

/** @param {string} layer */
export function setAuditCurateFunnelLayer(layer) {
  if (layer === 'knowledge' || layer === 'skill' || layer === 'rule') funLayer = layer;
}

/** @param {string} id */
const panelDef = (id) => /** @type {import('../core/audit-catalog-panels.mjs').AuditPanelDef} */ (AUDIT_PANELS.find((p) => p.id === id));

const FAIL_CLASS_COLORS = /** @type {Record<string, string>} */ ({
  timeout: 'var(--c2)',
  content: 'var(--c5)',
  infra: 'var(--c7)',
  'no class': 'var(--c-other)',
});

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderFailedRunsPanel(results, state, queue) {
  const def = panelDef('a-fail');
  const classes = (results || []).filter((r) => typeof r.id === 'string' && r.id.startsWith('curate-failed-run-share.class.') && r.value != null);
  const fallbackColors = ['var(--c1)', 'var(--c4)'];
  const rows = classes.map((r, i) => {
    const raw = String(r.id).slice('curate-failed-run-share.class.'.length);
    const l = !raw || raw === 'unknown' ? 'no class' : raw;
    const pct = Number(r.value);
    const count = r.n ? Math.round(pct * Number(r.n)) : Math.round(pct);
    const c = FAIL_CLASS_COLORS[l] || fallbackColors[i % fallbackColors.length];
    const unit = count === 1 ? 'run' : 'runs';
    return {
      l,
      v: count,
      pct,
      c,
      pre: `<i class="cliDot" style="background:${c};margin-right:6px"></i>`,
      tip: `${l}: ${count} ${unit} (${F.pct(pct)})`,
    };
  });
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    now: def.now,
    html: rows.length
      ? hbars(rows, { f: (v) => `${v} ${v === 1 ? 'run' : 'runs'}`, lw: 110, vw: 75 })
      : '<div class="row"><span class="grow mute">No failed runs recorded in last 30 runs.</span></div>',
    table: rows.length ? () => [['class', 'runs', 'share'], ...rows.map((r) => [r.l, r.v, F.pct(r.pct)])] : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderDurationPanel(results, state, queue) {
  const def = panelDef('a-dur');
  const dur = extractSeries(results, def.measureId, { per: state.per, agg: 'mean', suffix: 'duration-median' });
  const man = extractSeries(results, def.measureId, { per: state.per, agg: 'mean', suffix: 'manual-share' });
  const latestMan = [...man.values].reverse().find((v) => v != null) ?? null;
  const has = dur.periods.length > 0 && !dur.allMissing;
  const manBar = latestMan != null
    ? `<div style="margin-top:8px">${hbars([
        { l: 'automatic', v: Math.max(0, 1 - latestMan), c: 'var(--c1)' },
        { l: 'manual', v: latestMan, c: 'var(--c2)' },
      ], { f: F.pct, max: 1, lw: 90, vw: 50 })}</div>`
    : '';
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    now: def.now,
    leg: legend([['automatic (cron)', 'var(--c1)'], ['manual', 'var(--c2)']]),
    draw: has
      ? (() => {
          queue.push({
            id: 'a-dur-c',
            t: def.title,
            help: '',
            draw: (w) => lineChart(w, { x: dur.periods, run: dur.run, f: F.ms, h: 150, series: [{ name: 'median duration', c: 'var(--c1)', v: dur.values }] }),
          });
          return undefined;
        })()
      : undefined,
    html: has ? `<div data-v="a-dur-c"></div>${manBar}` : '<div class="row"><span class="grow mute">No duration data yet.</span></div>',
    table: has ? () => seriesTable(dur.periods, [{ name: 'median duration', v: dur.values }], F.ms) : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderRoleCostPanel(results, state, queue) {
  const def = panelDef('a-rolecost');
  const rows = shapeCurateRoleCost(results);
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    leg: rows.length ? legend(rows.map((r) => [r.role, curateRoleC(r.role)])) : undefined,
    html: rows.length
      ? hbars(rows.map((r) => ({
          l: r.role,
          v: r.avgCost ?? 0,
          c: curateRoleC(r.role),
          pre: `<i class="cliDot" style="background:${curateRoleC(r.role)};margin-right:6px"></i>`,
          sub: r.failShare != null ? `${F.pct(r.failShare)} fail` : undefined,
        })), { f: F.usd, lw: 90, vw: 110 })
      : '<div class="row"><span class="grow mute">No curate role data yet.</span></div>',
    table: rows.length
      ? () => [['role', 'avg cost', 'fail share', 'median duration'], ...rows.map((r) => [r.role, F.usd(r.avgCost), F.pct(r.failShare), F.ms(r.durationMs)])]
      : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-cache.mjs').AuditCuratePayload | null} curate
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderRetryMoneyPanel(curate, state, queue) {
  const empty = !curate || !curate.roleCalls;
  const costMap = new Map(curate?.retryCostByRole || []);
  const countMap = new Map(curate?.retryByRole || []);
  const statsMap = new Map(curate?.roleStats || []);
  const roles = [...new Set([...costMap.keys(), ...countMap.keys(), ...statsMap.keys()])];
  const retryShare = curate && curate.totalRoleCost > 0 ? ((curate.retryCost / curate.totalRoleCost) * 100).toFixed(1) : '0.0';

  return panel({
    id: 'a-retry',
    t: 'Retry money and cost by curate role',
    span: 12,
    gap: empty ? 'collector' : undefined,
    help: 'see which curate role burns money on re-runs, next to what it costs per run.',
    leg: roles.length ? legend(roles.map((r) => [r, curateRoleC(r)])) : undefined,
    html: empty
      ? '<div class="row"><span class="grow mute">No curate role calls recorded in .cache/curate yet.</span></div>'
      : `<div style="margin-bottom:8px;font-size:13px"><b>${F.usd(curate.retryCost)}</b> <span class="mute">(${retryShare}% of ${F.usd(curate.totalRoleCost)} total role cost · ${curate.retryCalls}/${curate.roleCalls} calls were retries)</span></div>`
        + `<div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:20px;align-items:start">`
        + `<div>${hbars(roles.map((r) => ({ l: r, v: costMap.get(r) ?? 0, c: curateRoleC(r), pre: `<i class="cliDot" style="background:${curateRoleC(r)};margin-right:6px"></i>`, sub: `${countMap.get(r) ?? 0} retries` })), { f: F.usd, lw: 90, vw: 110 })}</div>`
        + `${tableHTML([['role', 'calls', 'total cost'], ...roles.map((r) => { const st = statsMap.get(r); return [r, st?.calls ?? 0, F.usd(st?.cost ?? 0)]; })])}</div>`,
    table: empty
      ? undefined
      : () => [['role', 'retry USD', 'retries', 'total cost'], ...roles.map((r) => [r, F.usd(costMap.get(r) ?? 0), countMap.get(r) ?? 0, F.usd(statsMap.get(r)?.cost ?? 0)])],
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-cache.mjs').AuditCuratePayload | null} curate
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderFunnelPanel(curate, state, queue) {
  const empty = !curate || !curate.totalRuns;
  const notesAccepted = (curate?.notesNew ?? 0) + (curate?.notesUpdated ?? 0);
  const notesDrafted = notesAccepted + (curate?.notesSkip ?? 0);
  const funnels = {
    knowledge: [['fact claims', curate?.claimsFact ?? 0], ['draft notes', notesDrafted], ['accepted notes', notesAccepted]],
    skill: [['lesson claims', curate?.claimsLesson ?? 0], ['skill drafts', curate?.draftsSkill ?? 0], ['owner-accepted', curate?.appliedSkill ?? 0]],
    rule: [['lesson claims', curate?.claimsLesson ?? 0], ['rule drafts', curate?.draftsRule ?? 0], ['owner-accepted', curate?.appliedRule ?? 0]],
  };
  const steps = funnels[funLayer];
  const fseg = `<span class="seg sm">${(['knowledge', 'skill', 'rule']).map((l) => `<button type="button" data-funl="${l}" aria-pressed="${funLayer === l}">${l}</button>`).join('')}</span>`;

  return panel({
    id: 'a-funnel',
    t: 'Claim → draft → accepted',
    span: 6,
    gap: empty ? 'collector' : undefined,
    tools: fseg,
    help: 'see where claims die on the way to the bank, per layer; switch between knowledge, skill and rule.',
    html: empty
      ? '<div class="row"><span class="grow mute">No curate runs recorded in .cache/curate yet.</span></div>'
      : hbars(steps.map(([l, v]) => ({ l: String(l), v: Number(v), c: layerC(funLayer) })), { f: F.n, lw: 120, vw: 50 }),
    table: empty
      ? undefined
      : () => [
          ['layer', 'step', 'count'],
          ...Object.entries(funnels).flatMap(([layer, rows]) => rows.map(([step, val]) => [layer, step, val])),
        ],
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-cache.mjs').AuditCuratePayload | null} curate
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderScopePanel(curate, state, queue) {
  const sc = curate?.scopeCounts;
  const totProj = sc ? sc.note.project + sc.skill.project + sc.rule.project : 0;
  const totGlob = sc ? sc.note.global + sc.skill.global + sc.rule.global : 0;
  const totScope = totProj + totGlob;
  const empty = !curate || totScope === 0;
  const byKind = sc
    ? [
        ['note', sc.note.project + sc.note.global, layerC('knowledge')],
        ['skill', sc.skill.project + sc.skill.global, layerC('skill')],
        ['rule', sc.rule.project + sc.rule.global, layerC('rule')],
      ]
    : [];

  return panel({
    id: 'a-scope',
    t: 'Accepted items by scope and by kind',
    span: 6,
    gap: empty ? 'collector' : undefined,
    help: 'see whether accepted items land in this project or go global, and which layer they belong to.',
    leg: legend([['project', 'var(--c1)'], ['global', 'var(--c2)']]),
    html: empty
      ? '<div class="row"><span class="grow mute">No accepted items recorded in .cache/curate yet.</span></div>'
      : hbars([
          { l: 'project', v: totProj / totScope, c: 'var(--c1)' },
          { l: 'global', v: totGlob / totScope, c: 'var(--c2)' },
        ], { f: F.pct, max: 1, lw: 70, vw: 50 })
        + `<div class="mute" style="font-size:12px;margin:8px 0 4px">by kind, of ${totScope} accepted</div>`
        + hbars(byKind.map(([l, v, c]) => ({ l: String(l), v: Number(v), c: String(c), pre: `<i class="cliDot" style="background:${c};margin-right:6px"></i>` })), { f: F.n, lw: 70, vw: 50 }),
    table: empty
      ? undefined
      : () => [['scope or kind', 'accepted'], ['project', totProj], ['global', totGlob], ...byKind.map(([l, v]) => [l, v])],
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderKeptDeclinedPanel(results, state, queue) {
  const def = panelDef('a-kept');
  const rows = shapeCurateDeclineByLayer(results);
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    leg: `<div class="legend"><span><i class="sw" style="background:linear-gradient(90deg,var(--ly1) 33%,var(--ly3) 33% 66%,var(--ly2) 66%)"></i>kept (layer colour)</span><span><i class="sw hatch"></i>declined</span></div>`,
    html: rows.length
      ? rows.map((r) => {
          const c = layerC(r.layer === 'note' ? 'knowledge' : r.layer);
          const why = r.topReasons.map((x) => `${x.reason} (${x.count})`).join('; ') || 'none';
          return `<div class="row"><span style="width:60px;flex:none"><i class="cliDot" style="background:${c};margin-right:6px"></i>${esc(r.layer)}</span><span style="flex:1;display:flex;height:12px;border-radius:4px;overflow:hidden;gap:2px"><i style="width:${(r.keptShare * 100).toFixed(1)}%;background:${c}" data-tip="${esc(r.layer + ': ' + F.pct(r.keptShare) + ' kept')}"></i><i class="hatch" style="width:${(r.declinedShare * 100).toFixed(1)}%" data-tip="${esc(r.layer + ': ' + F.pct(r.declinedShare) + ' declined. Reasons: ' + why)}"></i></span><span style="width:100px;text-align:right;flex:none;white-space:nowrap" class="mute">${F.pct(r.keptShare)} kept</span></div>`;
        }).join('')
      : '<div class="row"><span class="grow mute">No draft decision data yet.</span></div>',
    table: rows.length
      ? () => [['layer', 'kept', 'declined', 'top reasons'], ...rows.map((r) => [r.layer, F.pct(r.keptShare), F.pct(r.declinedShare), r.topReasons.map((x) => x.reason).join(', ')])]
      : undefined,
  }, queue, { lens: state.lens });
}

/**
 * @param {import('../core/audit-data.mjs').MeasureRow[]} results
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} queue
 */
function renderAcceptedPerRunPanel(results, state, queue) {
  const def = panelDef('a-accrun');
  const rows = shapeCurateAcceptedPerRun(results);
  return panel({
    id: def.id,
    t: def.title,
    span: def.span,
    help: def.help,
    html: rows.length
      ? hbars(rows.map((r) => ({
          l: r.layer,
          v: r.median ?? 0,
          c: layerC(r.layer === 'note' ? 'knowledge' : r.layer),
          pre: `<i class="cliDot" style="background:${layerC(r.layer === 'note' ? 'knowledge' : r.layer)};margin-right:6px"></i>`,
          sub: r.p90 != null ? `p90 ${F.n(r.p90)}` : undefined,
        })), { f: F.n, lw: 70, vw: 90 })
      : '<div class="row"><span class="grow mute">No accepted-per-run data yet.</span></div>',
    table: rows.length ? () => [['layer', 'median', 'p90', 'runs'], ...rows.map((r) => [r.layer, F.n(r.median), F.n(r.p90), r.n])] : undefined,
  }, queue, { lens: state.lens });
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderAuditCurate({ state, drawQueue }) {
  const queue = /** @type {import('../core/charts.mjs').PanelSpec[]} */ (drawQueue);
  const mCache = ensureAuditMeasuresLoaded();
  const cCache = ensureAuditCurateLoaded();

  if (mCache.loading || !mCache.data) {
    const msg = mCache.error || 'Computing curate audit measures…';
    const kpis = kpiStrip([{ l: 'Curate runs that succeed', v: '–' }]);
    const pHtml = panel({
      id: 'a-succ',
      t: 'Curate success share',
      span: 12,
      help: 'see what share of curate runs succeed per period.',
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { say: msg, html: kpis + pHtml };
  }

  const results = mCache.data.results || [];
  const curate = cCache.data;
  const kpis = kpiStrip(
    (AUDIT_KPIS.curate || []).map((d) => buildKpiItem(results, d, state.per)),
    vsPreviousLabel(state),
  );

  const html = [
    kpis,
    groupHeader('Runs', 'does curate run, how long, and where it breaks'),
    renderCatalogPanel(results, panelDef('a-succ'), state, queue),
    renderFailedRunsPanel(results, state, queue),
    renderDurationPanel(results, state, queue),
    renderCatalogPanel(results, panelDef('a-omis'), state, queue),
    renderCatalogPanel(results, panelDef('a-drop'), state, queue),
    renderCatalogPanel(results, panelDef('a-fixpr'), state, queue),
    renderCatalogPanel(results, panelDef('a-burned'), state, queue),
    renderRoleCostPanel(results, state, queue),
    renderRetryMoneyPanel(curate, state, queue),
    groupHeader('Yield', 'how many claims become accepted notes, skills and rules'),
    renderFunnelPanel(curate, state, queue),
    renderScopePanel(curate, state, queue),
    renderKeptDeclinedPanel(results, state, queue),
    renderCatalogPanel(results, panelDef('a-acc'), state, queue),
    renderAcceptedPerRunPanel(results, state, queue),
    renderCatalogPanel(results, panelDef('a-inv'), state, queue),
  ].join('');

  return {
    say: `Reliability, yield and cost of the learning loop, per ${periodLabel(state.per)}.`,
    html,
  };
}

registerScreen('audit', 'curate', renderAuditCurate);
