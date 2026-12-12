// Bank UI kanban board view, state persistence, and responsive rail layout. Used by: bin/feature/ui/main.mjs.
import { el } from '../../core/api.mjs';
import { chip, KANBAN_STATES, itemStateOf } from '../../core/chips.mjs';
import { itemIdOf, isBacklogItem } from '../../core/files.mjs';
import { ui } from '../../core/state.mjs';
import { kb } from '../../core/kanban-state.mjs';
import {
  groupIndex,
  parentLanes,
  tagLanes,
  isLaneCollapsed,
  filterBoard,
  parentChips,
  allTags,
  withinDoneWindow,
} from '../../core/kanban-lanes.mjs';
import {
  DONE_DAYS,
  kanbanStorageKey,
  serializeKanbanState,
  parseKanbanState,
  shouldNarrowSidebar,
  isColRail,
  isRecentDone,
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
/** @typedef {import('../../core/kanban-lanes.mjs').Lane} Lane */
/** @typedef {ReturnType<typeof groupIndex>} GroupIndex */
/** @typedef {{ home?: () => void, load?: () => Promise<void>, now?: () => number }} BoardCallbacks */

/** @type {BoardCallbacks} */
let cb = {};

/** @type {WeakSet<object>} */
const boundWins = new WeakSet();
/** @type {WeakSet<object>} */
const boundDocs = new WeakSet();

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
  colMenuOpen = false;
  initSidebar({ kanbanView, saveKanbanState, getKanbanState: () => kb.kanbanState, now: callbacks.now ?? (() => Date.now()) });
  initDrawer({ kanbanView, saveKanbanState, getKanbanState: () => kb.kanbanState, load: callbacks.load });
  initCard({ kanbanView, saveKanbanState, getKanbanState: () => kb.kanbanState, load: callbacks.load });
  kb.lastSidebarNarrow = isSidebarNarrow();
  bindColMenuDismiss();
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

let colMenuOpen = false;

/** @returns {string[]} */
const shownStates = () => KANBAN_STATES.filter((st) => !kb.kanbanState.hiddenCols.includes(st));

/** @returns {void} */
function closeColMenu() {
  if (!colMenuOpen) return;
  colMenuOpen = false;
  if (location.hash === '#kanban') kanbanView();
}

/** @returns {void} */
function bindColMenuDismiss() {
  if (typeof document === 'undefined' || !document.addEventListener || boundDocs.has(document)) return;
  boundDocs.add(document);
  document.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target);
    if (!target?.closest?.('.kb-colmenu')) closeColMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !colMenuOpen) return;
    closeColMenu();
    refocus('.kb-colmenu-btn');
  });
}

/** @returns {void} */
function rerender() {
  saveKanbanState();
  kanbanView();
}

/**
 * @param {string} selector
 * @returns {void}
 */
function refocus(selector) {
  /** @type {HTMLElement | null} */ (ui.$('r').querySelector(selector))?.focus();
}

/**
 * @param {number | null} hue
 * @param {HTMLElement} node
 * @returns {void}
 */
function tint(hue, node) {
  if (hue === null) return;
  node.classList.add('hued');
  node.style.cssText = `--h:${hue}`;
}

/**
 * @param {Array<[string, string]>} options
 * @param {string} value
 * @param {(v: string) => void} pick
 * @param {string} label
 * @returns {HTMLElement}
 */
function segEl(options, value, pick, label) {
  const seg = el('div', null, 'kb-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', label);
  for (const [v, text] of options) {
    const b = /** @type {HTMLButtonElement} */ (el('button', text, v === value ? 'on' : ''));
    b.type = 'button';
    b.setAttribute('data-value', v);
    b.onclick = () => pick(v);
    seg.append(b);
  }
  return seg;
}

/**
 * @param {Record<string, number>} counts
 * @returns {HTMLElement}
 */
function colMenuEl(counts) {
  const st = kb.kanbanState;
  const shown = shownStates();
  const wrap = el('span', null, 'kb-colmenu');
  const toggle = /** @type {HTMLButtonElement} */ (el('button', `⚙ Columns ${shown.length}/${KANBAN_STATES.length} ▾`, 'btn kb-colmenu-btn'));
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'kb-colmenu-pop');
  toggle.setAttribute('aria-expanded', String(colMenuOpen));
  toggle.onclick = () => { colMenuOpen = !colMenuOpen; kanbanView(); refocus('.kb-colmenu-btn'); };
  wrap.append(toggle);
  if (!colMenuOpen) return wrap;
  const pop = el('div', null, 'kb-colmenu-pop');
  pop.setAttribute('id', 'kb-colmenu-pop');
  pop.setAttribute('role', 'group');
  pop.setAttribute('aria-label', 'Visible columns');
  for (const state of KANBAN_STATES) {
    const on = shown.includes(state);
    const row = el('label', null, 'kb-colmenu-row');
    const box = /** @type {HTMLInputElement} */ (el('input'));
    box.type = 'checkbox';
    box.checked = on;
    box.disabled = on && shown.length === 1;
    box.setAttribute('data-state', state);
    box.onchange = () => {
      if (on && shown.length === 1) return;
      st.hiddenCols = on ? [...st.hiddenCols, state] : st.hiddenCols.filter((x) => x !== state);
      rerender();
      refocus(`input[data-state="${state}"]`);
    };
    row.append(box, el('span', state, 'kb-colmenu-name'), el('span', String(counts[state] ?? 0), 'kb-colmenu-count'));
    pop.append(row);
  }
  const all = /** @type {HTMLButtonElement} */ (el('button', 'Show all', 'btn kb-colmenu-all'));
  all.type = 'button';
  all.disabled = !st.hiddenCols.length;
  all.onclick = () => { st.hiddenCols = []; rerender(); refocus('.kb-colmenu-btn'); };
  pop.append(all);
  wrap.append(pop);
  return wrap;
}

/**
 * @param {{ chips: ReturnType<typeof parentChips>, activeParent: string, tags: string[], activeTags: string[], lanes: Lane[], counts: Record<string, number> }} m
 * @returns {HTMLElement}
 */
function toolbarEl(m) {
  const bar = el('div', null, 'kanban-toolbar');
  const st = kb.kanbanState;
  bar.append(segEl([['swimlane', '▤ Swimlane'], ['columns', '▥ Columns']], st.view, (v) => { st.view = v === 'columns' ? 'columns' : 'swimlane'; rerender(); }, 'Board layout'));
  if (st.view === 'swimlane') bar.append(segEl([['parent', 'Parent'], ['tag', 'Tag']], st.swimBy, (v) => { st.swimBy = v === 'tag' ? 'tag' : 'parent'; rerender(); }, 'Swimlane by'));
  bar.append(el('span', null, 'kb-sep'));
  const pc = el('div', null, 'kb-chips kb-parent-chips');
  for (const c of m.chips) {
    const b = /** @type {HTMLButtonElement} */ (el('button', c.label, 'kb-pchip' + (c.group === m.activeParent ? ' on' : '')));
    b.type = 'button'; b.title = c.group; b.setAttribute('data-parent', c.group);
    tint(c.hue, b);
    b.onclick = () => { st.parent = st.parent === c.group ? '' : c.group; rerender(); };
    pc.append(b);
  }
  bar.append(pc, el('span', null, 'kb-sep'));
  const tc = el('div', null, 'kb-chips kb-tag-chips');
  for (const t of m.tags) {
    const b = /** @type {HTMLButtonElement} */ (el('button', `#${t}`, m.activeTags.includes(t) ? 'on' : ''));
    b.type = 'button'; b.setAttribute('data-tag', t);
    b.onclick = () => { st.tags = m.activeTags.includes(t) ? m.activeTags.filter((x) => x !== t) : [...m.activeTags, t]; rerender(); };
    tc.append(b);
  }
  bar.append(tc);
  if (st.view === 'swimlane') {
    const right = el('span', null, 'kb-bulk');
    /** @param {string} text @param {boolean} collapse @param {string} cls */
    const bulk = (text, collapse, cls) => {
      const b = /** @type {HTMLButtonElement} */ (el('button', text, 'btn ' + cls));
      b.type = 'button';
      b.onclick = () => { for (const l of m.lanes) st.collapsed[l.id] = collapse; rerender(); };
      return b;
    };
    right.append(colMenuEl(m.counts), bulk('⊟ collapse all', true, 'kb-collapse-all'), bulk('⊞ expand all', false, 'kb-expand-all'));
    bar.append(right);
  }
  return bar;
}

/** @returns {{ wrap: HTMLElement, input: HTMLInputElement } | null} */
function pendingPromptEl() {
  if (!kb.pendingBlockedPrompt) return null;
  const target = ui.S.files.find((item) => item.p === kb.pendingBlockedPrompt?.p);
  if (target && itemStateOf(target) !== 'blocked') return blockedPromptEl(kb.pendingBlockedPrompt.p);
  kb.pendingBlockedPrompt = null;
  return null;
}

/**
 * @param {HTMLElement} node
 * @param {string} st
 * @returns {void}
 */
function dropTarget(node, st) {
  node.ondragover = (e) => { e.preventDefault(); node.classList.add('drop'); };
  node.ondragleave = (e) => { if (!node.contains(/** @type {Node | null} */ (e.relatedTarget))) node.classList.remove('drop'); };
  node.ondrop = (e) => { e.preventDefault(); node.classList.remove('drop'); moveCard(e.dataTransfer?.getData('text/plain') || '', st); };
}

/**
 * @param {Lane} l
 * @param {boolean} collapsed
 * @returns {HTMLElement}
 */
function laneHeaderEl(l, collapsed) {
  const hdr = el('div', null, 'swim' + (l.closed ? ' closed' : '') + (l.kind === 'no-parent' || l.kind === 'no-tag' || l.kind === 'no-parent-done' ? ' plain' : ''));
  hdr.tabIndex = 0;
  hdr.setAttribute('role', 'button');
  hdr.setAttribute('aria-expanded', String(!collapsed));
  hdr.setAttribute('data-lane', l.id);
  tint(l.hue, hdr);
  hdr.append(el('span', collapsed ? '▸' : '▾', 'caret'), el('span', l.label, 'name'));
  if (l.progress && l.progress.total) {
    const bar = el('span', null, 'bar'), fill = el('i');
    fill.style.width = `${Math.round((100 * l.progress.done) / l.progress.total)}%`;
    bar.append(fill);
    const meta = `${l.progress.done}/${l.progress.total} done` + (l.closed ? ' · closed' : l.parentDone ? ' · parent done, open children' : '');
    hdr.append(bar, el('span', meta, 'meta'));
  } else {
    const open = l.items.filter((f) => itemStateOf(f) !== 'done').length;
    hdr.append(el('span', l.closed ? `${l.items.length} item` : `${open} open`, 'meta'));
  }
  const counts = el('span', null, 'counts');
  for (const st of KANBAN_STATES) if (l.counts[st]) counts.append(el('span', `${st} ${l.counts[st]}`, kb.kanbanState.hiddenCols.includes(st) ? 'hid' : ''));
  hdr.append(counts);
  const toggle = () => { kb.kanbanState.collapsed[l.id] = !collapsed; rerender(); };
  hdr.onclick = toggle;
  hdr.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
  return hdr;
}

/**
 * @param {Lane} l
 * @param {GroupIndex} idx
 * @param {boolean} byTag
 * @returns {HTMLElement[]}
 */
function laneCellEls(l, idx, byTag) {
  return shownStates().map((st) => {
    const cell = el('div', null, 'cell');
    cell.setAttribute('data-state', st);
    dropTarget(cell, st);
    const items = l.items.filter((f) => itemStateOf(f) === st);
    const showCards = st !== 'done' || l.closed || kb.openDoneCells.has(l.id);
    if (!showCards && items.length) {
      const b = /** @type {HTMLButtonElement} */ (el('button', `✓ ${items.length} done ▸`, 'donechip'));
      b.type = 'button';
      b.onclick = () => { kb.openDoneCells.add(l.id); kanbanView(); };
      cell.append(b);
      return cell;
    }
    for (const f of items) cell.append(kanbanCard(f, { hue: idx.hueOf(f), showParent: byTag }));
    if (st === 'done' && items.length && !l.closed) {
      const b = /** @type {HTMLButtonElement} */ (el('button', 'hide done ▴', 'donechip'));
      b.type = 'button';
      b.onclick = () => { kb.openDoneCells.delete(l.id); kanbanView(); };
      cell.append(b);
    }
    return cell;
  });
}

/**
 * @param {import('../../core/kanban-lanes.mjs').LaneSet} set
 * @param {GroupIndex} idx
 * @param {boolean} byTag
 * @param {number} hiddenDone
 * @returns {HTMLElement}
 */
function swimlanesEl(set, idx, byTag, hiddenDone) {
  const grid = el('div', null, 'lanes');
  grid.setAttribute('data-by', byTag ? 'tag' : 'parent');
  const shown = shownStates();
  grid.style.cssText = `--cols:${shown.length}`;
  for (const st of shown) grid.append(el('div', st, 'lhead-cell'));
  /** @param {Lane} l */
  const addLane = (l) => {
    const collapsed = isLaneCollapsed(l, kb.kanbanState.collapsed);
    grid.append(laneHeaderEl(l, collapsed));
    if (!collapsed) grid.append(...laneCellEls(l, idx, byTag));
  };
  if (!set.open.length && !set.closed.length) grid.append(el('div', 'No backlog items.', 'dash-empty lane-empty'));
  for (const l of set.open) addLane(l);
  const doneToggle = () => {
    if (!(hiddenDone > 0 || kb.showAllDone)) return null;
    const btn = /** @type {HTMLButtonElement} */ (el('button', kb.showAllDone ? `show last ${DONE_DAYS}d` : `show all done (+${hiddenDone})`, 'showall'));
    btn.type = 'button';
    btn.onclick = () => { kb.showAllDone = !kb.showAllDone; kanbanView(); };
    return btn;
  };
  if (set.closed.length) {
    const groups = set.closed.filter((l) => l.kind === 'group').length;
    const loose = set.closed.find((l) => l.kind === 'no-parent-done')?.items.length ?? 0;
    const div = el('div', null, 'divider');
    div.append(el('span', `CLOSED \u00b7 ${kb.showAllDone ? 'all time' : `last ${DONE_DAYS} days`} \u00b7 ${groups} group${groups === 1 ? '' : 's'}${loose ? ` + ${loose} item${loose === 1 ? '' : 's'} with no parent` : ''}`));
    const toggle = doneToggle();
    if (toggle) div.append(toggle);
    grid.append(div);
    for (const l of set.closed) addLane(l);
  } else {
    const toggle = doneToggle();
    if (toggle) {
      const div = el('div', null, 'divider');
      div.append(toggle);
      grid.append(div);
    }
  }
  return grid;
}

/**
 * @param {UiFile[]} list
 * @param {GroupIndex} idx
 * @param {{ wrap: HTMLElement, input: HTMLInputElement } | null} prompt
 * @returns {HTMLElement}
 */
function columnsEl(list, idx, prompt) {
  const board = el('div', null, 'kanban-board');
  const openIds = new Set(ui.S.files.filter((x) => isBacklogItem(x) && itemStateOf(x) !== 'done').map(itemIdOf));
  for (const st of KANBAN_STATES) {
    const colItems = list.filter((f) => itemStateOf(f) === st);
    const recentItems = st === 'done' ? colItems.filter(isRecentDone) : colItems;
    const visibleItems = st === 'done' && !kb.showAllDone ? recentItems : colItems;
    const rail = isColRail(st, visibleItems.length, kb.kanbanState.cols, isSidebarNarrow());
    const col = el('section', null, 'kanban-col' + (rail ? ' rail' : ''));
    col.setAttribute('data-state', st);
    col.setAttribute('aria-label', st);
    dropTarget(col, st);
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
    const colX = /** @type {HTMLButtonElement} */ (el('button', '✕', 'x'));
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
    if (st === 'blocked' && prompt) body.append(prompt.wrap);
    /** @param {UiFile} f */
    const cardOf = (f) => kanbanCard(f, { hue: idx.hueOf(f) });
    if (!visibleItems.length) {
      if (!(st === 'done' && colItems.length > 0) && !(st === 'blocked' && prompt)) body.append(el('div', 'none', 'dash-empty'));
    } else if (st === 'done') {
      for (const g of groupDoneItems(visibleItems, openIds)) {
        const hdr = el('div', null, 'done-grp-hdr');
        tint(g.parent ? idx.hueOfGroup(g.parent) : null, hdr);
        const lbl = g.parent ? `▾ ${g.parent} (${g.items.length})` : `▾ ${g.items[0]?.key || g.key} (no parent)`;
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
        for (const f of g.items) body.append(cardOf(f));
      }
    } else {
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
        const lbl = el('div', `▾ ${k || 'no parent'} (${items.length})`, 'group-label');
        tint(k ? idx.hueOfGroup(k) : null, lbl);
        body.append(lbl);
        for (const f of items) body.append(cardOf(f));
      }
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
  return board;
}

const SCROLLERS = ['.lanes', '.kanban-board', '.kanban-list'];

/** @param {HTMLElement} root @returns {() => void} */
function keepScroll(root) {
  const saved = SCROLLERS.map((sel) => [...root.querySelectorAll(sel)].map((n) => [n.scrollTop, n.scrollLeft]));
  return () => SCROLLERS.forEach((sel, i) => [...root.querySelectorAll(sel)].forEach((n, j) => {
    const pos = saved[i][j];
    if (pos) [n.scrollTop, n.scrollLeft] = pos;
  }));
}

/**
 * @param {UiFile[]} list
 * @returns {Record<string, number>}
 */
function stateCounts(list) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const f of list) { const s = itemStateOf(f); counts[s] = (counts[s] ?? 0) + 1; }
  return counts;
}

/** @returns {void} */
export function kanbanView() {
  kb.lastSidebarNarrow = isSidebarNarrow();
  const pj = ui.$('pj').value;
  const st = kb.kanbanState;
  const allItems = baseSort(filterFiles('kanban'));
  const idx = groupIndex(ui.S.files.filter(isBacklogItem));
  const chips = parentChips(allItems, idx);
  const activeParent = chips.some((c) => c.group === st.parent) ? st.parent : '';
  const tags = allTags(allItems);
  const activeTags = st.tags.filter((t) => tags.includes(t));
  const list = filterBoard(allItems, { parent: activeParent, tags: activeTags }, idx);
  const openCount = list.filter((f) => itemStateOf(f) !== 'done').length;
  const blocked = list.filter((f) => f.status === 'blocked').length;
  const ghAge = ghStaleAge(allItems);
  const swim = st.view === 'swimlane';
  const byTag = swim && st.swimBy === 'tag';
  const shown = withinDoneWindow(list, kb.showAllDone);
  const set = !swim ? { open: [], closed: [] } : byTag ? tagLanes(shown) : parentLanes(shown, idx);

  const v = el('div', null, 'kanban'), main = el('div', null, 'kanban-main'), head = el('div', null, 'kanban-head'), left = el('div', null, 'kanban-head-left'), right = el('div', null, 'kanban-head-right');
  const x = /** @type {HTMLButtonElement} */ (el('button', '✕', 'btn'));
  x.title = 'Back to dashboard'; x.setAttribute('aria-label', 'Back to dashboard'); x.onclick = cb.home ?? null;
  left.append(el('h2', 'Kanban'), el('span', `${openCount} open`, 'badge'), pj ? chip(pj, pj === 'global' ? 'chip-global' : '') : chip('all projects'));
  if (ghAge) {
    const gw = el('span', null, 'gh-warn has-pop');
    gw.tabIndex = 0;
    gw.append(el('span', `⚠ PR status ${ghAge} old (GitHub sync failed)`), popEl('GitHub sync stale', `PR open/merged/checks badges are cached from ${ghAge} ago because the last GitHub sync failed.`, 'pop pop-right pop-down'));
    right.append(gw);
  }
  right.append(x);
  head.append(left, right);
  const note = list.length ? [`${openCount} open`, blocked ? `${blocked} blocked` : ''].filter(Boolean).join(' · ') : 'No backlog items.';
  main.append(head, toolbarEl({ chips, activeParent, tags, activeTags, lanes: [...set.open, ...set.closed], counts: stateCounts(list) }), el('div', note, 'hnote'));

  const prompt = pendingPromptEl();
  if (swim && prompt) main.append(prompt.wrap);
  const hiddenDone = list.filter((f) => itemStateOf(f) === 'done').length - shown.filter((f) => itemStateOf(f) === 'done').length;
  main.append(swim ? swimlanesEl(set, idx, byTag, hiddenDone) : columnsEl(list, idx, prompt));
  v.append(main, ...kanbanSidebarEls(v));
  const restoreScroll = keepScroll(ui.$('r'));
  ui.$('r').replaceChildren(v);
  restoreScroll();
  if (prompt) prompt.input.focus();
  renderQuota();
  ensureQuotaLoaded();
  renderQuestions();
  ensureQuestionsLoaded();
}
