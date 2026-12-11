// Bank UI kanban board card element. Used by: bin/feature/ui/views/kanban/board.mjs.
import { el } from '../../core/api.mjs';
import { chip, itemStateOf } from '../../core/chips.mjs';
import { sc, itemIdOf, isBacklogItem, rowName } from '../../core/files.mjs';
import { ui } from '../../core/state.mjs';
import { kb } from '../../core/kanban-state.mjs';
import { formatDoneFinish } from '../../core/kanban.mjs';
import { normalizeTag } from '../../core/kanban-lanes.mjs';
import { openDrawer } from './drawer.mjs';
import { popEl, workerBoxEl } from './worker-box.mjs';

/** @typedef {import('../../core/files.mjs').UiFile} UiFile */
/** @typedef {import('./worker-box.mjs').WorkerLead} WorkerLead */
/**
 * @typedef {{
 *   kanbanView?: () => void,
 *   saveKanbanState?: () => void,
 *   getKanbanState?: () => { parent?: string },
 *   load?: () => Promise<void>,
 * }} CardCallbacks
 * @typedef {{ hue?: number | null, showParent?: boolean }} CardOptions
 */

/** @type {CardCallbacks} */
let cb = {};

/**
 * @param {CardCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
}

/**
 * @param {UiFile} f
 * @param {'add' | 'rm'} action
 * @param {string} tag
 * @returns {Promise<void>}
 */
async function postTag(f, action, tag) {
  const res = await ui.api('/api/backlog-tag?p=' + encodeURIComponent(f.p) + '&action=' + action + '&tag=' + encodeURIComponent(tag), 'POST');
  if (!res.ok) { alert('tag failed: ' + await res.text()); return; }
  const tags = f.tags ?? [];
  f.tags = action === 'add' ? [...tags, tag] : tags.filter((t) => t !== tag);
  if (location.hash === '#kanban') cb.kanbanView?.();
  cb.load?.()?.then(() => { if (location.hash === '#kanban') cb.kanbanView?.(); });
}

/**
 * @param {UiFile} f
 * @returns {HTMLElement}
 */
function tagRowEl(f) {
  const row = el('div', null, 'kc-tags');
  for (const t of f.tags ?? []) {
    const tag = el('span', null, 'kc-tag');
    const x = /** @type {HTMLButtonElement} */ (el('button', '\u00d7', 'kc-tag-x'));
    x.type = 'button'; x.title = `Remove tag ${t}`; x.setAttribute('aria-label', `Remove tag ${t}`);
    x.onclick = (ev) => { ev.stopPropagation(); postTag(f, 'rm', t); };
    tag.append(`#${t}`, x);
    row.append(tag);
  }
  const add = /** @type {HTMLButtonElement} */ (el('button', '+ tag', 'kc-tag-add'));
  add.type = 'button'; add.title = 'Add a tag';
  const input = /** @type {HTMLInputElement} */ (el('input', null, 'kc-tag-input'));
  input.type = 'text'; input.placeholder = 'tag'; input.setAttribute('aria-label', 'New tag');
  /** @param {boolean} editing */
  const edit = (editing) => {
    if (editing) { add.classList.add('off'); input.classList.add('on'); input.focus(); return; }
    add.classList.remove('off'); input.classList.remove('on'); input.value = '';
  };
  add.onclick = (ev) => { ev.stopPropagation(); edit(true); };
  input.onclick = (ev) => ev.stopPropagation();
  input.onkeydown = (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape') { edit(false); return; }
    if (ev.key !== 'Enter') return;
    const tag = normalizeTag(input.value);
    edit(false);
    if (tag && !(f.tags ?? []).includes(tag)) postTag(f, 'add', tag);
  };
  row.append(add, input);
  return row;
}

/**
 * @param {UiFile} f
 * @param {CardOptions} [opts]
 * @returns {HTMLElement}
 */
export function kanbanCard(f, opts = {}) {
  const st = itemStateOf(f);
  const id = itemIdOf(f), proj = sc(f);
  const kids = ui.S.files.filter((x) => isBacklogItem(x) && sc(x) === proj && x.parent === id);
  const totalKids = kids.length, doneKids = kids.filter((x) => itemStateOf(x) === 'done').length;
  const isParent = totalKids > 0;
  let cls = 'kcard';
  if (isParent) cls += ' kcard-parent';
  if (opts.hue != null) cls += ' hued';
  if (st === 'blocked') cls += ' kcard-blocked';
  if (st === 'done') cls += ' kcard-done';
  if (kb.drawerPath === f.p) cls += ' active';
  const card = el('div', null, cls);
  if (opts.hue != null) card.style.cssText = `--h:${opts.hue}`;
  card.title = f.p; card.tabIndex = 0; card.setAttribute('role', 'button');
  card.onclick = () => openDrawer(f.p);
  if (st !== 'done') {
    card.draggable = true;
    card.ondragstart = (e) => {
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', f.p);
        e.dataTransfer.effectAllowed = 'move';
      }
      card.classList.add('dragging');
    };
    card.ondragend = () => card.classList.remove('dragging');
  }
  card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(f.p); } };

  const body = el('div', null, 'd-body');
  const top = el('div', null, 'd-top');
  const topLeft = el('div', null, 'd-top-left');
  if (isParent) {
    const pRow = el('div');
    const prog = /** @type {HTMLButtonElement} */ (el('button', `${doneKids}/${totalKids} done`, 'parent-prog-chip'));
    prog.type = 'button';
    prog.setAttribute('data-filter-parent', id);
    prog.title = 'Filter by this parent';
    prog.onclick = (ev) => {
      ev.stopPropagation();
      const kanbanState = cb.getKanbanState?.();
      if (kanbanState) kanbanState.parent = id;
      cb.saveKanbanState?.();
      cb.kanbanView?.();
    };
    prog.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); };
    pRow.append(el('span', 'PARENT', 'parent-badge'), ' ', prog);
    topLeft.append(pRow);
  } else if (f.key) {
    topLeft.append(el('span', f.key, 'card-key'));
  }
  if (opts.showParent && f.parent) {
    topLeft.append(el('div', '\u21b3 ' + f.parent, 'par'));
  }

  const topRight = el('div', null, 'd-top-right');
  if (st === 'done') {
    if (typeof f.pr === 'number') topRight.append(el('span', `PR ${f.pr}`, 'done-pr-muted'));
    const fin = formatDoneFinish(f);
    if (fin.short) topRight.append(el('span', fin.short, 'done-time'));
  } else if (typeof f.pr === 'number' && f.drift) {
    const prChip = el('span', null, 'chip chip-pr chip-pr-drift has-pop');
    prChip.tabIndex = 0;
    prChip.append(el('span', `PR ${f.pr}`), el('span', '\u26a0', 'drift-mark'), popEl('Drift warning', f.drift, 'pop pop-right pop-down'));
    topRight.append(prChip);
  } else if (typeof f.pr === 'number') {
    topRight.append(chip(`PR ${f.pr}`, 'chip-pr'));
  } else if (f.drift) {
    const driftChip = el('span', null, 'chip chip-drift chip-pr-drift has-pop');
    driftChip.tabIndex = 0;
    driftChip.append(el('span', '\u26a0 drift', 'drift-mark'), popEl('Drift warning', f.drift, 'pop pop-right pop-down'));
    topRight.append(driftChip);
  }
  const qn = (kb.questionsState.data?.rows || []).filter((r) => r.proj === proj && r.item === id).length;
  if (qn && st !== 'done') {
    const qb = /** @type {HTMLButtonElement} */ (el('button', `? ${qn}`, 'kcard-qbadge'));
    qb.type = 'button';
    qb.title = 'Open questions';
    qb.onclick = (ev) => { ev.stopPropagation(); openDrawer(f.p); };
    topRight.append(qb);
  }
  top.append(topLeft, topRight);
  body.append(top);

  const rawTitle = f.title || rowName(f, false);
  const titleTxt = isParent && f.key ? `${f.key} ${rawTitle}` : rawTitle;
  body.append(el('div', titleTxt, 'kcard-title'));

  if (st !== 'done' && typeof f.todoTotal === 'number' && f.todoTotal > 0) {
    const doneN = f.todoDone || 0;
    const pct = Math.round((doneN / f.todoTotal) * 100);
    const bar = el('div', null, 'todo-mini');
    const track = el('span', null, 'todo-track');
    const fill = el('i');
    fill.style.width = `${pct}%`;
    track.append(fill);
    bar.append(el('span', `todo ${doneN}/${f.todoTotal}`), track);
    body.append(bar);
  }

  if (st === 'blocked' && f.blockedReason) {
    const blk = el('div', null, 'blocked-flat has-pop');
    blk.tabIndex = 0;
    blk.append(el('span', `\u26d4 ${f.blockedReason}`, 'flat-clamp'), popEl('Blocked reason', f.blockedReason, 'pop pop-down'));
    body.append(blk);
  }
  if (st !== 'done' && f.waitsOn) {
    const wt = el('div', null, 'waits-flat has-pop');
    wt.tabIndex = 0;
    wt.append(el('span', `\u23f8 ${f.waitsOn}`, 'flat-clamp'), popEl('Waits on', f.waitsOn, 'pop pop-down'));
    body.append(wt);
  }

  const foot = el('div', null, 'd-foot');
  const footRow = el('div', null, 'd-foot-row');
  if (f.kind) footRow.append(chip(f.kind, `kind-tag kind-${f.kind}`));
  if (st !== 'done' && f.assignee) footRow.append(chip('@' + f.assignee, 'chip-assignee'));
  if (st !== 'done' && f.idleTier) footRow.append(chip(`idle ${f.idle}d`, 'chip-idle-' + f.idleTier));
  if (footRow.children.length) foot.append(footRow);
  foot.append(tagRowEl(f), el('div', proj, 'd-scope-line'));

  card.append(body, foot);
  if (st !== 'done' && f.workers?.leads?.length) {
    for (const lead of f.workers.leads) card.append(workerBoxEl(/** @type {WorkerLead} */ (lead), f.p));
  }
  return card;
}
