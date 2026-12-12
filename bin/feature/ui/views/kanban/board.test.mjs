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
    focus: () => { node._focused = true; /** @type {any} */ (globalThis.document).activeElement = node; },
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

/** @type {Map<string, Array<(e: any) => void>>} */
const docListeners = new Map();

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
  addEventListener: (/** @type {string} */ t, /** @type {(e: any) => void} */ fn) => {
    const list = docListeners.get(t) || [];
    list.push(fn);
    docListeners.set(t, list);
  },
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
  kb.kanbanState = { cols: {}, hiddenCols: [], view: 'swimlane', swimBy: 'parent', collapsed: {}, parent: '', tags: [], sidebarOpen: false, sidebarTab: 'questions' };
  kb.kanbanBank = null;
  kb.showAllDone = false;
  kb.openDoneCells = new Set();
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
  kb.kanbanState.view = 'columns';
  kb.kanbanState.cols.triage = false;
  saveKanbanState();

  const stored = storage.get('bank-ui-kanban:/tmp/bank-a');
  assert.ok(stored);
  assert.equal(JSON.parse(stored).view, 'columns');

  kb.kanbanState.view = 'swimlane';
  kb.kanbanBank = null;
  kb.kanbanState.hiddenCols = [];
  restoreKanbanState();
  assert.equal(kb.kanbanBank, '/tmp/bank-a');
  assert.equal(kb.kanbanState.view, 'columns');
  assert.equal(kb.kanbanState.cols.triage, false);

  storage.set('bank-ui-kanban:/tmp/bank-a', JSON.stringify({ view: 'swimlane' }));
  restoreKanbanState();
  assert.equal(kb.kanbanState.view, 'columns', 'does not re-read when bank unchanged');

  ui.S = { bank: '/tmp/bank-b', files: [], trash: [], kinds: [] };
  restoreKanbanState();
  assert.equal(kb.kanbanBank, '/tmp/bank-b');
  assert.equal(kb.kanbanState.view, 'swimlane', 'a bank with nothing saved opens in swimlane');
});

test('columns view: parent group labels, parent chip filter, done window toggle, rail persistence, and home action', () => {
  let homeCalls = 0;
  resetDom({ home: () => { homeCalls += 1; } });
  kb.kanbanState.view = 'columns';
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
      { p: 'work/alpha/backlog/epic-a.md', dir: 'work/alpha/backlog', status: 'todo', state: 'open', title: 'Epic A', color: 'teal' },
      { p: `work/alpha/backlog/done/done-new-${recentDone}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: recentDone, finishedAt: recentDone, finishedDateOnly: true, title: 'Done New' },
      { p: `work/alpha/backlog/done/done-old-${oldDone}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: oldDone, finishedAt: oldDone, finishedDateOnly: true, title: 'Done Old' },
    ],
  };

  kanbanView();
  const r = byId.get('r');
  const cols = r.querySelectorAll('.kanban-col');
  assert.equal(cols.length, 7);
  assert.equal(r.querySelectorAll('.lanes').length, 0);
  /** @param {string} st */
  const colOf = (st) => cols.find((/** @type {any} */ c) => c.getAttribute('data-state') === st);

  assert.match(r.querySelector('.gh-warn')?.textAll() || '', /PR status 2h old/);
  assert.equal(colOf('triage').classList.contains('rail'), true);
  assert.equal(colOf('done').classList.contains('rail'), true);
  assert.equal(colOf('ready').classList.contains('rail'), false);
  assert.deepEqual(colOf('ready').querySelectorAll('.group-label').map((/** @type {any} */ g) => g.textContent), ['▾ epic-a (1)', '▾ epic-b (1)']);
  const labelOf = (/** @type {string} */ t) => colOf('ready').querySelectorAll('.group-label').find((/** @type {any} */ g) => g.textContent.includes(t));
  assert.equal(labelOf('epic-a').style.cssText, '--h:173', 'group label takes the parent colour');
  assert.equal(labelOf('epic-b').style.cssText, undefined, 'a parent without a colour stays plain');

  assert.deepEqual(colOf('done').querySelectorAll('.kcard').map((/** @type {any} */ c) => c.title), [`work/alpha/backlog/done/done-new-${recentDone}.md`]);
  colOf('done').querySelector('.showall').click();
  assert.equal(byId.get('r').querySelectorAll('.kanban-col').find((/** @type {any} */ c) => c.getAttribute('data-state') === 'done').querySelectorAll('.kcard').length, 2);

  byId.get('r').querySelectorAll('.kanban-col').find((/** @type {any} */ c) => c.getAttribute('data-state') === 'ready').querySelector('.x').click();
  assert.equal(kb.kanbanState.cols.ready, true);
  assert.equal(JSON.parse(storage.get('bank-ui-kanban:/tmp/bank') || '{}').cols.ready, true);

  assert.equal(byId.get('r').querySelector('.kb-grp'), null, 'group by parent select is gone');
  assert.equal(byId.get('r').querySelector('.kb-par'), null, 'parent: all dropdown is gone');
  assert.equal(byId.get('r').querySelector('.kb-stale'), null, 'stale only is gone');

  byId.get('r').querySelector('.kanban-head-right').querySelector('.btn').click();
  assert.equal(homeCalls, 1);
});


/** @param {string} id */
const laneHdr = (id) => byId.get('r').querySelectorAll('.swim').find((/** @type {any} */ h) => h.getAttribute('data-lane') === id);
const laneIds = () => byId.get('r').querySelectorAll('.swim').map((/** @type {any} */ h) => h.getAttribute('data-lane'));
const cardPaths = () => byId.get('r').querySelectorAll('.kcard').map((/** @type {any} */ c) => c.title);
const btn = (/** @type {string} */ v) => byId.get('r').querySelectorAll('.kb-seg').flatMap((/** @type {any} */ g) => g.children).find((/** @type {any} */ b) => b.getAttribute('data-value') === v);

const days = (/** @type {number} */ n) => today(new Date(Date.now() - n * 86_400_000));
/** @returns {any[]} */
const swimFiles = () => {
  const recent = days(2), old = days(30);
  return [
    { p: 'work/alpha/backlog/lbf-1-epic.md', dir: 'work/alpha/backlog', status: 'ready', state: 'open', key: 'LBF-1', title: 'Epic', color: 'teal', tags: ['audit'] },
    { p: 'work/alpha/backlog/kid-run.md', dir: 'work/alpha/backlog', status: 'running', state: 'open', title: 'Kid Run', parent: 'lbf-1-epic', tags: ['audit', 'ui'] },
    { p: `work/alpha/backlog/done/kid-ok-${recent}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: recent, finishedAt: recent, finishedDateOnly: true, title: 'Kid Ok', parent: 'lbf-1-epic' },
    { p: `work/alpha/backlog/done/lbf-2-shut-${recent}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: recent, finishedAt: recent, finishedDateOnly: true, key: 'LBF-2', title: 'Shut', color: 'rose' },
    { p: `work/alpha/backlog/done/shut-kid-${recent}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: recent, finishedAt: recent, finishedDateOnly: true, title: 'Shut Kid', parent: 'lbf-2-shut' },
    { p: `work/alpha/backlog/done/shut-old-${old}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: old, finishedAt: old, finishedDateOnly: true, title: 'Shut Old', parent: 'lbf-2-shut' },
    { p: 'work/alpha/backlog/loose.md', dir: 'work/alpha/backlog', status: 'ready', state: 'open', title: 'Loose' },
    { p: `work/alpha/backlog/done/loose-done-${recent}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: recent, finishedAt: recent, finishedDateOnly: true, title: 'Loose Done' },
  ];
};

test('swimlane view is the first view: lanes by parent with open work, then no parent, then the closed section under a divider', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  const r = byId.get('r');
  assert.equal(r.querySelectorAll('.kanban-col').length, 0);
  assert.deepEqual(laneIds(), ['parent:lbf-1-epic', 'parent:', 'parent:lbf-2-shut', 'parent:-done']);
  assert.deepEqual(r.querySelectorAll('.lhead-cell').map((/** @type {any} */ h) => h.textContent), ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done']);

  const hdr = laneHdr('parent:lbf-1-epic');
  assert.match(hdr.textAll(), /LBF-1 · Epic/);
  assert.match(hdr.textAll(), /1\/2 done/);
  assert.equal(hdr.querySelector('.bar').querySelector('i').style.width, '50%');
  assert.equal(hdr.style.cssText, '--h:173');
  assert.deepEqual(hdr.querySelector('.counts').children.map((/** @type {any} */ c) => c.textContent), ['ready 1', 'running 1', 'done 1']);
  assert.equal(hdr.getAttribute('aria-expanded'), 'true');

  assert.match(r.querySelector('.divider').textAll(), /CLOSED · last 14 days · 1 group \+ 1 item with no parent/);
  assert.equal(laneHdr('parent:lbf-2-shut').classList.contains('closed'), true);
  assert.equal(laneHdr('parent:lbf-2-shut').getAttribute('aria-expanded'), 'false', 'closed groups start collapsed');
  assert.equal(laneHdr('parent:lbf-2-shut').style.cssText, '--h:346', 'a closed group keeps its colour');
  assert.equal(laneHdr('parent:-done').getAttribute('aria-expanded'), 'false');
  assert.match(laneHdr('parent:-done').textAll(), /no parent · done/);
  assert.deepEqual(cardPaths().sort(), ['work/alpha/backlog/kid-run.md', 'work/alpha/backlog/lbf-1-epic.md', 'work/alpha/backlog/loose.md'].sort(), 'cards: open work only; done sits behind the chip, closed rows are collapsed');
});

test('swimlane: done cell is a chip that expands and collapses; the header click collapses a lane and the choice persists', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  const doneChip = () => byId.get('r').querySelectorAll('.donechip');
  assert.deepEqual(doneChip().map((/** @type {any} */ c) => c.textContent), ['✓ 1 done ▸']);
  doneChip()[0].click();
  assert.equal(cardPaths().filter((/** @type {string} */ p) => p.includes('kid-ok')).length, 1);
  assert.deepEqual(doneChip().map((/** @type {any} */ c) => c.textContent), ['hide done ▴']);
  doneChip()[0].click();
  assert.equal(cardPaths().filter((/** @type {string} */ p) => p.includes('kid-ok')).length, 0);

  laneHdr('parent:lbf-1-epic').click();
  assert.equal(laneHdr('parent:lbf-1-epic').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(cardPaths(), ['work/alpha/backlog/loose.md']);
  assert.equal(kb.kanbanState.collapsed['parent:lbf-1-epic'], true);
  assert.equal(JSON.parse(storage.get('bank-ui-kanban:/tmp/bank') || '{}').collapsed['parent:lbf-1-epic'], true);

  laneHdr('parent:lbf-2-shut').onkeydown({ key: 'Enter', preventDefault() {} });
  assert.equal(laneHdr('parent:lbf-2-shut').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(cardPaths().filter((/** @type {string} */ p) => p.includes('shut')).length, 2, 'an opened closed group shows its done cards inside the window');
});

test('a re-render keeps the scroll position of the swimlane grid and of each column list', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  const r = byId.get('r');
  kanbanView();
  Object.assign(r.querySelector('.lanes'), { scrollTop: 1500, scrollLeft: 40 });
  kanbanView();
  assert.equal(r.querySelector('.lanes').scrollTop, 1500);
  assert.equal(r.querySelector('.lanes').scrollLeft, 40);

  kb.kanbanState.view = 'columns';
  kanbanView();
  r.querySelector('.kanban-board').scrollLeft = 90;
  r.querySelectorAll('.kanban-list')[2].scrollTop = 300;
  kanbanView();
  assert.equal(r.querySelector('.kanban-board').scrollLeft, 90);
  assert.equal(r.querySelectorAll('.kanban-list')[2].scrollTop, 300);
});

test('swimlane: collapse all and expand all set every lane, closed ones included', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  byId.get('r').querySelector('.kb-collapse-all').click();
  assert.deepEqual(byId.get('r').querySelectorAll('.swim').map((/** @type {any} */ h) => h.getAttribute('aria-expanded')), ['false', 'false', 'false', 'false']);
  assert.deepEqual(cardPaths(), []);
  byId.get('r').querySelector('.kb-expand-all').click();
  assert.deepEqual(byId.get('r').querySelectorAll('.swim').map((/** @type {any} */ h) => h.getAttribute('aria-expanded')), ['true', 'true', 'true', 'true']);
});

test('swimlane: a done parent with an open child keeps an open lane; show all done brings the old closed child back', () => {
  resetDom();
  const files = swimFiles();
  files.push({ p: 'work/alpha/backlog/shut-new.md', dir: 'work/alpha/backlog', status: 'todo', state: 'open', title: 'Shut New', parent: 'lbf-2-shut' });
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files };
  kanbanView();
  assert.deepEqual(laneIds(), ['parent:lbf-1-epic', 'parent:lbf-2-shut', 'parent:', 'parent:-done'], 'open parent first, then the done parent with an open child, then no parent');
  assert.match(laneHdr('parent:lbf-2-shut').textAll(), /parent done, open children/);
  assert.equal(laneHdr('parent:lbf-2-shut').classList.contains('closed'), false);
  assert.equal(laneHdr('parent:lbf-2-shut').getAttribute('aria-expanded'), 'true');

  const files2 = swimFiles();
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: files2 };
  kanbanView();
  const show = byId.get('r').querySelector('.divider').querySelector('.showall');
  assert.equal(show.textContent, 'show all done (+1)');
  show.click();
  assert.match(byId.get('r').querySelector('.divider').textAll(), /all time/);
  laneHdr('parent:lbf-2-shut').click();
  assert.equal(cardPaths().filter((/** @type {string} */ p) => p.includes('shut-old')).length, 1);
});

test('swimlane: when every done item is older than the window, show all done is still offered and brings them back', () => {
  resetDom();
  const old = days(30);
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: [
    { p: 'work/alpha/backlog/open-one.md', dir: 'work/alpha/backlog', status: 'ready', state: 'open', title: 'Open One' },
    { p: `work/alpha/backlog/done/old-one-${old}.md`, dir: 'work/alpha/backlog/done', status: 'done', state: 'done', doneDate: old, finishedAt: old, finishedDateOnly: true, title: 'Old One' },
  ] };
  kanbanView();
  assert.equal(byId.get('r').querySelector('.divider').querySelector('.showall').textContent, 'show all done (+1)');
  assert.equal(byId.get('r').querySelectorAll('.swim').length, 1, 'no closed lane inside the window');
  byId.get('r').querySelector('.showall').click();
  assert.deepEqual(laneIds(), ['parent:', 'parent:-done']);
  assert.equal(byId.get('r').querySelector('.showall').textContent, 'show last 14d');
});

test('toolbar: view and swimlane-by toggles persist; parent colour chips filter and clear on a second click; tag chips filter; legacy controls are absent', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  const r = () => byId.get('r');
  assert.equal(r().querySelector('.kb-grp'), null);
  assert.equal(r().querySelector('.kb-par'), null);
  assert.equal(r().querySelector('.kb-stale'), null);
  const chipTexts = (/** @type {string} */ cls) => r().querySelector(cls).children.map((/** @type {any} */ c) => c.textContent);
  assert.deepEqual(chipTexts('.kb-parent-chips'), ['LBF-1'], 'chips only for parents with open work');
  assert.equal(r().querySelector('.kb-pchip').style.cssText, '--h:173');
  assert.deepEqual(chipTexts('.kb-tag-chips'), ['#audit', '#ui']);

  r().querySelector('.kb-pchip').click();
  assert.equal(kb.kanbanState.parent, 'lbf-1-epic');
  assert.deepEqual(laneIds(), ['parent:lbf-1-epic']);
  assert.equal(r().querySelector('.kb-pchip').classList.contains('on'), true);
  r().querySelector('.kb-pchip').click();
  assert.equal(kb.kanbanState.parent, '');
  assert.equal(laneIds().length, 4);

  r().querySelector('.kb-tag-chips').children[1].click();
  assert.deepEqual(kb.kanbanState.tags, ['ui']);
  assert.deepEqual(cardPaths(), ['work/alpha/backlog/kid-run.md']);
  r().querySelector('.kb-tag-chips').children[1].click();
  assert.deepEqual(kb.kanbanState.tags, []);

  btn('tag').click();
  assert.equal(kb.kanbanState.swimBy, 'tag');
  btn('columns').click();
  assert.equal(kb.kanbanState.view, 'columns');
  assert.equal(r().querySelectorAll('.kanban-col').length, 7);
  assert.equal(r().querySelector('.kb-collapse-all'), null, 'collapse all is a swimlane control');
  assert.equal(r().querySelectorAll('.kb-seg').length, 1, 'the Parent | Tag toggle is a swimlane control');
  const saved = JSON.parse(storage.get('bank-ui-kanban:/tmp/bank') || '{}');
  assert.deepEqual([saved.view, saved.swimBy], ['columns', 'tag']);
  btn('swimlane').click();
  assert.equal(r().querySelectorAll('.lanes').length, 1);
});

test('toolbar: a saved parent or tag that no longer exists is ignored rather than hiding the board', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kb.kanbanState.parent = 'gone-parent';
  kb.kanbanState.tags = ['gone-tag'];
  kanbanView();
  assert.equal(laneIds().length, 4);
});

test('swimlane by tag: one lane per tag plus no tag, parent line on cards, filters apply', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kb.kanbanState.swimBy = 'tag';
  kanbanView();
  assert.deepEqual(laneIds(), ['tag:audit', 'tag:ui', 'tag:']);
  assert.deepEqual(byId.get('r').querySelectorAll('.swim').map((/** @type {any} */ h) => h.querySelector('.name').textContent), ['#audit', '#ui', 'no tag']);
  assert.doesNotMatch(byId.get('r').textAll(), /CLOSED/, 'no closed section by tag');
  const kid = byId.get('r').querySelectorAll('.kcard').find((/** @type {any} */ c) => c.title.endsWith('kid-run.md'));
  assert.equal(kid.querySelector('.par').textContent, '↳ lbf-1-epic');
  assert.equal(byId.get('r').querySelectorAll('.kcard').filter((/** @type {any} */ c) => c.title.endsWith('kid-run.md')).length, 2, 'an item with two tags sits in both lanes');

  byId.get('r').querySelector('.kb-pchip').click();
  assert.deepEqual(laneIds(), ['tag:audit', 'tag:ui', 'tag:'], 'the parent filter keeps lanes of that group: its done kid has no tag');
  assert.equal(cardPaths().some((/** @type {string} */ p) => p.endsWith('loose.md')), false, 'an item outside the chosen parent is gone');
});

test('cards carry the group colour in both views: parent strong, child lighter, plain without a colour', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  const byPath = (/** @type {string} */ end) => byId.get('r').querySelectorAll('.kcard').find((/** @type {any} */ c) => c.title.endsWith(end));
  assert.equal(byPath('lbf-1-epic.md').style.cssText, '--h:173');
  assert.equal(byPath('lbf-1-epic.md').classList.contains('kcard-parent'), true);
  assert.equal(byPath('kid-run.md').style.cssText, '--h:173');
  assert.equal(byPath('kid-run.md').classList.contains('kcard-parent'), false);
  assert.equal(byPath('loose.md').classList.contains('hued'), false);
  kb.kanbanState.view = 'columns';
  kanbanView();
  assert.equal(byPath('kid-run.md').style.cssText, '--h:173');
});

test('swimlane shows the Why blocked prompt when a card is dropped on blocked', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kb.pendingBlockedPrompt = { p: 'work/alpha/backlog/kid-run.md' };
  kanbanView();
  assert.match(byId.get('r').textAll(), /Why blocked\?/);
});

test('state saved before the swimlane board restores into the swimlane view and drops group and stale', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  storage.set('bank-ui-kanban:/tmp/bank', JSON.stringify({ cols: { ready: true }, group: 'none', stale: true, parent: 'lbf-1-epic' }));
  restoreKanbanState();
  kanbanView();
  assert.equal(kb.kanbanState.view, 'swimlane');
  assert.equal(byId.get('r').querySelectorAll('.lanes').length, 1);
  assert.deepEqual(laneIds(), ['parent:lbf-1-epic'], 'the saved parent filter still applies');
  saveKanbanState();
  const rewritten = JSON.parse(storage.get('bank-ui-kanban:/tmp/bank') || '{}');
  assert.equal('group' in rewritten || 'stale' in rewritten, false);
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
  kb.kanbanState.view = 'columns';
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

const colMenuBtn = () => byId.get('r').querySelector('.kb-colmenu-btn');
const menuBox = (/** @type {string} */ st) => byId.get('r').querySelectorAll('input').find((/** @type {any} */ b) => b.getAttribute('data-state') === st);
const headerCells = () => byId.get('r').querySelectorAll('.lhead-cell').map((/** @type {any} */ c) => c.textContent);
const dismiss = (/** @type {string} */ type, /** @type {any} */ e) => { for (const fn of docListeners.get(type) || []) fn(e); };

test('swimlane Columns menu: hiding a state drops its header and cells, shrinks the grid, keeps lane header counts dashed, and persists per bank', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  assert.equal(colMenuBtn().textContent, '⚙ Columns 7/7 ▾');
  assert.equal(byId.get('r').querySelector('.kb-colmenu-pop'), null, 'menu starts closed');
  colMenuBtn().click();
  const rows = byId.get('r').querySelectorAll('.kb-colmenu-row').map((/** @type {any} */ x) => x.textAll().trim().replace(/\s+/g, ' '));
  assert.deepEqual([rows, /** @type {any} */ (document).activeElement === colMenuBtn()], [['triage 0', 'todo 0', 'ready 2', 'running 1', 'review 0', 'blocked 0', 'done 5'], true], 'toggle keeps focus on the button');

  menuBox('running').onchange();
  assert.deepEqual(headerCells(), ['triage', 'todo', 'ready', 'review', 'blocked', 'done']);
  assert.deepEqual([colMenuBtn().textContent, byId.get('r').querySelector('.lanes').style.cssText], ['⚙ Columns 6/7 ▾', '--cols:6']);
  assert.equal(byId.get('r').querySelectorAll('.cell').filter((/** @type {any} */ c) => c.getAttribute('data-state') === 'running').length, 0);
  assert.deepEqual([byId.get('r').querySelector('.kb-colmenu-pop') !== null, /** @type {any} */ (document).activeElement === menuBox('running')], [true, true], 'menu stays open and the checkbox keeps focus');
  const spans = laneHdr('parent:lbf-1-epic').querySelector('.counts').children;
  assert.deepEqual(spans.map((/** @type {any} */ x) => [x.textContent, x.classList.contains('hid')]), [['ready 1', false], ['running 1', true], ['done 1', false]]);
  assert.deepEqual(JSON.parse(storage.get('bank-ui-kanban:/tmp/bank') || '{}').hiddenCols, ['running']);

  kb.kanbanBank = null;
  kb.kanbanState.hiddenCols = [];
  restoreKanbanState();
  assert.deepEqual(kb.kanbanState.hiddenCols, ['running']);
});

test('swimlane Columns menu: Show all restores every column', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kb.kanbanState.hiddenCols = ['todo', 'blocked'];
  kanbanView();
  assert.equal(headerCells().length, 5);
  colMenuBtn().click();
  byId.get('r').querySelector('.kb-colmenu-all').click();
  assert.deepEqual([headerCells().length, kb.kanbanState.hiddenCols, /** @type {any} */ (document).activeElement === colMenuBtn()], [7, [], true]);
});

test('swimlane Columns menu: the last shown column cannot be hidden', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kb.kanbanState.hiddenCols = ['triage', 'todo', 'ready', 'running', 'review', 'blocked'];
  kanbanView();
  colMenuBtn().click();
  assert.deepEqual([menuBox('done').disabled, menuBox('ready').disabled], [true, false]);
  menuBox('done').onchange();
  assert.deepEqual(headerCells(), ['done']);
  assert.equal(kb.kanbanState.hiddenCols.includes('done'), false);
});

test('swimlane Columns menu: closes on Escape and outside click, stays on inside click, and is absent in Columns view', () => {
  resetDom();
  ui.S = { bank: '/tmp/bank', trash: [], kinds: [], files: swimFiles() };
  kanbanView();
  const open = () => byId.get('r').querySelector('.kb-colmenu-pop') !== null;
  colMenuBtn().click();
  dismiss('keydown', { key: 'Escape' });
  assert.deepEqual([open(), /** @type {any} */ (document).activeElement === colMenuBtn()], [false, true], 'Escape closes and keeps focus on the toggle');
  colMenuBtn().click();
  dismiss('click', { target: { closest: () => ({}) } });
  assert.equal(open(), true, 'a click inside the menu keeps it open');
  dismiss('click', { target: { closest: () => null } });
  assert.equal(open(), false);

  btn('columns').click();
  assert.deepEqual([byId.get('r').querySelector('.kb-colmenu'), byId.get('r').querySelectorAll('.kanban-col').length], [null, 7]);
});
