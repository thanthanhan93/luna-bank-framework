// Bank UI kanban right sidebar (quota panel). Used by: bin/feature/ui/views/kanban/board.mjs.
import { el } from '../../core/api.mjs';
import { ui } from '../../core/state.mjs';
import { kb } from '../../core/kanban-state.mjs';
import {
  QUOTA_CACHE_MS,
  QUOTA_CLI_LABELS,
  QUOTA_CLI_ORDER,
  hasHighQuota,
  formatQuotaReset,
} from '../../core/kanban.mjs';

/** @typedef {import('../../core/kanban-state.mjs').QuotaSlot} QuotaSlot */
/** @typedef {import('../../core/kanban-state.mjs').QuotaRow} QuotaRow */
/**
 * @typedef {{
 *   kanbanView?: () => void,
 *   saveKanbanState?: () => void,
 *   getKanbanState?: () => { sidebarOpen?: boolean, sidebarTab?: string },
 *   now?: () => number,
 * }} SidebarCallbacks
 */

/** @type {SidebarCallbacks} */
let cb = {};

/**
 * @param {SidebarCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
}

/** @returns {number} */
const now = () => (cb.now ? cb.now() : Date.now());

/**
 * @param {string} label
 * @param {QuotaSlot | null | undefined} slot
 * @returns {HTMLElement}
 */
export function quotaBarRow(label, slot) {
  const wrap = el('div', null, 'qt-win');
  const row = el('div', null, 'qt-win-row');
  row.append(el('span', label, 'qt-lbl'));
  if (!slot || typeof slot.usedPercent !== 'number' || !Number.isFinite(slot.usedPercent)) {
    row.append(el('span', '—', 'qt-pct'), el('span', '', 'qt-reset'));
    const bar = el('div', null, 'qt-bar');
    const fill = el('i');
    fill.style.width = '0%';
    bar.append(fill);
    wrap.append(row, bar);
    return wrap;
  }
  const pct = Math.max(0, Math.min(100, Math.round(slot.usedPercent)));
  const cls = pct >= 90 ? 'full' : pct >= 50 ? 'warn' : 'ok';
  row.append(el('span', `${pct}%`, 'qt-pct ' + cls), el('span', formatQuotaReset(slot.resetsAt, now()), 'qt-reset'));
  const bar = el('div', null, 'qt-bar ' + cls);
  const fill = el('i');
  fill.style.width = pct + '%';
  bar.append(fill);
  wrap.append(row, bar);
  return wrap;
}

/**
 * @param {string} name
 * @param {string} msg
 * @returns {HTMLElement}
 */
export function quotaErrorCard(name, msg) {
  const card = el('div', null, 'qt-card qt-err');
  const nameRow = el('div', null, 'qt-acct-name');
  nameRow.append(el('span', name));
  card.append(nameRow, el('div', msg, 'qt-err-msg'));
  return card;
}

/** @returns {void} */
export function renderQuota() {
  const high = hasHighQuota(kb.quotaState.data);
  const railDot = /** @type {HTMLElement | null} */ (ui.$('rail-quota-dot'));
  if (railDot) railDot.hidden = !high;
  const tabDot = /** @type {HTMLElement | null} */ (ui.$('sb-quota-dot'));
  if (tabDot) tabDot.hidden = !high;
  const box = /** @type {HTMLElement | null} */ (ui.$('kquota'));
  if (!box) return;
  if (kb.quotaState.error) {
    box.replaceChildren(el('div', kb.quotaState.error, 'qt-err-msg'));
    return;
  }
  if (!kb.quotaState.data) {
    box.replaceChildren(el('div', 'Loading quota...', 'dash-empty'));
    return;
  }
  const rows = Array.isArray(kb.quotaState.data.rows) ? kb.quotaState.data.rows : [];
  /** @type {Map<string, QuotaRow[]>} */
  const byCli = new Map();
  for (const r of rows) {
    const k = r.cli || 'other';
    let list = byCli.get(k);
    if (!list) {
      list = [];
      byCli.set(k, list);
    }
    list.push(r);
  }
  const clis = [...QUOTA_CLI_ORDER.filter((k) => byCli.has(k)), ...[...byCli.keys()].filter((k) => !QUOTA_CLI_ORDER.includes(k))];
  if (!clis.length) {
    const errList = Object.values(kb.quotaState.data.errors || {}).filter(Boolean);
    box.replaceChildren(el('div', errList.length ? errList.join(' · ') : 'No quota data.', errList.length ? 'qt-err-msg' : 'dash-empty'));
    return;
  }
  /** @type {HTMLElement[]} */
  const nodes = [];
  for (const cli of clis) {
    const list = byCli.get(cli) ?? [];
    const grp = el('div', null, 'qt-grp');
    const hdr = el('div', null, 'qt-grp-hdr');
    hdr.append(el('span', QUOTA_CLI_LABELS[cli] || cli), el('span', `${list.length}`));
    grp.append(hdr);
    for (const r of list) {
      if (r.error) {
        grp.append(quotaErrorCard(r.name || 'unknown', r.error));
      } else {
        const card = el('div', null, 'qt-card');
        const nameRow = el('div', null, 'qt-acct-name');
        nameRow.append(el('span', r.name || 'unknown'));
        card.append(nameRow, quotaBarRow('5h', r.session), quotaBarRow('week', r.weekly));
        grp.append(card);
      }
    }
    nodes.push(grp);
  }
  const errors = kb.quotaState.data.errors || {};
  if (errors.agy && !byCli.has('agy')) nodes.push(quotaErrorCard('agy', errors.agy));
  if (errors.router && !byCli.has('claude') && !byCli.has('codex')) nodes.push(quotaErrorCard('9router', errors.router));
  box.replaceChildren(...nodes);
}

/** @returns {Promise<void>} */
export function ensureQuotaLoaded() {
  if (kb.quotaState.inFlight) return kb.quotaState.inFlight;
  if (kb.quotaState.fetchedAt && now() - kb.quotaState.fetchedAt < QUOTA_CACHE_MS) {
    renderQuota();
    return Promise.resolve();
  }
  kb.quotaState.inFlight = ui.api('/api/quota')
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      kb.quotaState.data = data;
      kb.quotaState.error = null;
      kb.quotaState.fetchedAt = now();
    })
    .catch(() => {
      kb.quotaState.data = null;
      kb.quotaState.error = 'Failed to load quota.';
      kb.quotaState.fetchedAt = now();
    })
    .finally(() => {
      kb.quotaState.inFlight = null;
      renderQuota();
    });
  return kb.quotaState.inFlight;
}

/**
 * @param {HTMLElement} root
 * @returns {[HTMLElement, HTMLElement]}
 */
export function kanbanSidebarEls(root) {
  const kanbanState = cb.getKanbanState?.() ?? { sidebarOpen: false, sidebarTab: 'quota' };
  const rail = el('aside', null, 'kanban-rail');
  rail.setAttribute('id', 'right-rail');
  rail.setAttribute('aria-label', 'Sidebar rail');
  const qtBtn = /** @type {HTMLButtonElement} */ (el('button', null, 'rail-btn'));
  qtBtn.setAttribute('type', 'button'); qtBtn.setAttribute('id', 'rail-btn-quota'); qtBtn.setAttribute('data-open-tab', 'quota'); qtBtn.title = 'Account quota';
  const qtDot = el('span', null, 'rail-dot');
  qtDot.setAttribute('id', 'rail-quota-dot');
  qtDot.hidden = true;
  qtBtn.append(el('span', '\u25d4'), qtDot);
  rail.append(qtBtn);

  const sb = el('aside', null, 'kanban-sidebar');
  sb.setAttribute('id', 'right-sidebar');
  sb.setAttribute('aria-label', 'Sidebar');
  const sbHead = el('div', null, 'sb-head');
  const tabs = el('div', null, 'sb-tabs');
  const tabQt = /** @type {HTMLButtonElement} */ (el('button', null, 'on'));
  tabQt.setAttribute('type', 'button'); tabQt.setAttribute('data-sb-tab', 'quota');
  const sbQtDot = el('span', null, 'sb-tab-dot');
  sbQtDot.setAttribute('id', 'sb-quota-dot');
  sbQtDot.hidden = true;
  tabQt.append('Quota ', sbQtDot);
  tabs.append(tabQt);
  const closeBtn = /** @type {HTMLButtonElement} */ (el('button', '\u2715', 'sb-close'));
  closeBtn.setAttribute('type', 'button'); closeBtn.setAttribute('id', 'sb-close'); closeBtn.title = 'Close sidebar'; closeBtn.setAttribute('aria-label', 'Close sidebar');
  sbHead.append(tabs, closeBtn);

  const pQuota = el('div', null, 'sb-body active');
  pQuota.setAttribute('id', 'sb-panel-quota');
  const kquota = el('div');
  kquota.setAttribute('id', 'kquota');
  pQuota.append(kquota);
  sb.append(sbHead, pQuota);

  qtBtn.onclick = () => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarOpen = true;
    st.sidebarTab = 'quota';
    cb.saveKanbanState?.();
    cb.kanbanView?.();
  };
  tabQt.onclick = () => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarTab = 'quota';
    cb.saveKanbanState?.();
    ensureQuotaLoaded();
  };
  closeBtn.onclick = () => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarOpen = false;
    cb.saveKanbanState?.();
    cb.kanbanView?.();
  };
  root.classList.toggle('sidebar-open', !!kanbanState.sidebarOpen);
  return [rail, sb];
}
