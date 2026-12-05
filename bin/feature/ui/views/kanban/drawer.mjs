// Bank UI kanban item drawer and card status transitions. Used by: bin/feature/ui/main.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/board.mjs.
import { el } from '../../core/api.mjs';
import { chip, itemStateOf } from '../../core/chips.mjs';
import { parseTodo, parseItemMarkdown } from '../../core/item.mjs';
import { sc, itemIdOf, isBacklogItem, rowName } from '../../core/files.mjs';
import { ui } from '../../core/state.mjs';
import { kb } from '../../core/kanban-state.mjs';
import { tokenizeChipText, groupDrawerComments } from '../../core/kanban.mjs';

/** @typedef {import('../../core/files.mjs').UiFile} UiFile */
/** @typedef {import('../../core/item.mjs').ParsedItemMarkdown} ParsedItemMarkdown */
/**
 * @typedef {{
 *   kanbanView?: () => void,
 *   saveKanbanState?: () => void,
 *   getKanbanState?: () => { cols?: Record<string, boolean> },
 *   load?: () => Promise<void>,
 * }} DrawerCallbacks
 */

/** @type {DrawerCallbacks} */
let cb = {};

/** @type {WeakSet<object>} */
const boundDocs = new WeakSet();

/**
 * @param {DrawerCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
  const kbBackdrop = /** @type {HTMLElement | null} */ (ui.$('kb-backdrop'));
  if (kbBackdrop) kbBackdrop.onclick = closeDrawer;
  if (typeof document !== 'undefined' && document.addEventListener && !boundDocs.has(document)) {
    boundDocs.add(document);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && kb.drawerPath) closeDrawer();
    });
  }
}

/**
 * @param {HTMLElement} parent
 * @param {string} text
 * @param {string} proj
 * @returns {void}
 */
export function appendChips(parent, text, proj) {
  for (const tok of tokenizeChipText(text)) {
    if (tok.kind === 'text') {
      parent.append(tok.value);
    } else if (tok.kind === 'code') {
      parent.append(el('code', tok.value));
    } else if (tok.kind === 'pr') {
      parent.append(chip(tok.value, 'chip-pr'));
    } else if (tok.kind === 'ref') {
      const key = tok.value;
      const target = ui.S.files.find((x) => isBacklogItem(x) && sc(x) === proj && x.key === key)
        || ui.S.files.find((x) => isBacklogItem(x) && x.key === key);
      if (target) {
        const b = /** @type {HTMLButtonElement} */ (el('button', key, 'chip chip-ref'));
        b.type = 'button';
        b.onclick = (e) => { e.stopPropagation(); openDrawer(target.p); };
        parent.append(b);
      } else {
        parent.append(chip(key, 'chip-ctx'));
      }
    } else if (tok.kind === 'ctx') {
      parent.append(chip(tok.value, 'chip-ctx'));
    }
  }
}

/** @returns {void} */
export function syncCardActive() {
  const r = /** @type {HTMLElement | null} */ (ui.$('r'));
  if (!r) return;
  for (const c of r.querySelectorAll('.kcard')) {
    const card = /** @type {HTMLElement} */ (c);
    card.classList.toggle('active', card.title === kb.drawerPath);
  }
}

/** @returns {void} */
export function closeDrawer() {
  kb.drawerPath = null;
  kb.drawerParsed = null;
  const d = /** @type {HTMLElement | null} */ (ui.$('kb-drawer'));
  const bd = /** @type {HTMLElement | null} */ (ui.$('kb-backdrop'));
  if (d) {
    d.classList.remove('open');
    d.setAttribute('aria-hidden', 'true');
    d.replaceChildren();
  }
  if (bd) bd.classList.remove('open');
  syncCardActive();
}

/**
 * @param {string} p
 * @returns {Promise<void>}
 */
export async function openDrawer(p) {
  kb.drawerPath = p;
  kb.drawerParsed = null;
  kb.authorFilter = 'all';
  const d = /** @type {HTMLElement | null} */ (ui.$('kb-drawer'));
  const bd = /** @type {HTMLElement | null} */ (ui.$('kb-backdrop'));
  if (d) {
    d.classList.add('open');
    d.setAttribute('aria-hidden', 'false');
  }
  if (bd) bd.classList.add('open');
  syncCardActive();
  try {
    const res = await ui.api('/api/file?p=' + ui.qp(p));
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new Error(msg.trim() || `HTTP ${res.status}`);
    }
    const text = await res.text();
    if (kb.drawerPath !== p) return;
    kb.drawerParsed = parseItemMarkdown(text);
    renderDrawer();
  } catch (err) {
    if (kb.drawerPath !== p) return;
    renderDrawerError(err instanceof Error ? err.message : String(err));
  }
}

/**
 * @param {UiFile} f
 * @param {ParsedItemMarkdown | null} p
 * @returns {HTMLElement}
 */
export function drawerHead(f, p) {
  const proj = sc(f);
  const st = itemStateOf(f);
  const fm = p?.fm || {};
  const key = f.key || fm.key || '';
  const kind = f.kind || fm.kind || '';
  const assignee = f.assignee || fm.assignee || '';
  const pr = typeof f.pr === 'number' ? f.pr : (fm.pr && /^\d+$/.test(fm.pr) ? Number(fm.pr) : null);
  const dispatch = fm.dispatch || '';
  const parentId = f.parent || p?.parent || '';
  const parentFile = parentId
    ? (ui.S.files.find((x) => isBacklogItem(x) && sc(x) === proj && itemIdOf(x) === parentId)
      || ui.S.files.find((x) => isBacklogItem(x) && itemIdOf(x) === parentId))
    : null;

  const head = el('div', null, 'drawer-head');
  const headTop = el('div', null, 'drawer-head-top');
  const keyRow = el('div', null, 'drawer-key-row');
  if (key) keyRow.append(el('span', key, 'item-key'));
  keyRow.append(chip(st, 'chip-' + st.replace(/ /g, '-')));
  if (kind) keyRow.append(chip(kind, 'chip-t chip-t-' + kind));
  if (assignee) keyRow.append(chip('@' + assignee, 'chip-assignee'));
  if (pr !== null) keyRow.append(chip('PR ' + pr, 'chip-pr'));
  if (dispatch) keyRow.append(chip(dispatch, 'chip-ctx'));
  const closeBtn = /** @type {HTMLButtonElement} */ (el('button', '✕', 'drawer-close'));
  closeBtn.id = 'closeDrawerBtn';
  closeBtn.type = 'button';
  closeBtn.title = 'Close (Esc)';
  closeBtn.onclick = closeDrawer;
  headTop.append(keyRow, closeBtn);
  head.append(headTop, el('h3', f.title || p?.title || rowName(f, false), 'drawer-title'));
  if (parentId) {
    const crumb = el('div', null, 'breadcrumb');
    crumb.append(el('span', 'Parent:'));
    if (parentFile) {
      const pLabel = parentFile.key ? `${parentFile.key} · ${parentFile.title || itemIdOf(parentFile)}` : (parentFile.title || parentId);
      const pb = /** @type {HTMLButtonElement} */ (el('button', pLabel));
      pb.type = 'button';
      pb.onclick = (e) => { e.stopPropagation(); openDrawer(parentFile.p); };
      crumb.append(pb);
    } else {
      crumb.append(el('span', parentId));
    }
    head.append(crumb);
  }
  return head;
}

/**
 * @param {string} msg
 * @returns {void}
 */
export function renderDrawerError(msg) {
  const d = /** @type {HTMLElement | null} */ (ui.$('kb-drawer'));
  if (!d || !kb.drawerPath) return;
  const f = ui.S.files.find((x) => x.p === kb.drawerPath);
  const head = f ? drawerHead(f, null) : (() => {
    const h = el('div', null, 'drawer-head');
    const top = el('div', null, 'drawer-head-top');
    const closeBtn = /** @type {HTMLButtonElement} */ (el('button', '✕', 'drawer-close'));
    closeBtn.id = 'closeDrawerBtn';
    closeBtn.type = 'button';
    closeBtn.title = 'Close (Esc)';
    closeBtn.onclick = closeDrawer;
    top.append(el('span', kb.drawerPath, 'item-key'), closeBtn);
    h.append(top);
    return h;
  })();
  const body = el('div', null, 'drawer-body');
  body.append(el('div', `Failed to load item${msg ? ': ' + msg : '.'}`, 'drawer-error'));
  d.replaceChildren(head, body);
}

/** @returns {void} */
export function renderDrawer() {
  const d = /** @type {HTMLElement | null} */ (ui.$('kb-drawer'));
  if (!d || !kb.drawerPath || !kb.drawerParsed) return;
  const f = ui.S.files.find((x) => x.p === kb.drawerPath);
  if (!f) { closeDrawer(); return; }

  const p = kb.drawerParsed;
  const proj = sc(f);
  const id = itemIdOf(f);
  const kids = ui.S.files.filter((x) => isBacklogItem(x) && sc(x) === proj && x.parent === id);
  const doneKids = kids.filter((k) => itemStateOf(k) === 'done').length;

  const head = drawerHead(f, p);

  const body = el('div', null, 'drawer-body');
  if (p.intent) {
    const ibox = el('div', null, 'intent-box');
    ibox.append(el('span', 'Intent', 'intent-lbl'));
    const idiv = el('div');
    appendChips(idiv, p.intent, proj);
    ibox.append(idiv);
    body.append(ibox);
  }

  if (kids.length) {
    const sec = el('div', null, 'sec');
    const sh = el('div', null, 'sec-head');
    sh.append(el('h4', 'Children', 'sec-title'), el('span', `${doneKids}/${kids.length} done`, 'parent-prog-chip'));
    const clist = el('div', null, 'children-list');
    for (const k of kids) {
      const kst = itemStateOf(k);
      const isDone = kst === 'done';
      const row = el('div', null, 'child-row' + (isDone ? ' is-done' : ''));
      const left = el('div', null, 'child-row-left');
      if (k.key) left.append(el('span', k.key, 'child-key'));
      left.append(el('span', k.title || itemIdOf(k)));
      row.append(left, chip(kst, 'chip-' + kst.replace(/ /g, '-')));
      if (!isDone) row.onclick = (e) => { e.stopPropagation(); openDrawer(k.p); };
      clist.append(row);
    }
    sec.append(sh, clist);
    body.append(sec);
  }

  if (p.todos.length) {
    const doneTodos = p.todos.filter((t) => t.done).length;
    const pct = Math.round((doneTodos / p.todos.length) * 100);
    const sec = el('div', null, 'sec');
    const sh = el('div', null, 'sec-head');
    const prog = el('div', null, 'todo-prog');
    const bar = el('span', null, 'todo-bar');
    const fill = el('i');
    fill.style.width = pct + '%';
    bar.append(fill);
    prog.append(el('span', `${doneTodos}/${p.todos.length}`), bar);
    sh.append(el('h4', 'Todo', 'sec-title'), prog);
    const tlist = el('div', null, 'todo-list');
    p.todos.forEach((t, idx) => {
      const pt = parseTodo(t.text);
      const tk = `${kb.drawerPath}:${idx}`;
      const isExp = kb.expandedTodos.has(tk);
      const itemEl = el('div', null, 'todo-item' + (t.done ? ' done' : ''));
      itemEl.setAttribute('data-todo-key', tk);
      itemEl.onclick = () => {
        if (kb.expandedTodos.has(tk)) kb.expandedTodos.delete(tk);
        else kb.expandedTodos.add(tk);
        renderDrawer();
      };
      const tbody = el('div', null, 'todo-body');
      const ttxt = el('div', null, 'todo-text');
      appendChips(ttxt, isExp ? pt.main : pt.short, proj);
      if (pt.hasMore) ttxt.append(el('span', isExp ? 'less' : 'more', 'todo-more'));
      tbody.append(ttxt);
      if (pt.tests) tbody.append(el('span', pt.tests, 'todo-tests'));
      itemEl.append(el('span', t.done ? '✓' : '', 'todo-box'), tbody);
      tlist.append(itemEl);
    });
    sec.append(sh, tlist);
    body.append(sec);
  }

  if (p.comments.length) {
    const { totalCount, latestOrder, authors, groups } = groupDrawerComments(p.comments, kb.authorFilter, kb.commentOrder);

    const sec = el('div', null, 'sec');
    const sh = el('div', null, 'sec-head');
    const obtn = /** @type {HTMLButtonElement} */ (el('button', kb.commentOrder === 'newest' ? 'Newest first ↓' : 'Oldest first ↑', 'btn btn-sm'));
    obtn.id = 'toggleOrderBtn';
    obtn.type = 'button';
    obtn.onclick = () => {
      kb.commentOrder = kb.commentOrder === 'newest' ? 'oldest' : 'newest';
      renderDrawer();
    };
    sh.append(el('h4', `Comments (${totalCount})`, 'sec-title'), obtn);
    sec.append(sh);

    if (latestOrder) {
      const pin = el('div', null, 'owner-pin');
      const phdr = el('div', null, 'owner-pin-hdr');
      phdr.append(el('span', 'Current owner order'), el('span', `${latestOrder.date}${latestOrder.time ? ' ' + latestOrder.time : ''} · ${latestOrder.author}`));
      const pbody = el('div', null, 'owner-pin-body');
      appendChips(pbody, latestOrder.text, proj);
      pin.append(phdr, pbody);
      sec.append(pin);
    }

    const ctrl = el('div', null, 'c-controls');
    const flt = el('div', null, 'c-filters');
    for (const a of authors) {
      const fb = /** @type {HTMLButtonElement} */ (el('button', a, 'f-btn' + (kb.authorFilter === a ? ' on' : '')));
      fb.type = 'button';
      fb.setAttribute('data-filter-author', a);
      fb.onclick = () => { kb.authorFilter = a; renderDrawer(); };
      flt.append(fb);
    }
    ctrl.append(flt);
    sec.append(ctrl);

    const tl = el('div', null, 'timeline');
    for (const g of groups) {
      const dg = el('div', null, 'day-group');
      dg.append(el('div', g.date, 'day-hdr'));
      for (const c of g.items) {
        const row = el('div', null, 'c-row' + (c.isEvent ? ' is-event' : '') + (c.isResult ? ' is-result' : '') + (c.isOrder ? ' is-order' : ''));
        const meta = el('div', null, 'c-meta');
        if (c.time) meta.append(el('span', c.time, 'c-time'));
        meta.append(el('span', c.author, 'c-author role-' + c.role));
        if (c.isOrder) meta.append(el('span', 'Owner order', 'c-kind-tag tag-order'));
        if (c.isResult) meta.append(el('span', 'Result', 'c-kind-tag tag-result'));
        const cbody = el('div');
        appendChips(cbody, c.text, proj);
        row.append(meta, cbody);
        dg.append(row);
      }
      tl.append(dg);
    }
    sec.append(tl);
    body.append(sec);
  }

  if (p.notes.length) {
    const det = el('details', null, 'notes-box');
    const sum = el('summary');
    const hint = el('span', 'click to expand');
    hint.style.fontSize = '11px';
    hint.style.fontWeight = '500';
    hint.style.textTransform = 'none';
    sum.append(el('span', `Notes (${p.notes.length})`), hint);
    const nc = el('div', null, 'notes-content');
    const ul = el('ul');
    for (const n of p.notes) {
      if (n.startsWith('### ')) {
        ul.append(el('li', n.slice(4), 'notes-sub'));
      } else {
        const li = el('li');
        appendChips(li, n, proj);
        ul.append(li);
      }
    }
    nc.append(ul);
    det.append(sum, nc);
    body.append(det);
  }

  d.replaceChildren(head, body);
}

/**
 * @param {string} p
 * @param {string} st
 * @param {{ comment?: string, promptBlocked?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export async function moveCard(p, st, { comment = '', promptBlocked = true } = {}) {
  const f = ui.S.files.find((x) => x.p === p);
  if (!f || itemStateOf(f) === st) return;
  if (st === 'blocked' && promptBlocked) {
    kb.pendingBlockedPrompt = { p };
    const kanbanState = cb.getKanbanState?.();
    if (kanbanState?.cols && kanbanState.cols.blocked !== false) {
      kanbanState.cols.blocked = false;
      cb.saveKanbanState?.();
    }
    if (location.hash === '#kanban') cb.kanbanView?.();
    return;
  }
  const c = String(comment || '').trim();
  const url = '/api/backlog-status?p=' + encodeURIComponent(p) + '&status=' + st + (c ? '&comment=' + encodeURIComponent(c) : '');
  const res = await ui.api(url, 'POST');
  if (!res.ok) { alert('move failed: ' + await res.text()); return; }
  f.status = st;
  if (st === 'blocked' && c) f.blockedReason = c;
  if (location.hash === '#kanban') cb.kanbanView?.();
  cb.load?.()?.then(() => { if (location.hash === '#kanban') cb.kanbanView?.(); });
}

/**
 * @param {string} p
 * @returns {{ wrap: HTMLElement, input: HTMLInputElement }}
 */
export function blockedPromptEl(p) {
  const wrap = el('div', null, 'drag-prompt');
  wrap.onclick = (e) => e.stopPropagation();
  wrap.append(el('span', 'Why blocked? (optional)', 'drag-prompt-lbl'));
  const input = /** @type {HTMLInputElement} */ (el('input'));
  input.type = 'text';
  input.placeholder = 'e.g. waiting on API key';
  const btns = el('div', null, 'drag-prompt-btns');
  const skipBtn = /** @type {HTMLButtonElement} */ (el('button', 'Skip', 'btn drag-skip'));
  skipBtn.type = 'button';
  const saveBtn = /** @type {HTMLButtonElement} */ (el('button', 'Save', 'btn btn-accent drag-save'));
  saveBtn.type = 'button';
  /** @param {string} val */
  const submit = (val) => {
    kb.pendingBlockedPrompt = null;
    if (location.hash === '#kanban') cb.kanbanView?.();
    moveCard(p, 'blocked', { comment: val, promptBlocked: false });
  };
  skipBtn.onclick = () => submit('');
  saveBtn.onclick = () => submit(input.value);
  input.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(input.value); }
    else if (e.key === 'Escape') { e.preventDefault(); kb.pendingBlockedPrompt = null; cb.kanbanView?.(); }
  };
  btns.append(skipBtn, saveBtn);
  wrap.append(input, btns);
  return { wrap, input };
}
