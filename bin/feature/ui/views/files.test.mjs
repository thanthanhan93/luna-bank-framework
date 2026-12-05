import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @param {string} tag */
const mkNode = (tag) => {
  const attrs = new Map();
  const classes = new Set();
  /** @type {Record<string, any>} */
  const node = {
    tagName: tag.toUpperCase(),
    _cls: '',
    get className() { return node._cls; },
    set className(v) {
      node._cls = String(v || '');
      classes.clear();
      for (const c of node._cls.split(/\s+/).filter(Boolean)) classes.add(c);
    },
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    open: false,
    scrollTop: 0,
    title: '',
    href: '',
    type: '',
    tabIndex: 0,
    children: [],
    classList: {
      /** @param {string} c */ add: (c) => { classes.add(c); node._cls = [...classes].join(' '); },
      /** @param {string} c */ contains: (c) => classes.has(c),
    },
    /** @param {string} k @param {unknown} v */ setAttribute: (k, v) => attrs.set(k, String(v)),
    /** @param {string} k */ getAttribute: (k) => attrs.get(k) ?? null,
    /** @param {...unknown} xs */ append: (...xs) => {
      for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { textContent: x, children: [] } : x);
    },
    /** @param {...unknown} xs */ replaceChildren: (...xs) => { node.children = []; node.append(...xs); },
    /** @param {string} sel */ querySelector: (sel) => {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      if (sel === ':scope > summary > .badge') {
        const sum = node.children.find((/** @type {any} */ c) => c.tagName === 'SUMMARY');
        return sum?.children.find((/** @type {any} */ c) => c.classList?.contains('badge')) || null;
      }
      /** @param {any} n @returns {any} */
      const find = (n) => {
        if (cls && n.classList?.contains(cls)) return n;
        for (const c of n.children || []) { const hit = find(c); if (hit) return hit; }
        return null;
      };
      for (const c of node.children) { const hit = find(c); if (hit) return hit; }
      return null;
    },
    insertBefore: (/** @type {any} */ n) => { node.children.unshift(n); },
    scrollIntoView: () => {},
    focus: () => {},
  };
  return node;
};

/** @type {Map<string, any>} */
const byId = new Map();
for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 't', 'r']) byId.set(id, mkNode('div'));
byId.get('s').value = 'created';

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id),
  createElement: mkNode,
  activeElement: null,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '' };
/** @type {Record<string, unknown>} */ (globalThis).confirm = () => true;
/** @type {Record<string, unknown>} */ (globalThis).alert = () => {};

const { ui } = await import('../core/state.mjs');
const { scopeChip, group, baseSort, filterFiles, draw, buildRefs, show, init } = await import('./files.mjs');

test('scopeChip, group, baseSort, filterFiles, draw, buildRefs, and show manage files view state', async () => {
  ui.S = {
    files: [
      { p: 'rules/global/a.md', dir: 'rules/global', summary: 'Rule A', created: '2026-12-01', mtime: '2026-12-02', lines: 3, tracked: true, refs: ['knowledge/p/n.md'] },
      { p: 'work/p/backlog/b.md', dir: 'work/p/backlog', summary: 'Task B', created: '2026-12-03', mtime: '2026-12-03', status: 'ready', state: 'open', kind: 'feat', lines: 5, tracked: false },
    ],
    trash: [],
    kinds: ['rules', 'work'],
  };
  ui.opened = new Set(['#open']);
  assert.equal(scopeChip(ui.S.files[0]).className, 'chip chip-global');

  const g = group('rules/global', [], 'rules/global', false);
  assert.equal(g.open, false);
  g.open = true;
  g.ontoggle?.(/** @type {any} */ ({}));
  assert.equal(ui.opened.has('rules/global'), true);

  assert.equal(filterFiles().length, 2);
  assert.equal(filterFiles('kanban').length, 1);
  assert.equal(baseSort([...ui.S.files])[0].p, 'work/p/backlog/b.md');

  draw();
  assert.ok(byId.get('t').children.length >= 2);

  const refs = buildRefs({ refs: ['rules/global/a.md', 'work/p/log/2026-12-05-stub-1.md'] });
  assert.equal(refs.className, 'refs');

  /** @type {string[]} */
  const events = [];
  ui.api = async (path, method = 'GET') => {
    events.push(`${method} ${path}`);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, text: async () => '# Hello\n' }));
  };
  init({
    setActiveView: (v) => events.push(`view:${v}`),
    home: () => events.push('home'),
    load: () => events.push('load'),
  });
  await show('rules/global/a.md');
  assert.equal(ui.cur, 'rules/global/a.md');
  assert.deepEqual(events, ['view:files', 'GET /api/file?p=rules%2Fglobal%2Fa.md']);
  const doc = byId.get('r').children[0];
  assert.equal(doc.className, 'doc');
});
