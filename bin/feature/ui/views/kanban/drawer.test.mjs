import { test } from 'node:test';
import assert from 'node:assert/strict';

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
    placeholder: '',
    value: '',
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
      /** @param {string} c @param {boolean} [f] */ toggle: (c, f) => {
        const on = f === undefined ? !classes.has(c) : !!f;
        if (on) classes.add(c);
        else classes.delete(c);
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
/** @type {Map<string, Array<(ev: unknown) => void>>} */
const docLs = new Map();
/** @type {string[]} */
const alerts = [];

const docObj = {
  getElementById: (/** @type {string} */ id) => byId.get(id) ?? null,
  createElement: mkNode,
  addEventListener: (/** @type {string} */ t, /** @type {(ev: unknown) => void} */ fn) => {
    const list = docLs.get(t) ?? [];
    list.push(fn);
    docLs.set(t, list);
  },
  dispatchEvent: (/** @type {{ type: string, key?: string }} */ ev) => {
    for (const fn of docLs.get(ev.type) ?? []) fn(ev);
  },
};

/** @type {Record<string, unknown>} */ (globalThis).document = docObj;
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '#kanban' };
/** @type {Record<string, unknown>} */ (globalThis).alert = (/** @type {string} */ msg) => { alerts.push(msg); };

const { ui } = await import('../../core/state.mjs');
const { kb } = await import('../../core/kanban-state.mjs');
const { init, openDrawer, closeDrawer, moveCard, blockedPromptEl } = await import('./drawer.mjs');

/** @param {import('./drawer.mjs').DrawerCallbacks} [extraCb] */
const setupDom = (extraCb = {}) => {
  byId.clear();
  alerts.length = 0;
  kb.drawerPath = null;
  kb.drawerParsed = null;
  kb.commentOrder = 'newest';
  kb.authorFilter = 'all';
  kb.expandedTodos = new Set();
  kb.pendingBlockedPrompt = null;
  byId.set('r', mkNode('main'));
  byId.set('kb-drawer', mkNode('aside'));
  byId.set('kb-backdrop', mkNode('div'));
  /** @type {Record<string, unknown>} */ (globalThis).location = { hash: '#kanban' };
  init(extraCb);
};

test('openDrawer renders sections, toggles todo/comments, navigates ref chips, and closes on backdrop or Esc', async () => {
  setupDom();
  const parentPath = 'work/p/backlog/epic-parent.md';
  const childPath = 'work/p/backlog/child-item.md';
  ui.S = {
    files: [
      { p: parentPath, dir: 'work/p/backlog', key: 'LBF-68', title: 'Parent Epic', status: 'ready', state: 'open', kind: 'feat' },
      { p: childPath, dir: 'work/p/backlog', key: 'LBF-72', title: 'Child Task', parent: 'epic-parent', status: 'running', state: 'open', kind: 'feat', assignee: 'claude', pr: 845 },
    ],
    trash: [],
    kinds: ['work'],
  };
  const card = mkNode('div');
  card.className = 'kcard';
  card.title = childPath;
  byId.get('r').append(card);

  /** @type {Record<string, string>} */
  const bodies = {
    [childPath]: [
      '---',
      'dispatch: ctx_abc123',
      '---',
      '# Child Task',
      'Intent: Connect to LBF-68 on PR #845 and `drawer.mjs`',
      'Parent: epic-parent',
      'Todo:',
      '- [ ] First very long todo item exceeding twenty four chars; more detail follows; Tests: drawer test',
      '- [x] Done step',
      '',
      '## Notes',
      '### Sub',
      '- Note `x`',
      '',
      '## Comments',
      '- 2026-12-03 10:00 dispatcher: assignee claude',
      '- 2026-12-05 11:00 user: Owner order: ship it',
    ].join('\n'),
    [parentPath]: '# Parent Epic\nIntent: Parent intent\n',
  };

  ui.api = async (path) => {
    const p = decodeURIComponent(path.split('p=')[1] || '');
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, text: async () => bodies[p] || '' }));
  };

  await openDrawer(childPath);
  const drawer = byId.get('kb-drawer');
  assert.equal(drawer.classList.contains('open'), true);
  assert.equal(byId.get('kb-backdrop').classList.contains('open'), true);
  assert.equal(card.classList.contains('active'), true);
  assert.match(drawer.querySelector('.todo-prog').textAll().trim(), /1\/2/);

  const firstTodo = drawer.querySelector('.todo-item');
  assert.equal(firstTodo.querySelector('.todo-more').textContent, 'more');
  firstTodo.click();
  assert.equal(drawer.querySelector('.todo-item').querySelector('.todo-more').textContent, 'less');

  assert.equal(drawer.querySelector('.day-hdr').textContent, '2026-12-05');
  drawer.querySelectorAll('.btn').find((/** @type {any} */ b) => b.id === 'toggleOrderBtn').click();
  assert.equal(drawer.querySelector('.day-hdr').textContent, '2026-12-03');

  const dispBtn = drawer.querySelectorAll('.f-btn').find((/** @type {any} */ b) => b.getAttribute('data-filter-author') === 'dispatcher');
  dispBtn.click();
  assert.equal(drawer.querySelectorAll('.c-row').length, 1);

  drawer.querySelector('.chip-ref').click();
  for (let i = 0; i < 4; i++) await Promise.resolve();
  assert.equal(kb.drawerPath, parentPath);
  assert.match(drawer.querySelector('.drawer-title').textContent, /Parent Epic/);
  assert.equal(drawer.querySelectorAll('.child-row').length, 1);

  docObj.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(kb.drawerPath, null);
  assert.equal(drawer.classList.contains('open'), false);
  assert.equal(card.classList.contains('active'), false);

  await openDrawer(childPath);
  assert.equal(drawer.classList.contains('open'), true);
  byId.get('kb-backdrop').click();
  assert.equal(drawer.classList.contains('open'), false);
  closeDrawer();
});

test('openDrawer renders drawer-error when /api/file fails and ignores stale responses', async () => {
  setupDom();
  ui.S = {
    files: [{ p: 'work/p/backlog/bad.md', dir: 'work/p/backlog', status: 'ready', state: 'open' }],
    trash: [],
    kinds: ['work'],
  };
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500, text: async () => 'boom' }));

  await openDrawer('work/p/backlog/bad.md');
  const errEl = byId.get('kb-drawer').querySelector('.drawer-error');
  assert.ok(errEl);
  assert.match(errEl.textAll(), /Failed to load item: boom/);
  byId.get('kb-drawer').querySelector('.drawer-close').click();
  assert.equal(byId.get('kb-drawer').classList.contains('open'), false);
});

test('moveCard and blockedPromptEl handle blocked prompt, Save, Skip, Escape, and move failures', async () => {
  const kanbanState = { cols: /** @type {Record<string, boolean>} */ ({ blocked: true }) };
  let saved = 0;
  let rendered = 0;
  let loaded = 0;
  setupDom({
    getKanbanState: () => kanbanState,
    saveKanbanState: () => { saved += 1; },
    kanbanView: () => { rendered += 1; },
    load: async () => { loaded += 1; },
  });
  const path = 'work/p/backlog/item.md';
  ui.S = {
    files: [{ p: path, dir: 'work/p/backlog', status: 'ready', state: 'open' }],
    trash: [],
    kinds: ['work'],
  };
  /** @type {string[]} */
  const posts = [];
  let failPost = false;
  ui.api = async (url, method) => {
    posts.push(`${method} ${url}`);
    if (failPost) return /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, text: async () => 'denied' }));
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, text: async () => 'ok' }));
  };

  await moveCard(path, 'blocked');
  assert.equal(posts.length, 0);
  assert.deepEqual(kb.pendingBlockedPrompt, { p: path });
  assert.equal(kanbanState.cols.blocked, false);
  assert.equal(saved, 1);
  assert.equal(rendered, 1);

  const prompt1 = blockedPromptEl(path);
  prompt1.input.onkeydown?.(/** @type {any} */ ({ key: 'Escape', preventDefault() {} }));
  assert.equal(kb.pendingBlockedPrompt, null);
  assert.equal(rendered, 2);

  const prompt2 = blockedPromptEl(path);
  prompt2.input.value = 'waiting on API';
  /** @type {any} */ (prompt2.wrap.querySelector('.drag-save')).click();
  for (let i = 0; i < 4; i++) await Promise.resolve();
  assert.equal(posts.length, 1);
  assert.match(posts[0], /status=blocked&comment=waiting%20on%20API/);
  assert.equal(ui.S.files[0].status, 'blocked');
  assert.equal(ui.S.files[0].blockedReason, 'waiting on API');
  assert.equal(loaded, 1);

  failPost = true;
  await moveCard(path, 'running');
  assert.deepEqual(alerts, ['move failed: denied']);
});
