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
    open: false,
    scrollTop: 0,
    title: '',
    children: [],
    classList: {
      /** @param {string} c */ contains: (c) => classes.has(c),
    },
    /** @param {string} k @param {unknown} v */ setAttribute: (k, v) => attrs.set(k, String(v)),
    /** @param {string} k */ getAttribute: (k) => attrs.get(k) ?? null,
    /** @param {...unknown} xs */ append: (...xs) => {
      for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { textContent: x, children: [] } : x);
    },
    /** @param {...unknown} xs */ replaceChildren: (...xs) => { node.children = []; node.append(...xs); },
    /** @param {string} sel */ querySelectorAll: (sel) => {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      /** @type {any[]} */
      const out = [];
      /** @param {any} n */
      const walk = (n) => {
        for (const c of n.children || []) {
          const hit = cls ? c.classList?.contains(cls) : c.tagName?.toLowerCase() === sel.toLowerCase();
          if (hit) out.push(c);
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

const rNode = mkNode('div');
/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => (id === 'r' ? rNode : null),
  createElement: mkNode,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '#guards' };

const { ui } = await import('../core/state.mjs');
const { init, guardsView, openGuards } = await import('./guards.mjs');

test('guardsView renders empty state and wires close button to home callback', () => {
  let wentHome = 0;
  init({ home: () => { wentHome += 1; } });
  const v = /** @type {any} */ (guardsView([]));
  assert.equal(v.className, 'gview');
  assert.match(v.textAll(), /No guards\./);
  const btn = v.querySelector('button');
  assert.equal(btn.getAttribute('aria-label'), 'Back to dashboard');
  btn.onclick?.({});
  assert.equal(wentHome, 1);
});

test('guardsView groups rows by moment, renders chips and closed declarations', () => {
  init({ home: () => {} });
  const v = /** @type {any} */ (guardsView([
    {
      id: 'g-blk',
      scope: 'global',
      effect: 'block',
      runs: 3,
      fires: 1,
      errors: 0,
      last: '2026-12-05',
      behaviour: 'block rm',
      event: ['before-tool'],
      fm: { id: 'g-blk', event: 'before-tool', effect: 'block', behaviour: 'block rm', tools: ['Bash', 'Edit'] },
      body: 'stop rm',
    },
    {
      id: 'g-oth',
      scope: 'proj',
      effect: 'audit',
      runs: 0,
      fires: 0,
      errors: 0,
      last: '-',
      behaviour: 'watch',
      event: [],
      fm: {},
    },
  ]));
  const text = v.textAll();
  assert.match(text, /2 guards: 1 block, 0 inject/);
  assert.deepEqual(v.querySelectorAll('.gview-sec').map((/** @type {any} */ n) => n.textAll()), [
    'before-tool: before a tool call runs',
    'other: no known moment declared',
  ]);
  assert.ok(v.querySelector('.gbox-block'));
  assert.ok(v.querySelector('.chip-eff-block'));
  assert.ok(v.querySelector('.gbox-other'));
  assert.ok(v.querySelector('.chip-eff-other'));
  assert.equal(v.querySelectorAll('.chip-t').length, 1);
  const decls = v.querySelectorAll('details');
  assert.equal(decls.length, 2);
  for (const d of decls) assert.equal(d.open, false);
  const firstDecl = v.querySelector('.gdecl');
  assert.match(firstDecl.textContent, /tools: Bash, Edit/);
  assert.match(firstDecl.textContent, /stop rm/);
});

test('openGuards fetches /api/guards, handles failure, and ignores stale responses', async () => {
  init({ home: () => {} });
  const loc = /** @type {{ hash: string }} */ (globalThis.location);

  loc.hash = '#guards';
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({
    ok: true,
    json: async () => [{ id: 'g-1', scope: 'global', effect: 'inject', runs: 1, fires: 1, errors: 0, last: '-', behaviour: 'hint', event: ['prompt-submit'], fm: {} }],
  }));
  await openGuards();
  assert.ok(rNode.querySelector('.gview'));

  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false }));
  await openGuards();
  assert.match(rNode.textAll(), /Could not load guards\./);

  ui.api = async () => {
    loc.hash = '';
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => [] }));
  };
  rNode.replaceChildren();
  await openGuards();
  assert.equal(rNode.querySelector('.gview'), null);
});
