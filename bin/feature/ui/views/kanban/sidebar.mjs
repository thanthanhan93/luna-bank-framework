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
  stopQuestionsPoll();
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

/** @type {ReturnType<typeof setInterval> | null} */
let pollTimer = null;
let badgeSig = '';
let focusHooked = false;

/** @returns {void} */
export function stopQuestionsPoll() {
  if (pollTimer && typeof clearInterval === 'function') clearInterval(pollTimer);
  pollTimer = null;
}

/** Focused question key `proj#n` and per-question selected option letter. */
const qui = { focus: '', sel: /** @type {Record<string, string>} */ ({}), free: /** @type {Record<string, boolean>} */ ({}), draft: /** @type {Record<string, string>} */ ({}), err: /** @type {Record<string, string>} */ ({}), busy: false, done: /** @type {any[]} */ ([]) };
const qkey = (/** @type {QuestionRow} */ q) => `${q.proj}#${q.n}`;

/**
 * @param {QuestionRow} q
 * @param {string} answer
 * @returns {Promise<void>}
 */
export async function submitAnswer(q, answer) {
  if (qui.busy) return;
  qui.busy = true;
  let res;
  try {
    res = await ui.api(`/api/questions/answer?proj=${encodeURIComponent(q.proj)}&n=${q.n}&answer=${encodeURIComponent(answer)}`, 'POST');
  } finally {
    qui.busy = false;
  }
  if (!res.ok) {
    qui.err[qkey(q)] = `Answer failed: ${await res.text()}`;
    kb.questionsState.fetchedAt = 0;
    await ensureQuestionsLoaded();
    return;
  }
  delete qui.err[qkey(q)];
  delete qui.draft[qkey(q)];
  qui.focus = '';
  kb.questionsState.fetchedAt = 0;
  await ensureQuestionsLoaded();
}

/** @param {{ proj: string, item: string }} d @returns {Promise<void>} */
async function reopen(d) {
  await ui.api(`/api/questions/unskip?proj=${encodeURIComponent(d.proj)}&item=${encodeURIComponent(d.item)}`, 'POST');
  kb.questionsState.fetchedAt = 0;
  await ensureQuestionsLoaded();
}

/** @param {QuestionRow} q @returns {HTMLElement} */
function questionRow(q) {
  const r = el('div', null, 'q-row');
  r.tabIndex = 0;
  r.append(el('span', String(q.n), 'q-num'), el('span', q.key || q.item || '—', 'q-chip'), el('span', q.text, 'q-row-text'), el('span', questionAge(q.at, now()), 'q-card-age'));
  const open = () => { qui.focus = qkey(q); renderQuestions(); };
  r.onclick = open;
  r.onkeydown = (e) => { if (e.key === 'Enter') open(); };
  return r;
}

/** @param {QuestionRow} q @returns {HTMLElement} */
function questionCard(q) {
  const card = el('div', null, 'q-card q-focus');
  const rec = q.recLetter || '';
  const cur = qui.sel[qkey(q)] || rec;
  const head = el('div', null, 'q-card-head');
  head.append(el('span', String(q.n), 'q-num'), el('span', q.key || q.item || 'không gắn item', 'q-chip'), el('span', questionAge(q.at, now()), 'q-card-age'));
  card.append(head, el('div', q.text, 'q-card-text'));
  const tiles = el('div', null, 'q-tiles');
  for (const o of q.opts || []) {
    const t = el('button', null, 'q-tile' + (o.key === cur ? ' sel' : '') + (o.key === rec ? ' rec' : ''));
    t.setAttribute('type', 'button');
    const [label, ...cons] = o.text.split(' — ');
    const tx = el('span', null, 'q-tile-tx');
    tx.append(el('b', label), ...(cons.length ? [el('small', cons.join(' — '))] : []));
    t.append(el('span', o.key, 'q-tile-l'), tx);
    if (o.key === rec) t.append(el('span', '★ đề xuất', 'q-tile-rec'));
    t.onclick = () => { qui.sel[qkey(q)] = o.key; qui.free[qkey(q)] = false; renderQuestions(); };
    tiles.append(t);
  }
  card.append(tiles);
  const acts = el('div', null, 'q-acts');
  const other = el('button', 'Khác…', 'q-other');
  other.setAttribute('type', 'button');
  other.onclick = () => { qui.free[qkey(q)] = !qui.free[qkey(q)]; renderQuestions(); };
  const skip = el('button', '⤼ Bỏ qua', 'q-skip');
  skip.setAttribute('type', 'button');
  skip.title = 'Dispatcher không hỏi lại cho đến khi owner nhắc ticket';
  skip.onclick = () => { void submitAnswer(q, 'X'); };
  const ok = el('button', cur === rec ? `★ Chốt đề xuất (${cur})` : `Chốt ${cur}`, 'q-settle');
  ok.setAttribute('type', 'button');
  ok.onclick = () => { void submitAnswer(q, cur); };
  acts.append(other, skip, ok);
  card.append(acts);
  if (qui.err[qkey(q)]) card.append(el('div', qui.err[qkey(q)], 'qt-err-msg'));
  if (qui.free[qkey(q)]) {
    const free = el('div', null, 'q-free');
    const inp = document.createElement('input');
    inp.placeholder = 'Câu trả lời của bạn…';
    inp.value = qui.draft[qkey(q)] || '';
    inp.oninput = () => { qui.draft[qkey(q)] = inp.value; };
    const send = el('button', 'Gửi', 'q-free-send');
    send.setAttribute('type', 'button');
    send.onclick = () => { const v = inp.value.trim(); if (v) void submitAnswer(q, v); };
    free.append(inp, send);
    card.append(free);
  }
  return card;
}

/**
 * @param {QuestionRow[]} list
 * @returns {HTMLElement[]}
 */
function questionItemGroupsEls(list) {
  return buildQuestionItemGroups(list).map((g) => {
    const grp = el('div', null, 'q-item-grp');
    grp.append(el('div', `${g.hdrText} · ${g.qs.length}`, 'q-item-hdr'));
    for (const q of g.qs) grp.append(qkey(q) === qui.focus ? questionCard(q) : questionRow(q));
    return grp;
  });
}

/** @returns {HTMLElement | null} */
function questionTimeline() {
  if (!qui.done.length) return null;
  const box = el('div', null, 'q-tl');
  box.append(el('h4', 'Đã chốt'));
  for (const d of qui.done.slice(0, 20)) {
    const skipped = d.status === 'skipped';
    const ev = el('div', null, 'q-ev' + (skipped ? ' skipped' : ''));
    const l1 = el('div', null, 'q-ev-l1');
    l1.append(el('span', d.key || d.item || '—', 'q-chip'), el('span', d.text, 'q-ev-q'));
    const l2 = el('div', null, 'q-ev-l2');
    const opt = (d.options || []).find((/** @type {{ key: string }} */ o) => o.key === d.answer);
    l2.append(el('span', skipped ? 'Bỏ qua' : (opt ? `${d.answer}. ${opt.text}` : d.answer || '—'), 'q-ev-ans'), el('span', d.source || (skipped ? 'ui' : ''), 'q-src'), el('span', d.settledAt || d.at, 'q-card-age'));
    if (skipped && d.item) {
      const a = el('button', 'Mở lại', 'q-reopen');
      a.setAttribute('type', 'button');
      a.onclick = () => { void reopen(d); };
      l2.append(a);
    }
    ev.append(l1, l2);
    box.append(ev);
  }
  return box;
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
  if (typeof document !== 'undefined' && document.activeElement?.closest?.('.q-free')) return;
  if (kb.questionsState.error) {
    box.replaceChildren(el('div', kb.questionsState.error, 'qt-err-msg'));
    return;
  }
  if (!kb.questionsState.data) {
    box.replaceChildren(el('div', 'Loading questions...', 'q-empty'));
    return;
  }
  if (!count) {
    const tl0 = questionTimeline();
    box.replaceChildren(el('div', 'Không có câu hỏi nào đang chờ.', 'q-empty'), ...(tl0 ? [tl0] : []));
    return;
  }
  if (!filtered.some((q) => qkey(q) === qui.focus)) qui.focus = qkey(filtered[0]);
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
    const tl = questionTimeline();
    box.replaceChildren(...nodes, ...(tl ? [tl] : []));
    return;
  }
  const tl = questionTimeline();
  box.replaceChildren(...questionItemGroupsEls(filtered), ...(tl ? [tl] : []));
}

/** @returns {Promise<void>} */
export function ensureQuestionsLoaded() {
  if (!pollTimer && typeof setInterval === 'function') pollTimer = setInterval(() => { kb.questionsState.fetchedAt = 0; if (ui.$('sb-panel-questions')) void ensureQuestionsLoaded(); }, QUESTIONS_CACHE_MS);
  pollTimer?.unref?.();
  if (!focusHooked && typeof window !== 'undefined' && window.addEventListener) {
    focusHooked = true;
    window.addEventListener('focus', () => { kb.questionsState.fetchedAt = 0; if (ui.$('sb-panel-questions')) void ensureQuestionsLoaded(); });
  }
  if (kb.questionsState.inFlight) return kb.questionsState.inFlight;
  if (kb.questionsState.fetchedAt && now() - kb.questionsState.fetchedAt < QUESTIONS_CACHE_MS) {
    renderQuestions();
    return Promise.resolve();
  }
  kb.questionsState.inFlight = ui.api('/api/questions')
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      kb.questionsState.data = await res.json();
      const dres = await ui.api('/api/questions/done');
      qui.done = dres.ok ? (await dres.json()).rows.sort((/** @type {any} */ a, /** @type {any} */ b) => String(b.settledAt || b.at).localeCompare(String(a.settledAt || a.at))) : [];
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
      const sig = (kb.questionsState.data?.rows || []).map((r) => `${r.proj}#${r.n}`).join(',');
      if (sig !== badgeSig) { badgeSig = sig; cb.kanbanView?.(); }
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
  qBtn.setAttribute('type', 'button'); qBtn.setAttribute('id', 'rail-btn-questions'); qBtn.setAttribute('data-open-tab', 'questions'); qBtn.title = 'Pending questions';
  const qBadge = el('span', '0', 'rail-badge');
  qBadge.setAttribute('id', 'rail-q-count');
  qBtn.append(el('span', '\u2753'), qBadge);
  const qtBtn = /** @type {HTMLButtonElement} */ (el('button', null, 'rail-btn'));
  qtBtn.setAttribute('type', 'button'); qtBtn.setAttribute('id', 'rail-btn-quota'); qtBtn.setAttribute('data-open-tab', 'quota'); qtBtn.title = 'Account quota';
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
  tabQ.setAttribute('type', 'button'); tabQ.setAttribute('data-sb-tab', 'questions');
  const sbQCount = el('span', '0', 'sb-tab-count');
  sbQCount.setAttribute('id', 'sb-q-count');
  tabQ.append('Questions ', sbQCount);
  const tabQt = /** @type {HTMLButtonElement} */ (el('button', null, kanbanState.sidebarTab === 'quota' ? 'on' : ''));
  tabQt.setAttribute('type', 'button'); tabQt.setAttribute('data-sb-tab', 'quota');
  const sbQtDot = el('span', null, 'sb-tab-dot');
  sbQtDot.setAttribute('id', 'sb-quota-dot');
  sbQtDot.hidden = true;
  tabQt.append('Quota ', sbQtDot);
  tabs.append(tabQ, tabQt);
  const closeBtn = /** @type {HTMLButtonElement} */ (el('button', '\u2715', 'sb-close'));
  closeBtn.setAttribute('type', 'button'); closeBtn.setAttribute('id', 'sb-close'); closeBtn.title = 'Close sidebar'; closeBtn.setAttribute('aria-label', 'Close sidebar');
  sbHead.append(tabs, closeBtn);

  const pQuestions = el('div', null, 'sb-body' + (kanbanState.sidebarTab !== 'quota' ? ' active' : ''));
  pQuestions.setAttribute('id', 'sb-panel-questions');
  const pQuota = el('div', null, 'sb-body' + (kanbanState.sidebarTab === 'quota' ? ' active' : ''));
  pQuota.setAttribute('id', 'sb-panel-quota');
  const kquota = el('div');
  kquota.setAttribute('id', 'kquota');
  pQuota.append(kquota);
  const footQ = el('div', 'Trả lời tại đây hoặc trong chat: 1A chọn A · 1: <text> khác · 1X bỏ qua', 'sb-foot');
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
