// Live account quota dashboard screen. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, hbars, stb, cliLegend, cliC, F } from '../core/charts.mjs';
import { formatQuotaReset } from '../core/kanban.mjs';
import { registerScreen } from '../core/dashboard-shell.mjs';

/** @typedef {{ usedPercent: number, resetsAt: string | number | null }} QuotaSlot */
/** @typedef {{ cli: string, id?: string, active?: boolean, name: string, session: QuotaSlot | null, weekly: QuotaSlot | null, error?: string }} QuotaRow */
/** @typedef {{ rows: QuotaRow[], errors?: { agy?: string, router?: string } }} QuotaPayload */
/** @typedef {import('../core/dashboard-shell.mjs').DashShellState} DashShellState */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

const HELP_TEXT = 'explain a quota stop: which account is near its 5h or weekly limit and when it resets. Grain: State.';
const NEAR_LIMIT_PCT = 90;
const WATCH_PCT = 75;

/** @type {{ loaded: boolean, data: QuotaPayload | null, loading: boolean, error: string | null }} */
let quotaState = { loaded: false, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/**
 * Register a callback invoked when async quota data finishes loading.
 *
 * @param {() => void} fn
 */
export function setLiveQuotaRefresh(fn) {
  onDataReady = fn;
}

/**
 * Seed quota data directly (used by tests).
 *
 * @param {QuotaPayload | null} data
 */
export function setLiveQuotaData(data) {
  quotaState = { loaded: true, data, loading: false, error: null };
}

export function resetLiveQuotaData() {
  quotaState = { loaded: false, data: null, loading: false, error: null };
}

/**
 * @param {string | number | null | undefined} resetsAt
 * @returns {string}
 */
function fmtReset(resetsAt) {
  if (resetsAt == null || resetsAt === '') return '';
  const iso = typeof resetsAt === 'number' ? new Date(resetsAt).toISOString() : resetsAt;
  return formatQuotaReset(iso);
}

/**
 * @param {QuotaRow} row
 * @returns {{ kind: 'ok' | 'watch' | 'act' | 'none', word: string }}
 */
function accountStatus(row) {
  if (row.error) return { kind: 'act', word: 'error' };
  const s = row.session?.usedPercent ?? -1;
  const w = row.weekly?.usedPercent ?? -1;
  const peak = Math.max(s, w);
  if (peak < 0) return { kind: 'none', word: 'no data' };
  if (peak >= NEAR_LIMIT_PCT) return { kind: 'act', word: 'near limit' };
  if (peak >= WATCH_PCT) return { kind: 'watch', word: 'watch' };
  return { kind: 'ok', word: 'ok' };
}

/**
 * @param {QuotaRow} row
 * @returns {string}
 */
function renderAccountBlock(row) {
  const st = accountStatus(row);
  const idHtml = row.id ? ` <code>${esc(row.id)}</code>` : '';
  const activeHtml = row.cli === 'agy' && row.active ? ' <span class="mchip"><b>active</b></span>' : '';
  const head = `<div class="row"><span class="grow"><b>${esc(row.cli)}</b> · ${esc(row.name)}${idHtml}${activeHtml}</span>${stb(st.kind, st.word)}</div>`;

  if (row.error) {
    return `${head}<div class="row"><span class="grow mute">${esc(row.error)}</span></div>`;
  }

  /** @type {Array<{ l: string, v: number, c: string, sub: string, tip: string }>} */
  const bars = [];
  if (row.session) {
    const reset = fmtReset(row.session.resetsAt);
    bars.push({
      l: 'Session (5h)',
      v: row.session.usedPercent,
      c: cliC(row.cli),
      sub: reset ? `resets ${reset}` : '',
      tip: `${row.name} session (5h): ${Math.round(row.session.usedPercent)}%${reset ? `, resets ${reset}` : ''}`,
    });
  }
  if (row.weekly) {
    const reset = fmtReset(row.weekly.resetsAt);
    bars.push({
      l: 'Weekly (7d)',
      v: row.weekly.usedPercent,
      c: cliC(row.cli),
      sub: reset ? `resets ${reset}` : '',
      tip: `${row.name} weekly (7d): ${Math.round(row.weekly.usedPercent)}%${reset ? `, resets ${reset}` : ''}`,
    });
  }

  const body = bars.length
    ? hbars(bars, { f: (v) => `${Math.round(v)}%`, max: 100, lw: 96, vw: 130 })
    : '<div class="row"><span class="mute">No quota slots reported.</span></div>';
  return head + body;
}

/** @param {DashShellState} state */
function refreshRenderedScreen(state) {
  const root = ui.$?.('r');
  const grid = root?.querySelector?.('.mon-grid');
  if (!grid || !grid.querySelector?.('#p-live-quota-status')) return;
  const next = renderLiveQuota({ state, drawQueue: [] });
  grid.innerHTML = next.html;
  const sayEl = root.querySelector?.('.mon-head .say');
  if (sayEl) sayEl.textContent = next.say;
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
}

/**
 * @param {{ state: DashShellState, drawQueue: PanelSpec[], span?: number }} opts
 * @returns {{ panelHtml: string, rows: QuotaRow[], nearLimit: number, loading: boolean, error: string | null }}
 */
export function renderQuotaPanel({ state, drawQueue, span = 12 }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  if (!quotaState.loaded && !quotaState.loading && typeof ui.api === 'function') {
    quotaState = { loaded: false, data: null, loading: true, error: null };
    ui.api('/api/quota')
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        const json = /** @type {QuotaPayload} */ (await res.json());
        quotaState = { loaded: true, data: json, loading: false, error: null };
        refreshRenderedScreen(state);
        onDataReady();
      })
      .catch(() => {
        quotaState = { loaded: true, data: null, loading: false, error: 'Failed to load account quota.' };
        refreshRenderedScreen(state);
        onDataReady();
      });
  }

  if (quotaState.loading || !quotaState.data) {
    const msg = quotaState.error || 'Reading account quotas…';
    const panelHtml = panel({
      id: 'live-quota-status',
      t: 'Account quota',
      span,
      help: HELP_TEXT,
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    return { panelHtml, rows: [], nearLimit: 0, loading: true, error: quotaState.error };
  }

  const rows = Array.isArray(quotaState.data.rows) ? quotaState.data.rows : [];
  const errors = quotaState.data.errors || {};
  const errEntries = Object.entries(errors).filter(([, v]) => Boolean(v));
  const nearLimit = rows.filter(
    (r) => (r.session?.usedPercent ?? -1) >= NEAR_LIMIT_PCT || (r.weekly?.usedPercent ?? -1) >= NEAR_LIMIT_PCT,
  ).length;

  const errorLines = errEntries
    .map(([src, msg]) => `<div class="row">${stb('act', src)}<span class="grow mute">${esc(msg)}</span></div>`)
    .join('');

  const bodyHtml = (rows.length ? rows.map(renderAccountBlock).join('') : '<div class="row"><span class="mute">No accounts tracked.</span></div>') + errorLines;

  const panelHtml = panel({
    id: 'live-quota',
    t: 'Account quota',
    span,
    help: HELP_TEXT,
    leg: cliLegend(),
    html: bodyHtml,
    table: () => [
      ['CLI', 'Account', 'ID', 'Active', 'Session %', 'Session resets', 'Weekly %', 'Weekly resets', 'Status'],
      ...rows.map((r) => [
        r.cli,
        r.name,
        r.id || '–',
        r.active ? 'active' : '',
        r.session ? `${Math.round(r.session.usedPercent)}%` : '–',
        r.session ? (fmtReset(r.session.resetsAt) || '–') : '–',
        r.weekly ? `${Math.round(r.weekly.usedPercent)}%` : '–',
        r.weekly ? (fmtReset(r.weekly.resetsAt) || '–') : '–',
        r.error ? `error: ${r.error}` : accountStatus(r).word,
      ]),
    ],
  }, queue, { lens: state.lens });

  return { panelHtml, rows, nearLimit, loading: false, error: null };
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveQuota({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const { panelHtml, rows, nearLimit, loading, error } = renderQuotaPanel({ state, drawQueue: queue, span: 12 });

  if (loading) {
    const msg = error || 'Reading account quotas…';
    const kpis = kpiStrip([
      { l: 'Accounts tracked', v: '–' },
      { l: 'Near limit (>=90%)', v: '–' },
      { l: 'Highest session', v: '–' },
    ]);
    return { say: msg, html: kpis + panelHtml };
  }

  const errors = quotaState.data?.errors || {};
  const errEntries = Object.entries(errors).filter(([, v]) => Boolean(v));
  const sessionPcts = rows
    .map((r) => r.session?.usedPercent)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const maxSession = sessionPcts.length ? Math.max(.../** @type {number[]} */ (sessionPcts)) : null;

  const kpis = kpiStrip([
    {
      l: 'Accounts tracked',
      cur: rows.length,
      prev: null,
      f: F.n,
      sub: errEntries.length ? `${errEntries.length} source error${errEntries.length === 1 ? '' : 's'}` : `${rows.filter((r) => !r.error).length} ok`,
    },
    {
      l: 'Near limit (>=90%)',
      cur: nearLimit,
      prev: null,
      f: F.n,
      sub: nearLimit > 0 ? 'session or weekly >=90%' : 'none >=90%',
    },
    {
      l: 'Highest session',
      v: maxSession == null ? '–' : `${Math.round(maxSession)}%`,
      sub: '5h window',
    },
  ]);

  const say = `${rows.length} account${rows.length === 1 ? '' : 's'} tracked · ${nearLimit} near limit`;
  return { say, html: kpis + panelHtml };
}

registerScreen('live', 'workers', renderLiveQuota);
