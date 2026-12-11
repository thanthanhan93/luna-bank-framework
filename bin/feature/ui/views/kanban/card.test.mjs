import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';

/** @param {string} tag */
const mkNode = (tag) => {
  const attrs = new Map();
  const classes = new Set();
  /** @type {Record<string, any>} */
  const node = {
    tagName: tag.toUpperCase(),
    id: '',
    _cls: '',
    get className() { return node._cls; },
    set className(v) {
      node._cls = String(v || '');
      classes.clear();
      for (const c of node._cls.split(/\s+/).filter(Boolean)) classes.add(c);
    },
    textContent: '',
    title: '',
    type: '',
    tabIndex: -1,
    draggable: false,
    style: {},
    children: [],
    classList: {
      /** @param {string} c */ contains: (c) => classes.has(c),
      /** @param {...string} xs */ add: (...xs) => {
        for (const c of xs) classes.add(c);
        node._cls = [...classes].join(' ');
      },
      /** @param {...string} xs */ remove: (...xs) => {
        for (const c of xs) classes.delete(c);
        node._cls = [...classes].join(' ');
      },
    },
    /** @param {string} k @param {unknown} v */ setAttribute: (k, v) => {
      attrs.set(k, String(v));
      if (k === 'id') {
        node.id = String(v);
        byId.set(node.id, node);
      }
    },
    /** @param {string} k */ getAttribute: (k) => attrs.get(k) ?? null,
    /** @param {...unknown} xs */ append: (...xs) => {
      for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { textContent: x, children: [] } : x);
    },
    /** @param {...unknown} xs */ replaceChildren: (...xs) => { node.children = []; node.append(...xs); },
    value: '',
    focus: () => { node._focused = true; },
    click: () => { node.onclick?.({ stopPropagation() {} }); },
    /** @param {string} sel */ querySelectorAll: (sel) => {
      /** @param {any} n @param {string} part */
      const matchPart = (n, part) => {
        if (!n.tagName) return false;
        if (part.startsWith('.')) return part.slice(1).split('.').every((c) => n.classList?.contains(c));
        return n.tagName.toLowerCase() === part.toLowerCase();
      };
      /** @type {any[]} */
      const out = [];
      /** @param {any} n */
      const walk = (n) => {
        for (const c of n.children || []) {
          if (matchPart(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(node);
      return out;
    },
    /** @param {string} sel */ querySelector: (sel) => node.querySelectorAll(sel)[0] || null,
    textAll: () => (node.textContent || '') + node.children.map((/** @type {any} */ c) => (c.textAll ? c.textAll() : c.textContent || '')).join(' '),
  };
  return node;
};

/** @type {Map<string, any>} */
const byId = new Map();
/** @type {string[]} */
const requestedUrls = [];

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id) ?? null,
  createElement: mkNode,
  addEventListener: () => {},
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '#kanban' };

const { ui } = await import('../../core/state.mjs');
const { kb } = await import('../../core/kanban-state.mjs');
const { formatDoneFinish } = await import('../../core/kanban.mjs');
const { init, kanbanCard } = await import('./card.mjs');

const resetState = () => {
  byId.clear();
  requestedUrls.length = 0;
  kb.drawerPath = null;
  kb.drawerParsed = null;
  kb.openWorkerBoxes = new Set();
  ui.$ = (id) => byId.get(id) ?? null;
  ui.api = async (path) => {
    requestedUrls.push(path);
    return /** @type {any} */ ({ ok: true, text: async () => '' });
  };
};

test('kanbanCard renders parent progress filter, key/title, drag, drawer open, and flat waits/blocked lines', () => {
  resetState();
  const kanbanState = { parent: '' };
  let saved = 0;
  let viewed = 0;
  init({
    getKanbanState: () => kanbanState,
    saveKanbanState: () => { saved += 1; },
    kanbanView: () => { viewed += 1; },
  });

  const parentItem = {
    p: 'work/p/backlog/epic.md',
    dir: 'work/p/backlog',
    key: 'LBF-10',
    title: 'Epic Root',
    kind: 'feat',
    status: 'running',
    state: 'open',
    pr: 88,
    drift: 'closed PR',
    todoDone: 1,
    todoTotal: 2,
    waitsOn: 'upstream review',
    assignee: 'claude-lead',
    idle: 12,
    idleTier: 'amber',
    workers: { leads: [{ cli: 'claude', role: 'lead', state: 'running', rows: [] }] },
  };
  const childDone = { p: 'work/p/backlog/done/kid-1-2026-12-05.md', dir: 'work/p/backlog/done', status: 'done', state: 'done', parent: 'epic' };
  const childOpen = { p: 'work/p/backlog/kid-2.md', dir: 'work/p/backlog', status: 'blocked', state: 'open', parent: 'epic', blockedReason: 'waiting on key' };
  ui.S = { files: [parentItem, childDone, childOpen], trash: [], kinds: [] };
  kb.drawerPath = parentItem.p;

  const card = /** @type {any} */ (kanbanCard(parentItem));
  assert.equal(card.classList.contains('kcard-parent'), true);
  assert.equal(card.classList.contains('active'), true);
  assert.equal(card.draggable, true);
  assert.equal(card.querySelector('.kcard-title')?.textContent, 'LBF-10 Epic Root');
  assert.equal(card.querySelector('.parent-prog-chip')?.textContent, '1/2 done');
  assert.match(card.querySelector('.chip-pr-drift')?.textAll() || '', /PR 88/);
  assert.match(card.querySelector('.todo-mini')?.textAll() || '', /todo 1\/2/);
  assert.match(card.querySelector('.waits-flat')?.textAll() || '', /upstream review/);
  assert.ok(card.querySelector('.wbox'), 'worker box rendered for open card');

  const prog = card.querySelector('.parent-prog-chip');
  prog.click();
  assert.equal(kanbanState.parent, 'epic');
  assert.equal(saved, 1);
  assert.equal(viewed, 1);

  let draggedPath = '';
  card.ondragstart({ dataTransfer: { setData: (/** @type {string} */ _t, /** @type {string} */ v) => { draggedPath = v; }, effectAllowed: '' } });
  assert.equal(draggedPath, parentItem.p);
  assert.equal(card.classList.contains('dragging'), true);
  card.ondragend();
  assert.equal(card.classList.contains('dragging'), false);

  const blkCard = /** @type {any} */ (kanbanCard(childOpen));
  assert.equal(blkCard.classList.contains('kcard-blocked'), true);
  assert.match(blkCard.querySelector('.blocked-flat')?.textAll() || '', /waiting on key/);

  assert.equal(blkCard.querySelector('.par'), null, 'no parent line by default: the lane or group label names the parent');
  const tagLaneChild = /** @type {any} */ (kanbanCard(childOpen, { showParent: true }));
  assert.equal(tagLaneChild.querySelector('.par')?.textContent, '↳ epic');

  const kbDrawer = mkNode('aside');
  kbDrawer.setAttribute('id', 'kb-drawer');
  blkCard.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.equal(kb.drawerPath, childOpen.p);
  assert.equal(requestedUrls[0], '/api/file?p=work%2Fp%2Fbacklog%2Fkid-2.md');
});

test('kanbanCard renders done cards without drag, workers, or open-only metadata', () => {
  resetState();
  init({ getKanbanState: () => ({ parent: '' }) });
  const finishedAt = '2026-12-05T06:30:00.000Z';
  const doneItem = {
    p: 'work/p/backlog/done/shipped-2026-12-05.md',
    dir: 'work/p/backlog/done',
    key: 'LBF-99',
    title: 'Shipped Item',
    kind: 'fix',
    status: 'done',
    state: 'done',
    pr: 501,
    finishedAt,
    finishedDateOnly: false,
    todoDone: 1,
    todoTotal: 2,
    waitsOn: 'stale waits',
    assignee: 'claude-lead',
    idle: 5,
    idleTier: 'amber',
    workers: { leads: [{ cli: 'claude', role: 'lead', state: 'succeeded', rows: [] }] },
  };
  ui.S = { files: [doneItem], trash: [], kinds: [] };

  const card = /** @type {any} */ (kanbanCard(doneItem));
  assert.equal(card.classList.contains('kcard-done'), true);
  assert.equal(card.draggable, false);
  assert.equal(card.querySelector('.done-pr-muted')?.textContent, 'PR 501');
  assert.equal(card.querySelector('.done-time')?.textContent, formatDoneFinish(doneItem).short);
  assert.equal(card.querySelector('.todo-mini'), null);
  assert.equal(card.querySelector('.waits-flat'), null);
  assert.equal(card.querySelector('.chip-assignee'), null);
  assert.equal(card.querySelector('.wbox'), null);
});

test('kanbanCard takes its group colour: hue class and --h on the card, none without a colour', () => {
  resetState();
  init({});
  const item = { p: 'work/p/backlog/a.md', dir: 'work/p/backlog', status: 'ready', state: 'open', title: 'A' };
  ui.S = { files: [item], trash: [], kinds: [] };
  const hued = /** @type {any} */ (kanbanCard(item, { hue: 173 }));
  assert.equal(hued.classList.contains('hued'), true);
  assert.equal(hued.style.cssText, '--h:173');
  const plain = /** @type {any} */ (kanbanCard(item));
  assert.equal(plain.classList.contains('hued'), false);
  assert.equal(plain.style.cssText, undefined);
});

test('kanbanCard tag chips: one per tag with a remove button, + tag opens an input, Enter adds a normalised tag, Escape cancels; both call the tag endpoint then reload', async () => {
  resetState();
  let loads = 0, views = 0;
  init({ load: async () => { loads += 1; }, kanbanView: () => { views += 1; } });
  const item = { p: 'work/p/backlog/t.md', dir: 'work/p/backlog', status: 'ready', state: 'open', title: 'T', tags: ['audit', 'ui'] };
  ui.S = { files: [item], trash: [], kinds: [] };
  const card = /** @type {any} */ (kanbanCard(item));
  const chips = card.querySelectorAll('.kc-tag');
  assert.deepEqual(chips.map((/** @type {any} */ c) => c.children[0].textContent), ['#audit', '#ui']);

  chips[0].querySelector('.kc-tag-x').click();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(requestedUrls, ['/api/backlog-tag?p=work%2Fp%2Fbacklog%2Ft.md&action=rm&tag=audit']);
  assert.deepEqual(item.tags, ['ui']);
  assert.equal(loads, 1);
  assert.ok(views >= 1);

  const add = card.querySelector('.kc-tag-add'), input = card.querySelector('.kc-tag-input');
  assert.equal(input.classList.contains('on'), false);
  add.click();
  assert.equal(input.classList.contains('on'), true);
  assert.equal(add.classList.contains('off'), true);
  input.onkeydown({ key: 'Escape', stopPropagation() {} });
  assert.equal(input.classList.contains('on'), false);
  assert.equal(requestedUrls.length, 1, 'Escape sends nothing');

  add.click();
  input.value = '  Needs Review ';
  input.onkeydown({ key: 'Enter', stopPropagation() {} });
  await new Promise((r) => setImmediate(r));
  assert.equal(requestedUrls[1], '/api/backlog-tag?p=work%2Fp%2Fbacklog%2Ft.md&action=add&tag=needs-review');
  assert.deepEqual(item.tags, ['ui', 'needs-review']);

  add.click();
  input.value = 'ui';
  input.onkeydown({ key: 'Enter', stopPropagation() {} });
  input.value = '';
  add.click();
  input.onkeydown({ key: 'Enter', stopPropagation() {} });
  await new Promise((r) => setImmediate(r));
  assert.equal(requestedUrls.length, 2, 'a duplicate or empty tag sends nothing');
});

test('kanbanCard keeps tags unchanged and alerts when the tag endpoint refuses', async () => {
  resetState();
  init({});
  const alerts = /** @type {string[]} */ ([]);
  /** @type {Record<string, unknown>} */ (globalThis).alert = (/** @type {string} */ m) => { alerts.push(m); };
  ui.api = async () => /** @type {any} */ ({ ok: false, text: async () => 'tag must be a lowercase slug' });
  const item = { p: 'work/p/backlog/t.md', dir: 'work/p/backlog', status: 'ready', state: 'open', title: 'T', tags: ['audit'] };
  ui.S = { files: [item], trash: [], kinds: [] };
  const card = /** @type {any} */ (kanbanCard(item));
  card.querySelector('.kc-tag-x').click();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(item.tags, ['audit']);
  assert.deepEqual(alerts, ['tag failed: tag must be a lowercase slug']);
});
