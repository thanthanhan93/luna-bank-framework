// Bank UI dashboard shell and screen router. Used by: bin/feature/ui/main.mjs.
import { el, esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, lineChart, barChart, segBars, F } from '../core/charts.mjs';
import {
  TOPICS, LIVE_WINDOWS, AUDIT_PERIODS,
  createShellState, formatDashHash, parseDashHash, vsPreviousLabel, getScreen,
} from '../core/dashboard-shell.mjs';
import { setLiveCostData, resetLiveCostData, setLiveCostRefresh } from './live-cost.mjs';
import { setAuditRulesData, resetAuditRulesData, setAuditRulesRefresh, setAuditRulesCli } from './audit-rules.mjs';
import { setAuditMeasuresData, resetAuditMeasuresData, setAuditMeasuresRefresh, setAuditCurateData, resetAuditCurateData, setAuditCurateRefresh } from '../core/audit-cache.mjs';
import { setAuditCurateFunnelLayer } from './audit-curate.mjs';
import { setLiveQuotaRefresh } from './live-quota.mjs';
import { setLiveWorkersRefresh } from './live-workers.mjs';
import { setLiveReliabilityRefresh } from './live-reliability.mjs';
import { setAuditReliabilityRefresh } from './audit-reliability.mjs';
import { setLiveTasksRefresh } from './live-tasks.mjs';
import { setLiveOverviewRefresh } from './live-overview.mjs';
import { setLiveRulesRefresh } from './live-rules.mjs';
import { setLiveBankRefresh } from './live-bank.mjs';
import { setLiveCurateRefresh } from './live-curate.mjs';
import './audit-overview.mjs';
import './audit-tasks.mjs';
import './audit-workers.mjs';
import './audit-cost.mjs';
import './audit-bank.mjs';

/** @typedef {import('../core/dashboard-shell.mjs').DashLens} DashLens */
/** @typedef {import('../core/dashboard-shell.mjs').LiveWindow} LiveWindow */
/** @typedef {import('../core/dashboard-shell.mjs').AuditPeriod} AuditPeriod */
/** @typedef {{ onRunStarted?: (kind: 'snapshot' | 'curate') => void }} DashboardCallbacks */

/** @type {DashboardCallbacks} */
let cb = {};
const shellState = createShellState();
let tipBound = false;
/** @type {(() => void) | null} */
let stopChartResize = null;

/** @param {DashboardCallbacks} callbacks */
export function init(callbacks) {
  cb = callbacks;
}

/** @returns {import('../core/dashboard-shell.mjs').DashShellState} */
export const getDashState = () => shellState;

/**
 * @param {DashLens} lens
 * @param {string} topic
 */
export function setDashRoute(lens, topic) {
  shellState.lens = lens === 'audit' ? 'audit' : 'live';
  if (TOPICS.some(([k]) => k === topic)) shellState.topic = topic;
}

/**
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} drawQueue
 * @returns {{ say: string, html: string }}
 */
function defaultShellScreen(state, drawQueue) {
  const topicRow = TOPICS.find(([k]) => k === state.topic) || TOPICS[0];
  const vs = vsPreviousLabel(state);
  const lensTag = state.lens === 'live' ? 'Live lens (LBF-133)' : 'Audit lens (LBF-132)';
  const kpis = kpiStrip([
    { l: `${topicRow[1]} status`, v: 'Shell ready', tip: `${topicRow[1]} measures land in ${lensTag}` },
    { l: 'Active files', cur: ui.S.files.length, prev: null, f: F.n },
  ], vs);
  const pHtml = panel({
    id: `shell-${state.lens}-${state.topic}`,
    t: `${topicRow[1]} · ${state.lens === 'live' ? 'Live' : 'Audit'}`,
    span: 12,
    help: `inspect ${topicRow[1].toLowerCase()} in ${state.lens} mode; real measures attach via registerScreen().`,
    now: state.lens === 'audit' ? state.topic : undefined,
    html: `<div class="row"><span class="grow">Dashboard UI shell is active for <b>${esc(topicRow[1])}</b> (${esc(lensTag)}).</span><span class="mute">${esc(state.lens === 'live' ? state.win : state.per)}</span></div>`,
    table: [['topic', 'lens', 'window'], [topicRow[1], state.lens, state.lens === 'live' ? state.win : state.per]],
  }, drawQueue, { lens: state.lens });
  return { say: `${topicRow[1]} shell ready (${lensTag}).`, html: kpis + pHtml };
}

/** @type {Array<[(fn: () => void) => void, string, string]>} */
const TOPIC_REFRESH = [
  [setLiveCostRefresh, 'live', 'cost'],
  [setLiveReliabilityRefresh, 'live', 'reliability'],
  [setAuditReliabilityRefresh, 'audit', 'reliability'],
  [setAuditRulesRefresh, 'audit', 'rules'],
  [setLiveTasksRefresh, 'live', 'tasks'],
  [setLiveWorkersRefresh, 'live', 'workers'],
  [setLiveQuotaRefresh, 'live', 'workers'],
  [setLiveOverviewRefresh, 'live', 'overview'],
  [setLiveRulesRefresh, 'live', 'rules'],
  [setLiveBankRefresh, 'live', 'bank'],
  [setLiveCurateRefresh, 'live', 'curate'],
  [setAuditCurateRefresh, 'audit', 'curate'],
];
/** A late data refresh must not repaint the Dashboard over another view. */
const onDashRoute = () => typeof location === 'undefined' || parseDashHash(location.hash).isDash;
for (const [setRefresh, lens, topic] of TOPIC_REFRESH) {
  setRefresh(() => {
    if (shellState.lens === lens && shellState.topic === topic && ui.$('r') && onDashRoute()) dash();
  });
}

setAuditMeasuresRefresh(() => {
  if (shellState.lens === 'audit' && ui.$('r') && onDashRoute()) dash();
});

export { setLiveCostData, resetLiveCostData, setAuditRulesData, resetAuditRulesData, setAuditMeasuresData, resetAuditMeasuresData, setAuditCurateData, resetAuditCurateData };

function bindTooltip() {
  if (tipBound || !document.body || !document.addEventListener) return;
  tipBound = true;
  let tip = document.getElementById('mon-tip');
  if (!tip) {
    tip = el('div', null);
    tip.id = 'mon-tip';
    tip.hidden = true;
    document.body.append(tip);
  }
  const hide = () => { if (tip) tip.hidden = true; };
  document.addEventListener('mouseover', (e) => {
    const t = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target)?.closest?.('[data-tip]'));
    if (!t || !tip) { hide(); return; }
    tip.textContent = t.dataset.tip || '';
    tip.hidden = false;
  });
  document.addEventListener('mousemove', (e) => {
    if (!tip || tip.hidden) return;
    const x = Math.min((window?.innerWidth || 1000) - (tip.offsetWidth || 160) - 8, e.clientX + 14);
    const y = e.clientY + 18 + (tip.offsetHeight || 40) > (window?.innerHeight || 800) ? e.clientY - (tip.offsetHeight || 40) - 10 : e.clientY + 18;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  });
  document.addEventListener('focusin', (e) => {
    const t = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target)?.closest?.('[data-tip]'));
    if (!t || !tip) return;
    const r = t.getBoundingClientRect();
    tip.textContent = t.dataset.tip || '';
    tip.hidden = false;
    tip.style.left = Math.min((window?.innerWidth || 1000) - 330, r.left) + 'px';
    tip.style.top = (r.bottom + 6) + 'px';
  });
  document.addEventListener('focusout', hide);
}

/**
 * @param {HTMLElement} root
 * @param {import('../core/charts.mjs').PanelSpec[]} drawQueue
 */
function renderCharts(root, drawQueue) {
  stopChartResize?.();
  stopChartResize = null;
  /** @type {Map<string, number>} */
  const lastW = new Map();
  /** @type {Array<{ spec: import('../core/charts.mjs').PanelSpec, box: Element }>} */
  const boxes = [];
  /** @param {import('../core/charts.mjs').PanelSpec} spec @param {Element} box */
  const drawBox = (spec, box) => {
    if (!spec.draw) return;
    const w = Math.max(120, Math.floor(box.clientWidth || 560));
    if (lastW.get(spec.id) === w) return;
    lastW.set(spec.id, w);
    box.innerHTML = spec.draw(w);
  };
  for (const spec of drawQueue) {
    if (!spec.draw) continue;
    const box = root.querySelector(`[data-v="${spec.id}"]`);
    if (!box) continue;
    boxes.push({ spec, box });
    drawBox(spec, box);
  }
  if (!boxes.length) return;
  const redraw = () => {
    for (const { spec, box } of boxes) drawBox(spec, box);
  };
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(redraw);
    for (const { box } of boxes) ro.observe(box);
    stopChartResize = () => ro.disconnect();
  } else if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', redraw);
    stopChartResize = () => window.removeEventListener('resize', redraw);
  }
}

export function dash() {
  bindTooltip();
  const root = el('div', null, 'dash mon-shell');

  const lensSeg = el('div', null, 'seg lens');
  lensSeg.id = 'mon-lens';
  lensSeg.setAttribute('role', 'group');
  lensSeg.setAttribute('aria-label', 'Lens');
  for (const [k, label] of /** @type {const} */ ([['live', 'Live'], ['audit', 'Audit']])) {
    const b = el('button', label);
    b.setAttribute('type', 'button');
    b.setAttribute('data-lens', k);
    b.setAttribute('aria-pressed', String(shellState.lens === k));
    b.onclick = () => {
      shellState.lens = k;
      const nextHash = formatDashHash(shellState.lens, shellState.topic);
      if (typeof location !== 'undefined' && location.hash !== '#' + nextHash) {
        location.hash = nextHash;
      } else {
        dash();
      }
    };
    lensSeg.append(b);
  }

  const winSeg = el('div', null, 'seg');
  winSeg.id = 'mon-wins';
  winSeg.setAttribute('role', 'group');
  winSeg.setAttribute('aria-label', shellState.lens === 'live' ? 'Window' : 'Period');
  const shortLiveWin = shellState.lens === 'live' && (shellState.topic === 'cost' || shellState.topic === 'tasks');
  if (shortLiveWin && shellState.win !== 'today' && shellState.win !== '7d') shellState.win = 'today';
  const choices = shortLiveWin ? LIVE_WINDOWS.slice(0, 2) : (shellState.lens === 'live' ? LIVE_WINDOWS : AUDIT_PERIODS);
  for (const [k, label] of choices) {
    const active = (shellState.lens === 'live' ? shellState.win : shellState.per) === k;
    const b = el('button', label);
    b.setAttribute('type', 'button');
    b.setAttribute('data-win', k);
    b.setAttribute('aria-pressed', String(active));
    b.onclick = () => {
      if (shellState.lens === 'live') shellState.win = /** @type {LiveWindow} */ (k);
      else shellState.per = /** @type {AuditPeriod} */ (k);
      dash();
    };
    winSeg.append(b);
  }

  const body = el('div', null, 'mon-body');
  const rail = el('nav', null, 'mon-rail');
  rail.id = 'mon-rail';
  rail.setAttribute('aria-label', 'Topics');
  rail.append(lensSeg);
  for (const [k, label] of TOPICS) {
    const a = el('a', null);
    a.setAttribute('href', `#${formatDashHash(shellState.lens, k)}`);
    a.setAttribute('data-topic', k);
    if (shellState.topic === k) a.setAttribute('aria-current', 'page');
    a.append(el('span', label, 'nm'));
    a.onclick = (e) => {
      e?.preventDefault?.();
      shellState.topic = k;
      const nextHash = formatDashHash(shellState.lens, k);
      if (typeof location !== 'undefined' && location.hash !== '#' + nextHash) {
        location.hash = nextHash;
      } else {
        dash();
      }
    };
    rail.append(a);
  }

  const main = el('div', null, 'mon-main');
  /** @type {import('../core/charts.mjs').PanelSpec[]} */
  const drawQueue = [];
  const custom = getScreen(shellState.lens, shellState.topic);
  const screen = custom ? custom({ state: shellState, drawQueue }) : defaultShellScreen(shellState, drawQueue);
  const topicLabel = (TOPICS.find(([k]) => k === shellState.topic) || TOPICS[0])[1];
  const heading = shellState.lens === 'audit' && shellState.topic === 'overview' ? 'Report card' : topicLabel;

  const head = el('div', null, 'mon-head');
  head.append(el('h1', heading), el('span', screen.say, 'say'), winSeg);
  const grid = el('div', null, 'mon-grid');
  grid.innerHTML = screen.html;

  for (const tb of grid.querySelectorAll?.('button[data-tbl]') || []) {
    /** @type {HTMLButtonElement} */ (tb).onclick = () => {
      const pid = tb.getAttribute('data-tbl');
      const pn = pid ? grid.querySelector(`#p-${pid}`) : null;
      if (!pn) return;
      const on = !pn.classList.contains('showtbl');
      pn.classList.toggle('showtbl', on);
      tb.setAttribute('aria-pressed', String(on));
    };
  }
  for (const cu of grid.querySelectorAll?.('button[data-cu]') || []) {
    /** @type {HTMLButtonElement} */ (cu).onclick = () => {
      const next = cu.getAttribute('data-cu') === 'tok' ? 'tok' : 'usd';
      if (shellState.costUnit !== next) {
        shellState.costUnit = next;
        dash();
      }
    };
  }
  for (const mx of grid.querySelectorAll?.('button[data-mix]') || []) {
    /** @type {HTMLButtonElement} */ (mx).onclick = () => {
      const next = mx.getAttribute('data-mix') === 'tok' ? 'tok' : 'share';
      if (shellState.mixMode !== next) {
        shellState.mixMode = next;
        dash();
      }
    };
  }
  for (const fc of grid.querySelectorAll?.('button[data-fcli]') || []) {
    /** @type {HTMLButtonElement} */ (fc).onclick = () => {
      setAuditRulesCli(fc.getAttribute('data-fcli') || 'all');
      dash();
    };
  }
  for (const fl of grid.querySelectorAll?.('button[data-funl]') || []) {
    /** @type {HTMLButtonElement} */ (fl).onclick = () => {
      setAuditCurateFunnelLayer(fl.getAttribute('data-funl') || 'knowledge');
      dash();
    };
  }

  for (const rb of grid.querySelectorAll?.('button[data-run-kind]') || []) {
    const btn = /** @type {HTMLButtonElement} */ (rb);
    const kind = /** @type {'snapshot' | 'curate'} */ (btn.getAttribute('data-run-kind'));
    const status = btn.parentElement?.querySelector?.('.needs-you-status') || null;
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Starting…';
      if (status) { status.textContent = ''; status.classList.remove('err'); }
      try {
        const res = await ui.api(`/api/run-bg?kind=${encodeURIComponent(kind)}`, 'POST');
        const raw = await res.text().catch(() => '');
        /** @type {{ started?: boolean, reason?: string, message?: string } | null} */
        let resBody = null;
        if (raw.trim().startsWith('{')) {
          try { resBody = JSON.parse(raw); } catch (err) { console.error(err); }
        }
        if (res.ok && resBody?.started) {
          btn.textContent = 'Started';
          if (status) status.textContent = 'Running in background';
          if (ui.S.freshness?.[kind]) ui.S.freshness[kind].running = true;
          cb.onRunStarted?.(kind);
        } else {
          btn.disabled = false;
          btn.textContent = 'Run now';
          if (status) {
            status.textContent = resBody?.message || (resBody?.reason ? `Skipped: ${resBody.reason}` : raw) || `Failed (${res.status})`;
            status.classList.add('err');
          }
        }
      } catch (e) {
        btn.disabled = false;
        btn.textContent = 'Run now';
        if (status) {
          status.textContent = e instanceof Error ? e.message : String(e);
          status.classList.add('err');
        }
      }
    };
  }

  main.append(head, grid);
  body.append(rail, main);
  root.append(body);

  ui.$('r').replaceChildren(root);
  renderCharts(root, drawQueue);
  for (const pt of root.querySelectorAll?.('.prtick') || []) {
    /** @type {HTMLElement} */ (pt).onclick = () => {
      const pick = root.querySelector('#prpick');
      const label = pt.getAttribute('data-pr');
      if (pick && label) pick.textContent = `Pinned: ${label}`;
    };
  }
}

export { lineChart, barChart, segBars };
