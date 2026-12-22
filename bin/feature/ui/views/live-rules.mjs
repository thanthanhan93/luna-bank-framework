// Live Rules dashboard screen: KPI strip, guard fire rates, graphify use by role, and reviewer finding kinds. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import {
  kpiStrip, panel, scrollBox, legend, hbars, findingKindLegend,
  niceMax, roleC, FKC, F,
} from '../core/charts.mjs';
import { vsPreviousLabel, registerScreen } from '../core/dashboard-shell.mjs';
import { shapeLiveRules } from '../core/live-rules.mjs';

/** @typedef {import('../core/live-rules.mjs').LiveRulesPayload} LiveRulesPayload */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

/** @type {{ win: string | null, data: LiveRulesPayload | null, loading: boolean, error: string | null }} */
let liveRulesState = { win: null, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setLiveRulesRefresh(fn) {
  onDataReady = fn;
}

/**
 * @param {LiveRulesPayload | null} data
 * @param {string} [win]
 */
export function setLiveRulesData(data, win = 'today') {
  liveRulesState = { win, data, loading: false, error: null };
}

export function resetLiveRulesData() {
  liveRulesState = { win: null, data: null, loading: false, error: null };
}

/**
 * @param {number} w
 * @param {ReturnType<typeof shapeLiveRules>['guardRows']} guardRows
 */
function drawGuards(w, guardRows) {
  const L0 = 190;
  const RC = 230;
  const iw = Math.max(80, w - L0 - RC - 24);
  const rh = 24;
  const top = 20;
  const h = guardRows.length * rh + top + 22;
  const mf = niceMax(Math.max(...guardRows.map((g) => g.fires), 1));
  /** @param {number} v */
  const fx = (v) => (v / mf) * iw;
  const rx0 = L0 + iw + 24;
  const rw = 110;
  /** @param {number} v */
  const lx = (v) => (v <= 0 ? 0 : (Math.log10(Math.max(1, v)) / 5) * rw);

  let s = `<svg width="${w}" height="${h}" role="img" aria-label="Guard fires against runs">`;
  s += `<text class="tick" x="${L0}" y="12">fires (block + inject)</text><text class="tick" x="${rx0}" y="12">runs</text><text class="tick" x="${rx0 + rw + 8}" y="12">fire rate</text>`;
  for (const f of [0, 0.5, 1]) {
    const x = L0 + fx(mf * f);
    s += `<line class="grid" x1="${x}" x2="${x}" y1="${top - 2}" y2="${h - 18}"/><text class="tick" x="${x}" y="${h - 4}" text-anchor="${f === 1 ? 'end' : f ? 'middle' : 'start'}">${esc(F.n(mf * f))}</text>`;
  }
  s += `<line class="base" x1="${rx0 - 12}" x2="${rx0 - 12}" y1="${top - 2}" y2="${h - 18}"/>`;

  guardRows.forEach((g, i) => {
    const y = top + i * rh;
    const rate = g.runs ? g.fires / g.runs : 0;
    const label = g.id.length > 24 ? `${g.id.slice(0, 22)}…` : g.id;
    s += `<text class="lab" x="${L0 - 8}" y="${y + 13}" text-anchor="end" data-tip="${esc(g.id)}">${esc(label)}</text>`;
    if (g.block) {
      s += `<rect class="mk" x="${L0}" y="${y + 3}" width="${Math.max(2, fx(g.block))}" height="13" fill="var(--blk)" data-tip="${esc(`${g.id}: ${F.n(g.block)} blocks`)}"/>`;
    }
    if (g.inject) {
      s += `<rect class="mk" x="${L0 + fx(g.block) + (g.block ? 1 : 0)}" y="${y + 3}" width="${Math.max(2, fx(g.inject))}" height="13" fill="var(--inj)" data-tip="${esc(`${g.id}: ${F.n(g.inject)} injects`)}"/>`;
    }
    if (!g.fires) {
      s += `<text class="tick" x="${L0 + 4}" y="${y + 13}">✖ never fires</text>`;
    }
    s += `<rect x="${rx0}" y="${y + 6}" width="${Math.max(1, lx(g.runs))}" height="7" rx="2" fill="var(--ghost)" fill-opacity=".55" data-tip="${esc(`${g.id}: ${F.n(g.runs)} runs`)}"/>`;
    s += `<text class="lab" x="${rx0 + rw + 8}" y="${y + 13}">${g.fires === 0 ? '0%' : `${(rate * 100).toFixed(rate < 0.01 ? 2 : 1)}%`}</text>`;
  });
  return `${s}</svg>`;
}

/**
 * @param {ReturnType<typeof shapeLiveRules>['graphify']} graphify
 * @param {boolean} failed
 */
function graphifyPanelHtml(graphify, failed) {
  if (failed) return '<div class="row"><span class="mute">Graphify use could not be read.</span></div>';
  if (!graphify.rows.length) return '<div class="row"><span class="mute">No graphify or graph-node search commands in this window.</span></div>';
  const rowsHtml = graphify.rows.map((r) => {
    const tot = r.graphify + r.grep;
    const gPct = tot > 0 ? (r.graphify / tot) * 100 : 0;
    const rPct = tot > 0 ? (r.grep / tot) * 100 : 0;
    const gBar = r.graphify > 0
      ? `<i style="width:${gPct.toFixed(2)}%;background:var(--seq-3)" data-tip="${esc(`${r.role}: ${F.n(r.graphify)} graphify`)}"></i>`
      : '';
    const rBar = r.grep > 0
      ? `<i style="width:${rPct.toFixed(2)}%;background:var(--ek5)" data-tip="${esc(`${r.role}: ${F.n(r.grep)} grep`)}"></i>`
      : '';
    return `<div class="row">`
      + `<span style="width:130px;flex:none" class="grow"><i class="cliDot" style="background:${roleC(r.role)};margin-right:6px"></i>${esc(r.role)}</span>`
      + `<span style="flex:1;height:10px;display:flex;background:var(--grid);border-radius:4px;overflow:hidden;gap:1px">${gBar}${rBar}</span>`
      + `<span style="width:90px;text-align:right;font-variant-numeric:tabular-nums">${F.n(r.graphify)} / ${F.n(r.grep)}</span>`
      + `</div>`;
  }).join('');
  return scrollBox([
    ['role', 'width:130px;flex:none'],
    ['graphify vs grep', 'flex:1'],
    ['counts', 'width:90px;text-align:right'],
  ], rowsHtml, 300);
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveRules({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const win = state.win;
  if (liveRulesState.win !== win && !liveRulesState.loading && typeof ui.api === 'function') {
    liveRulesState = { win, data: liveRulesState.data, loading: true, error: null };
    ui.api(`/api/live-rules?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        liveRulesState = { win, data: await res.json(), loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        liveRulesState = { win, data: liveRulesState.data, loading: false, error: 'Failed to load live rules.' };
        onDataReady();
      });
  }

  const shaped = shapeLiveRules(liveRulesState.data);
  const vs = vsPreviousLabel(state);
  const k = shaped.kpis;
  const g = shaped.graphify;
  const graphifyFailed = liveRulesState.data != null && liveRulesState.data.graphify === null;
  const kpis = kpiStrip([
    { l: 'Guard blocks', cur: k.blocks, prev: k.prevBlocks, good: 'down', f: F.n },
    { l: 'Guard injects', cur: k.injects, prev: k.prevInjects, good: 'flat', f: F.n },
    { l: 'Guard errors', cur: k.guardErrors, prev: k.prevGuardErrors, good: 'down', f: F.n },
    { l: 'Guards never firing', cur: k.neverFiring, prev: k.prevNeverFiring, good: 'down', f: F.n },
    { l: 'Graphify share', cur: g.kpis.graphifyShare, prev: g.kpis.prevGraphifyShare, good: 'up', f: F.pct },
    {
      l: 'Blocked then used',
      cur: g.kpis.blockedUsed,
      prev: g.kpis.prevBlockedUsed,
      good: 'up',
      f: F.pct,
      sub: g.kpis.total > 0 ? `${F.n(g.kpis.followed)} of ${F.n(g.kpis.total)} blocks` : undefined,
    },
  ], vs);

  const hasGuards = shaped.guardRows.length > 0;
  const guardsPanel = panel({
    id: 'guards',
    t: 'Guard fires against runs',
    span: 12,
    help: 'Helps you: find guards that fire a lot (a prompt gap) and those that run thousands of times and never fire (cost without value). Each bar stacks blocks and injects on one linear scale; runs sit in their own grey column on a log scale, with the fire rate. Grain: Rollup by window.',
    tools: '<span class="mute">Grain: Rollup by window</span>',
    leg: legend([['block', 'var(--blk)'], ['inject', 'var(--inj)'], ['runs (own column, log scale)', 'var(--ghost)']]),
    draw: hasGuards ? (w) => drawGuards(w, shaped.guardRows) : undefined,
    html: hasGuards ? '' : '<div class="row"><span class="mute">No guards configured.</span></div>',
    table: [['guard', 'runs', 'fires', 'block', 'inject', 'fire rate'], ...shaped.guardRows.map((g) => [
      g.id, g.runs, g.fires, g.block, g.inject, g.runs ? `${((g.fires / g.runs) * 100).toFixed(2)}%` : '–',
    ])],
  }, queue, { lens: state.lens });

  const skippedNote = g.skippedOpencode > 0 ? ` (${F.n(g.skippedOpencode)} skipped)` : '';
  const graphifyPanel = panel({
    id: 'l-graphify',
    t: 'Graphify use by role',
    span: 12,
    help: `Helps you: see whether lead, implementer and reviewer run graphify affected / explain / path before they grep a code name, and whether a guard block makes them use it. Grain: Rollup by window. Counts come from session transcripts by script, no LLM judge; opencode sessions are not read${skippedNote}.`,
    tools: '<span class="mute">Grain: Rollup by window</span>',
    leg: legend([['graphify', 'var(--seq-3)'], ['grep on graph-node names', 'var(--ek5)']]),
    html: graphifyPanelHtml(g, graphifyFailed),
    table: [['role', 'graphify', 'grep', 'share'], ...g.rows.map((r) => [
      r.role, r.graphify, r.grep, r.share == null ? '–' : F.pct(r.share),
    ])],
  }, queue, { lens: state.lens });

  const findBars = shaped.findingCounts.map((f) => ({
    l: f.label,
    v: f.count,
    c: FKC[f.key],
    sub: shaped.findingsTotal > 0 ? F.pct(f.count / shaped.findingsTotal) : undefined,
  }));
  const findPanel = panel({
    id: 'l-find',
    t: 'Reviewer finding kinds',
    span: 12,
    help: 'Helps you: see which kinds of findings reviewers raise in this window so prompt or guard fixes target the top category. Grain: Rollup by window.',
    tools: `<span class="mute">${shaped.findingsTotal} findings across ${shaped.reviewCount} reviews · Grain: Rollup by window</span>`,
    leg: findingKindLegend(),
    html: shaped.findingsTotal > 0
      ? hbars(findBars, { f: F.n, lw: 130, vw: 90 })
      : '<div class="row"><span class="mute">No reviewer findings recorded in this window.</span></div>',
    table: [['kind', 'findings', 'share'], ...shaped.findingCounts.map((f) => [
      f.label, f.count, shaped.findingsTotal > 0 ? F.pct(f.count / shaped.findingsTotal) : '–',
    ])],
  }, queue, { lens: state.lens });

  return {
    say: liveRulesState.error || shaped.say,
    html: kpis + guardsPanel + graphifyPanel + findPanel,
  };
}

registerScreen('live', 'rules', renderLiveRules);
