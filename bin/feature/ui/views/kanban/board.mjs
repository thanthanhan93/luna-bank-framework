// Bank UI kanban board view, state persistence, and responsive rail layout. Used by: bin/feature/ui/main.mjs.
import { el } from '../../core/api.mjs';
import { chip, KANBAN_STATES, itemStateOf } from '../../core/chips.mjs';
import { itemIdOf, isBacklogItem } from '../../core/files.mjs';
import { ui } from '../../core/state.mjs';
import { kb } from '../../core/kanban-state.mjs';
import {
  DONE_DAYS,
  kanbanStorageKey,
  serializeKanbanState,
  parseKanbanState,
  shouldNarrowSidebar,
  isColRail,
  isRecentDone,
  finishSortMs,
  formatDoneFinish,
  groupDoneItems,
  ghStaleAge,
} from '../../core/kanban.mjs';
import { baseSort, filterFiles } from '../files.mjs';
import {
  renderQuota,
  ensureQuotaLoaded,
  renderQuestions,
  ensureQuestionsLoaded,
  kanbanSidebarEls,
  init as initSidebar,
} from './sidebar.mjs';
import { moveCard, blockedPromptEl, init as initDrawer } from './drawer.mjs';
import { popEl } from './worker-box.mjs';
import { kanbanCard, init as initCard } from './card.mjs';

/** @typedef {import('../../core/files.mjs').UiFile} UiFile */
/** @typedef {{ home?: () => void, load?: () => Promise<void>, now?: () => number }} BoardCallbacks */

/** @type {BoardCallbacks} */
let cb = {};

/** @type {WeakSet<object>} */
const boundWins = new WeakSet();

/** @returns {void} */
export function saveKanbanState() {
  if (!ui.S.bank) return;
  try { localStorage.setItem(kanbanStorageKey(ui.S.bank), serializeKanbanState(kb.kanbanState)); } catch {}
}

/** @returns {void} */
export function restoreKanbanState() {
  if (!ui.S.bank || kb.kanbanBank === ui.S.bank) return;
  kb.kanbanBank = ui.S.bank;
  let raw = '';
  try { raw = localStorage.getItem(kanbanStorageKey(ui.S.bank)) || ''; } catch {}
  kb.kanbanState = parseKanbanState(raw);
}

/** @returns {boolean} */
export const isSidebarNarrow = () =>
  shouldNarrowSidebar(kb.kanbanState.sidebarOpen, typeof window !== 'undefined' ? window.innerWidth : undefined);

/**
 * @param {BoardCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
  initSidebar({ kanbanView, saveKanbanState, getKanbanState: () => kb.kanbanState, now: callbacks.now ?? (() => Date.now()) });
  initDrawer({ kanbanView, saveKanbanState, getKanbanState: () => kb.kanbanState, load: callbacks.load });
  initCard({ kanbanView, saveKanbanState, getKanbanState: () => kb.kanbanState });
  kb.lastSidebarNarrow = isSidebarNarrow();
  if (typeof window !== 'undefined' && window.addEventListener && !boundWins.has(window)) {
    boundWins.add(window);
    window.addEventListener('resize', () => {
      const next = isSidebarNarrow();
      if (next === kb.lastSidebarNarrow) return;
      kb.lastSidebarNarrow = next;
      if (location.hash === '#kanban' && kb.kanbanState.sidebarOpen) kanbanView();
    });
  }
}

/** @returns {void} */
export function kanbanView() {
  kb.lastSidebarNarrow = isSidebarNarrow();
  const pj = ui.$('pj').value;
  const allItems = baseSort(filterFiles('kanban'));
  const parents = [...new Set(allItems.map((f) => f.parent).filter(/** @returns {p is string} */ (p) => Boolean(p)))].sort((a, b) => a.localeCompare(b));
  const activeParent = parents.includes(kb.kanbanState.parent) ? kb.kanbanState.parent : '';
  const scoped = activeParent ? allItems.filter((f) => f.parent === activeParent) : allItems;
  const list = kb.kanbanState.stale ? scoped.filter((f) => f.idleTier) : scoped;
  const openCount = list.filter((f) => itemStateOf(f) !== 'done').length;
  const blocked = list.filter((f) => f.status === 'blocked').length;

  const openIds = new Set(ui.S.files.filter((x) => isBacklogItem(x) && itemStateOf(x) !== 'done').map(itemIdOf));
  const ghAge = ghStaleAge(allItems);

  const v = el('div', null, 'kanban'), main = el('div', null, 'kanban-main'), head = el('div', null, 'kanban-head'), left = el('div', null, 'kanban-head-left'), right = el('div', null, 'kanban-head-right');
  const grpSel = /** @type {HTMLSelectElement} */ (el('select', null, 'kb-grp'));
  grpSel.setAttribute('aria-label', 'Group cards');
  const grpParent = /** @type {HTMLOptionElement} */ (el('option', 'group by parent')); grpParent.value = 'parent';
  const grpNone = /** @type {HTMLOptionElement} */ (el('option', 'no grouping')); grpNone.value = 'none';
  grpSel.append(grpParent, grpNone);
  grpSel.value = kb.kanbanState.group;
  grpSel.onchange = () => { kb.kanbanState.group = grpSel.value === 'none' ? 'none' : 'parent'; saveKanbanState(); kanbanView(); };

  const parSel = /** @type {HTMLSelectElement} */ (el('select', null, 'kb-par' + (activeParent ? ' on' : '')));
  parSel.setAttribute('aria-label', 'Filter by parent');
  const parAll = /** @type {HTMLOptionElement} */ (el('option', 'parent: all')); parAll.value = '';
  parSel.append(parAll);
  for (const p of parents) { const opt = /** @type {HTMLOptionElement} */ (el('option', p)); opt.value = p; parSel.append(opt); }
  parSel.value = activeParent;
  parSel.onchange = () => { kb.kanbanState.parent = parSel.value; saveKanbanState(); kanbanView(); };

  const x = /** @type {HTMLButtonElement} */ (el('button', '\u2715', 'btn'));
  x.title = 'Back to dashboard'; x.setAttribute('aria-label', 'Back to dashboard'); x.onclick = cb.home ?? null;
  const staleCb = /** @type {HTMLInputElement} */ (el('input')); staleCb.type = 'checkbox';
  const staleTog = el('label', '', 'kb-stale');
  staleTog.append(staleCb, 'stale only');
  staleCb.checked = !!kb.kanbanState.stale;
  staleTog.onclick = (ev) => ev.stopPropagation();
  staleCb.onchange = () => { kb.kanbanState.stale = staleCb.checked; saveKanbanState(); kanbanView(); };
  left.append(el('h2', 'Kanban'), el('span', `${openCount} open`, 'badge'), pj ? chip(pj, pj === 'global' ? 'chip-global' : '') : chip('all projects'), grpSel, parSel, staleTog);
  if (ghAge) {
    const gw = el('span', null, 'gh-warn has-pop');
    gw.tabIndex = 0;
    gw.append(el('span', `\u26a0 PR status ${ghAge} old (GitHub sync failed)`), popEl('GitHub sync stale', `PR open/merged/checks badges are cached from ${ghAge} ago because the last GitHub sync failed.`, 'pop pop-right pop-down'));
    right.append(gw);
  }
  right.append(x);
  head.append(left, right);
  const note = list.length ? [`${openCount} open`, blocked ? `${blocked} blocked` : ''].filter(Boolean).join(' · ') : 'No backlog items.';
  main.append(head, el('div', note, 'hnote'));

  /** @type {HTMLInputElement | null} */
  let focusPromptInput = null;
  const board = el('div', null, 'kanban-board');
  for (const st of KANBAN_STATES) {
    const colItems = list.filter((f) => itemStateOf(f) === st);
    const recentItems = st === 'done' ? colItems.filter(isRecentDone) : colItems;
    const visibleItems = st === 'done' && !kb.showAllDone ? recentItems : colItems;
    const rail = isColRail(st, visibleItems.length, kb.kanbanState.cols, isSidebarNarrow());
    const col = el('section', null, 'kanban-col' + (rail ? ' rail' : ''));
    col.setAttribute('data-state', st);
    col.setAttribute('aria-label', st);
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('drop'); };
    col.ondragleave = (e) => { if (!col.contains(/** @type {Node | null} */ (e.relatedTarget))) col.classList.remove('drop'); };
    col.ondrop = (e) => { e.preventDefault(); col.classList.remove('drop'); moveCard(e.dataTransfer?.getData('text/plain') || '', st); };
    if (rail) col.title = visibleItems.length === 0 && !Object.prototype.hasOwnProperty.call(kb.kanbanState.cols, st) ? 'Empty: auto-rail' : 'Click to expand';
    col.onclick = () => {
      if (!col.classList.contains('rail')) return;
      kb.kanbanState.cols[st] = false;
      saveKanbanState();
      col.classList.remove('rail');
      col.title = '';
    };

    const ch = el('div', null, 'kanban-col-head');
    const badgeText = st === 'done' && !kb.showAllDone && colItems.length > recentItems.length
      ? `${recentItems.length} / ${DONE_DAYS}d`
      : String(visibleItems.length);
    const colX = /** @type {HTMLButtonElement} */ (el('button', '\u2715', 'x'));
    colX.type = 'button'; colX.title = 'Collapse column'; colX.setAttribute('aria-label', 'Collapse ' + st);
    colX.onclick = (ev) => {
      ev.stopPropagation();
      kb.kanbanState.cols[st] = true;
      saveKanbanState();
      col.classList.add('rail');
      col.title = 'Click to expand';
    };
    ch.append(el('span', null, 'kanban-col-dot'), el('span', st), el('span', badgeText, 'badge'), colX);

    const body = el('div', null, 'kanban-list');
    if (st === 'blocked' && kb.pendingBlockedPrompt) {
      const target = ui.S.files.find((item) => item.p === kb.pendingBlockedPrompt?.p);
      if (target && itemStateOf(target) !== 'blocked') {
        const { wrap, input } = blockedPromptEl(kb.pendingBlockedPrompt.p);
        body.append(wrap);
        focusPromptInput = input;
      } else {
        kb.pendingBlockedPrompt = null;
      }
    }
    if (!visibleItems.length) {
      if (!(st === 'done' && colItems.length > 0) && !(st === 'blocked' && kb.pendingBlockedPrompt)) body.append(el('div', 'none', 'dash-empty'));
    } else if (st === 'done') {
      if (kb.kanbanState.group === 'parent') {
        for (const g of groupDoneItems(visibleItems, openIds)) {
          const hdr = el('div', null, 'done-grp-hdr');
          const lbl = g.parent ? `\u25be ${g.parent} (${g.items.length})` : `\u25be ${g.items[0]?.key || g.key} (no parent)`;
          const lblEl = el('span', lbl);
          lblEl.title = lbl;
          hdr.append(lblEl);
          const { mmdd } = formatDoneFinish(g);
          if (g.parent && g.parentOpen) {
            hdr.append(el('span', mmdd ? `latest ${mmdd}, parent open` : 'parent open', 'done-grp-meta done-grp-open'));
          } else if (mmdd) {
            hdr.append(el('span', `done ${mmdd}`, 'done-grp-meta'));
          }
          body.append(hdr);
          for (const f of g.items) body.append(kanbanCard(f));
        }
      } else {
        const sortedDone = [...visibleItems].sort((a, b) => finishSortMs(b) - finishSortMs(a) || itemIdOf(a).localeCompare(itemIdOf(b)));
        for (const f of sortedDone) body.append(kanbanCard(f));
      }
    } else if (kb.kanbanState.group === 'parent') {
      /** @type {Map<string, UiFile[]>} */
      const groups = new Map();
      for (const f of visibleItems) {
        const k = f.parent || '';
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)?.push(f);
      }
      const keys = [...groups.keys()].sort((a, b) => !a ? 1 : !b ? -1 : a.localeCompare(b));
      for (const k of keys) {
        const items = groups.get(k) ?? [];
        body.append(el('div', `\u25be ${k || 'no parent'} (${items.length})`, 'group-label'));
        for (const f of items) body.append(kanbanCard(f));
      }
    } else {
      for (const f of visibleItems) body.append(kanbanCard(f));
    }
    if (st === 'done' && colItems.length > recentItems.length) {
      const btn = /** @type {HTMLButtonElement} */ (el('button', kb.showAllDone ? `show last ${DONE_DAYS}d (${recentItems.length})` : `show all ${colItems.length} done`, 'showall'));
      btn.type = 'button';
      btn.onclick = (ev) => { ev.stopPropagation(); kb.showAllDone = !kb.showAllDone; kanbanView(); };
      body.append(btn);
    }
    col.append(ch, body);
    board.append(col);
  }
  main.append(board);
  v.append(main, ...kanbanSidebarEls(v));
  ui.$('r').replaceChildren(v);
  if (focusPromptInput) focusPromptInput.focus();
  renderQuota();
  ensureQuotaLoaded();
  renderQuestions();
  ensureQuestionsLoaded();
}
