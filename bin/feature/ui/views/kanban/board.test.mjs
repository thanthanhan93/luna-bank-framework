import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../../../../infra/time.mjs';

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
    value: '',
    checked: false,
    hidden: false,
    tabIndex: -1,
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
      /** @param {string} x @param {boolean} [f] */ toggle: (x, f) => {
        const on = f === undefined ? !classes.has(x) : !!f;
        if (on) classes.add(x); else classes.delete(x);
        node._cls = [...classes].join(' ');
        return on;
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
    click: () => { node.onclick?.({ stopPropagation() {} }); },
    focus: () => { node._focused = true; },
    /** @param {string} sel */ querySelectorAll: (sel) => {
      /** @param {any} n @param {string} part */
      const matchPart = (n, part) => {
        if (!n.tagName) return false;
        const attrM = part.match(/^([a-zA-Z0-9]+)\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
        if (attrM) return n.tagName.toLowerCase() === attrM[1].toLowerCase() && n.getAttribute(attrM[2]) === attrM[3];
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
/** @type {Map<string, string>} */
const storage = new Map();
/** @type {Map<string, Array<() => void>>} */
const winListeners = new Map();

const fakeWindow = {
  innerWidth: 1700,
  /** @param {string} t @param {() => void} fn */
  addEventListener: (t, fn) => {
    const list = winListeners.get(t) || [];
    list.push(fn);
    winListeners.set(t, list);
  },
  /** @param {string} t */
  dispatch: (t) => {
    for (const fn of winListeners.get(t) || []) fn();
  },
};

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id) ?? null,
  createElement: mkNode,
  addEventListener: () => {},
};
/** @type {Record<string, unknown>} */ (globalThis).window = fakeWindow;
/** @type {Record<string, unknown>} */ (globalThis).localStorage = {
  getItem: (/** @type {string} */ k) => storage.get(k) ?? null,
  setItem: (/** @type {string} */ k, /** @type {string} */ v) => { storage.set(k, String(v)); },
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '#kanban' };

const { ui } = await import('../../core/state.mjs');
const { kb } = await import('../../core/kanban-state.mjs');
const { init, saveKanbanState, restoreKanbanState, kanbanView } = await import('./board.mjs');

/** @param {Record<string, any>} [opts] */
const resetDom = (opts = {}) => {
  byId.clear();
  storage.clear();
  for (const id of ['q', 'k', 'pj', 's']) {
    const n = mkNode(id === 'pj' || id === 's' ? 'select' : 'input');
    n.setAttribute('id', id);
    byId.set(id, n);
  }
  byId.get('s').value = 'created';
  for (const id of ['hd', 'uc']) {
    const n = mkNode('input');
    n.setAttribute('id', id);
    byId.set(id, n);
  }
  const r = mkNode('main');
  r.setAttribute('id', 'r');
  byId.set('r', r);
  const drawer = mkNode('aside');
  drawer.setAttribute('id', 'kb-drawer');
  byId.set('kb-drawer', drawer);

  fakeWindow.innerWidth = 1700;
  /** @type {Record<string, unknown>} */ (globalThis).location = { hash: '#kanban' };

  kb.quotaState = { data: null, error: null, fetchedAt: 0, inFlight: null };
  kb.questionsState = { data: null, error: null, fetchedAt: 0, inFlight: null };
  kb.drawerPath = null;
  kb.drawerParsed = null;
  kb.pendingBlockedPrompt = null;
  kb.kanbanState = { cols: {}, group: 'parent', parent: '', stale: false, sidebarOpen: false, sidebarTab: 'questions' };
  kb.kanbanBank = null;
  kb.showAllDone = false;
  kb.lastSidebarNarrow = false;

  ui.$ = (id) => byId.get(id) ?? null;
  ui.api = async (path) => {
    if (path === '/api/quota') return /** @type {any} */ ({ ok: true, status: 200, json: async () => ({ rows: [], errors: {} }) });
    if (path === '/api/questions') return /** @type {any} */ ({ ok: true, status: 200, json: async () => ({ rows: [] }) });
    return /** @type {any} */ ({ ok: true, status: 200, json: async () => ({}), text: async () => '' });
  };
  init({ home: opts.home, load: opts.load, now: () => 1_700_000_000_000 });
};

test('saveKanbanState and restoreKanbanState persist per bank and ignore repeat restore on same bank', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank-a', files: [], trash: [], kinds: [] };
  kb.kanbanState.group = 'none';
  kb.kanbanState.cols.triage = false;
  saveKanbanState();

  const stored = storage.get('bank-ui-kanban:/tmp/bank-a');
  assert.ok(stored);
  assert.equal(JSON.parse(stored).group, 'none');

  kb.kanbanState.group = 'parent';
  kb.kanbanBank = null;
  restoreKanbanState();
  assert.equal(kb.kanbanBank, '/tmp/bank-a');
  assert.equal(kb.kanbanState.group, 'none');
  assert.equal(kb.kanbanState.cols.triage, false);

  storage.set('bank-ui-kanban:/tmp/bank-a', JSON.stringify({ group: 'parent' }));
  restoreKanbanState();
  assert.equal(kb.kanbanState.group, 'none', 'does not re-read when bank unchanged');

  ui.S = { bank: '/tmp/bank-b', files: [], trash: [], kinds: [] };
  restoreKanbanState();
  assert.equal(kb.kanbanBank, '/tmp/bank-b');
  assert.equal(kb.kanbanState.group, 'parent');
});

test('kanbanView renders columns, parent grouping, filters, done window toggle, rail persistence, and home action', () => {
  let homeCalls = 0;
  resetDom({ home: () => { homeCalls += 1; } });
  const recentDone = today(new Date(Date.now() - 2 * 86_400_000));
  const oldDone = today(new Date(Date.now() - 30 * 86_400_000));

  ui.S = {
    bank: '/tmp/bank',
    trash: [],
    kinds: [],
    files: [
      { p: 'work/alpha/backlog/triage-1.md', dir: 'work/alpha/backlog', status: 'triage', state: 'open', title: 'Triage One', flags: ['gh as of 2h'] },
      { p: 'work/alpha/backlog/ready-1.md', dir: 'work/alpha/backlog', status: 'ready', state: 'open', title: 'Ready One', parent: 'epic-a', idle: 5, idleTier: 'amber' },
      { p: 'work/alpha/backlog/ready-2.md', dir: 'work/alpha/backlog', status: 'ready', state: 'open', title: 'Ready Two', parent: 'epic-b' },
      { p: `work/alpha/backlog/done/done-new-${recentDone}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: recentDone, finishedAt: recentDone, finishedDateOnly: true, title: 'Done New' },
      { p: `work/alpha/backlog/done/done-old-${oldDone}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: oldDone, finishedAt: oldDone, finishedDateOnly: true, title: 'Done Old' },
    ],
  };

  kanbanView();
  const r = byId.get('r');
  const cols = r.querySelectorAll('.kanban-col');
  assert.equal(cols.length, 7);
  /** @param {string} st */
  const colOf = (st) => cols.find((/** @type {any} */ c) => c.getAttribute('data-state') === st);

  assert.match(r.querySelector('.gh-warn')?.textAll() || '', /PR status 2h old/);
  assert.equal(colOf('triage').classList.contains('rail'), true);
  assert.equal(colOf('done').classList.contains('rail'), true);
  assert.equal(colOf('ready').classList.contains('rail'), false);
  assert.deepEqual(colOf('ready').querySelectorAll('.group-label').map((/** @type {any} */ g) => g.textContent), ['▾ epic-a (1)', '▾ epic-b (1)']);

  assert.deepEqual(colOf('done').querySelectorAll('.kcard').map((/** @type {any} */ c) => c.title), [`work/alpha/backlog/done/done-new-${recentDone}.md`]);
  colOf('done').querySelector('.showall').click();
  assert.equal(byId.get('r').querySelectorAll('.kanban-col').find((/** @type {any} */ c) => c.getAttribute('data-state') === 'done').querySelectorAll('.kcard').length, 2);

  byId.get('r').querySelectorAll('.kanban-col').find((/** @type {any} */ c) => c.getAttribute('data-state') === 'ready').querySelector('.x').click();
  assert.equal(kb.kanbanState.cols.ready, true);
  assert.equal(JSON.parse(storage.get('bank-ui-kanban:/tmp/bank') || '{}').cols.ready, true);

  const parSel = byId.get('r').querySelector('.kb-par');
  parSel.value = 'epic-a';
  parSel.onchange();
  assert.deepEqual(byId.get('r').querySelectorAll('.kcard').map((/** @type {any} */ c) => c.title), ['work/alpha/backlog/ready-1.md']);

  const staleCb = byId.get('r').querySelector('.kb-stale').querySelector('input');
  staleCb.checked = true;
  staleCb.onchange();
  assert.equal(byId.get('r').querySelectorAll('.kcard').length, 1);

  byId.get('r').querySelector('.kanban-head-right').querySelector('.btn').click();
  assert.equal(homeCalls, 1);
});

test('window resize folds triage and done rails when sidebar is open and width drops below 1600 without mutating cols', () => {
  resetDom();
  ui.S = {
    bank: '/tmp/bank',
    trash: [],
    kinds: [],
    files: [
      { p: 'work/alpha/backlog/triage-1.md', dir: 'work/alpha/backlog', status: 'triage', state: 'open', title: 'Triage One' },
      { p: 'work/alpha/backlog/ready-1.md', dir: 'work/alpha/backlog', status: 'ready', state: 'open', title: 'Ready One' },
    ],
  };
  kb.kanbanState.cols = { triage: false, done: false };
  kb.kanbanState.sidebarOpen = true;
  kanbanView();

  const colOf = (/** @type {string} */ st) => byId.get('r').querySelectorAll('.kanban-col').find((/** @type {any} */ c) => c.getAttribute('data-state') === st);
  assert.equal(colOf('triage').classList.contains('rail'), false);

  fakeWindow.innerWidth = 1400;
  fakeWindow.dispatch('resize');
  assert.equal(colOf('triage').classList.contains('rail'), true);
  assert.equal(colOf('done').classList.contains('rail'), true);
  assert.equal(colOf('ready').classList.contains('rail'), false);
  assert.equal(kb.kanbanState.cols.triage, false);
  assert.equal(kb.kanbanState.cols.done, false);
});
