// Bank UI kanban right sidebar (questions and quota panels). Used by: bin/feature/ui/views/kanban/board.mjs.
import { el } from '../../core/api.mjs';
import { ui } from '../../core/state.mjs';
import { kb } from '../../core/kanban-state.mjs';
import {
  QUOTA_CACHE_MS,
  QUESTIONS_CACHE_MS,
  QUOTA_CLI_LABELS,
  QUOTA_CLI_ORDER,
  hasHighQuota,
  formatQuotaReset,
  questionAge,
  buildQuestionItemGroups,
} from '../../core/kanban.mjs';

/** @typedef {import('../../core/kanban-state.mjs').QuotaSlot} QuotaSlot */
/** @typedef {import('../../core/kanban-state.mjs').QuotaRow} QuotaRow */
/** @typedef {import('../../core/kanban-state.mjs').QuestionRow} QuestionRow */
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
 * @param {QuestionRow[]} list
 * @returns {HTMLElement[]}
 */
function questionItemGroupsEls(list) {
  return buildQuestionItemGroups(list).map((g) => {
    const grp = el('div', null, 'q-item-grp');
    grp.append(el('div', g.hdrText, 'q-item-hdr'));
    for (const q of g.qs) {
      const card = el('div', null, 'q-card');
      card.append(el('div', q.text, 'q-card-text'));
      if (q.rec) card.append(el('div', q.rec, 'q-card-rec'));
      card.append(el('div', questionAge(q.at, now()), 'q-card-age'));
      grp.append(card);
    }
    return grp;
  });
}

/** @returns {void} */
export function renderQuestions() {
  const pjEl = /** @type {HTMLSelectElement | null} */ (ui.$('pj'));
  const pj = pjEl ? pjEl.value : '';
  const rows = Array.isArray(kb.questionsState.data?.rows) ? kb.questionsState.data.rows : [];
  const filtered = pj ? rows.filter((r) => r.proj === pj) : rows;
  const count = filtered.length;
  const railBadge = /** @type {HTMLElement | null} */ (ui.$('rail-q-count'));
  if (railBadge) {
    railBadge.textContent = String(count);
    railBadge.classList.toggle('empty', count === 0);
  }
  const sbBadge = /** @type {HTMLElement | null} */ (ui.$('sb-q-count'));
  if (sbBadge) sbBadge.textContent = String(count);
  const box = /** @type {HTMLElement | null} */ (ui.$('sb-panel-questions'));
  if (!box) return;
  if (kb.questionsState.error) {
    box.replaceChildren(el('div', kb.questionsState.error, 'qt-err-msg'));
    return;
  }
  if (!kb.questionsState.data) {
    box.replaceChildren(el('div', 'Loading questions...', 'q-empty'));
    return;
  }
  if (!count) {
    box.replaceChildren(el('div', 'Không có câu hỏi nào đang chờ.', 'q-empty'));
    return;
  }
  if (!pj) {
    /** @type {Map<string, QuestionRow[]>} */
    const byProj = new Map();
    for (const q of filtered) {
      let bucket = byProj.get(q.proj);
      if (!bucket) {
        bucket = [];
        byProj.set(q.proj, bucket);
      }
      bucket.push(q);
    }
    /** @type {HTMLElement[]} */
    const nodes = [];
    for (const [proj, list] of byProj.entries()) {
      const projGrp = el('div', null, 'q-proj-grp');
      projGrp.append(el('div', `${proj} · ${list.length}`, 'q-proj-hdr'));
      projGrp.append(...questionItemGroupsEls(list));
      nodes.push(projGrp);
    }
    box.replaceChildren(...nodes);
    return;
  }
  box.replaceChildren(...questionItemGroupsEls(filtered));
}

/** @returns {Promise<void>} */
export function ensureQuestionsLoaded() {
  if (kb.questionsState.inFlight) return kb.questionsState.inFlight;
  if (kb.questionsState.fetchedAt && now() - kb.questionsState.fetchedAt < QUESTIONS_CACHE_MS) {
    renderQuestions();
    return Promise.resolve();
  }
  kb.questionsState.inFlight = ui.api('/api/questions')
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      kb.questionsState.data = await res.json();
      kb.questionsState.error = null;
      kb.questionsState.fetchedAt = now();
    })
    .catch(() => {
      kb.questionsState.data = null;
      kb.questionsState.error = 'Failed to load questions.';
      kb.questionsState.fetchedAt = now();
    })
    .finally(() => {
      kb.questionsState.inFlight = null;
      renderQuestions();
    });
  return kb.questionsState.inFlight;
}

/**
 * @param {HTMLElement} root
 * @returns {[HTMLElement, HTMLElement]}
 */
export function kanbanSidebarEls(root) {
  const kanbanState = cb.getKanbanState?.() ?? { sidebarOpen: false, sidebarTab: 'questions' };
  const rail = el('aside', null, 'kanban-rail');
  rail.setAttribute('id', 'right-rail');
  rail.setAttribute('aria-label', 'Sidebar rail');
  const qBtn = /** @type {HTMLButtonElement} */ (el('button', null, 'rail-btn'));
  qBtn.type = 'button'; qBtn.setAttribute('id', 'rail-btn-questions'); qBtn.setAttribute('data-open-tab', 'questions'); qBtn.title = 'Pending questions';
  const qBadge = el('span', '0', 'rail-badge');
  qBadge.setAttribute('id', 'rail-q-count');
  qBtn.append(el('span', '\u2753'), qBadge);
  const qtBtn = /** @type {HTMLButtonElement} */ (el('button', null, 'rail-btn'));
  qtBtn.type = 'button'; qtBtn.setAttribute('id', 'rail-btn-quota'); qtBtn.setAttribute('data-open-tab', 'quota'); qtBtn.title = 'Account quota';
  const qtDot = el('span', null, 'rail-dot');
  qtDot.setAttribute('id', 'rail-quota-dot');
  qtDot.hidden = true;
  qtBtn.append(el('span', '\u25d4'), qtDot);
  rail.append(qBtn, qtBtn);

  const sb = el('aside', null, 'kanban-sidebar');
  sb.setAttribute('id', 'right-sidebar');
  sb.setAttribute('aria-label', 'Sidebar');
  const sbHead = el('div', null, 'sb-head');
  const tabs = el('div', null, 'sb-tabs');
  const tabQ = /** @type {HTMLButtonElement} */ (el('button', null, kanbanState.sidebarTab !== 'quota' ? 'on' : ''));
  tabQ.type = 'button'; tabQ.setAttribute('data-sb-tab', 'questions');
  const sbQCount = el('span', '0', 'sb-tab-count');
  sbQCount.setAttribute('id', 'sb-q-count');
  tabQ.append('Questions ', sbQCount);
  const tabQt = /** @type {HTMLButtonElement} */ (el('button', null, kanbanState.sidebarTab === 'quota' ? 'on' : ''));
  tabQt.type = 'button'; tabQt.setAttribute('data-sb-tab', 'quota');
  const sbQtDot = el('span', null, 'sb-tab-dot');
  sbQtDot.setAttribute('id', 'sb-quota-dot');
  sbQtDot.hidden = true;
  tabQt.append('Quota ', sbQtDot);
  tabs.append(tabQ, tabQt);
  const closeBtn = /** @type {HTMLButtonElement} */ (el('button', '\u2715', 'sb-close'));
  closeBtn.type = 'button'; closeBtn.setAttribute('id', 'sb-close'); closeBtn.title = 'Close sidebar'; closeBtn.setAttribute('aria-label', 'Close sidebar');
  sbHead.append(tabs, closeBtn);

  const pQuestions = el('div', null, 'sb-body' + (kanbanState.sidebarTab !== 'quota' ? ' active' : ''));
  pQuestions.setAttribute('id', 'sb-panel-questions');
  const pQuota = el('div', null, 'sb-body' + (kanbanState.sidebarTab === 'quota' ? ' active' : ''));
  pQuota.setAttribute('id', 'sb-panel-quota');
  const kquota = el('div');
  kquota.setAttribute('id', 'kquota');
  pQuota.append(kquota);
  const footQ = el('div', 'Trả lời bằng cách nói chuyện với dispatcher.', 'sb-foot');
  footQ.setAttribute('id', 'sb-foot-questions');
  footQ.hidden = kanbanState.sidebarTab === 'quota';
  sb.append(sbHead, pQuestions, pQuota, footQ);

  /** @param {'questions' | 'quota'} tab */
  const setTab = (tab) => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarTab = tab === 'quota' ? 'quota' : 'questions';
    cb.saveKanbanState?.();
    tabQ.classList.toggle('on', st.sidebarTab === 'questions');
    tabQt.classList.toggle('on', st.sidebarTab === 'quota');
    pQuestions.classList.toggle('active', st.sidebarTab === 'questions');
    pQuota.classList.toggle('active', st.sidebarTab === 'quota');
    footQ.hidden = st.sidebarTab === 'quota';
    if (st.sidebarTab === 'quota') ensureQuotaLoaded();
    else ensureQuestionsLoaded();
  };
  qBtn.onclick = () => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarOpen = true;
    st.sidebarTab = 'questions';
    cb.saveKanbanState?.();
    cb.kanbanView?.();
  };
  qtBtn.onclick = () => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarOpen = true;
    st.sidebarTab = 'quota';
    cb.saveKanbanState?.();
    cb.kanbanView?.();
  };
  tabQ.onclick = () => setTab('questions');
  tabQt.onclick = () => setTab('quota');
  closeBtn.onclick = () => {
    const st = cb.getKanbanState?.() ?? kanbanState;
    st.sidebarOpen = false;
    cb.saveKanbanState?.();
    cb.kanbanView?.();
  };
  root.classList.toggle('sidebar-open', !!kanbanState.sidebarOpen);
  return [rail, sb];
}
