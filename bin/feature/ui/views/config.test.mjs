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
    value: '',
    disabled: false,
    style: {},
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
      /** @param {any} n @returns {any} */
      const find = (n) => {
        if (cls && n.classList?.contains(cls)) return n;
        for (const c of n.children || []) { const hit = find(c); if (hit) return hit; }
        return null;
      };
      for (const c of node.children) { const hit = find(c); if (hit) return hit; }
      return null;
    },
    /** @param {string} sel */ querySelectorAll: (sel) => {
      /** @type {any[]} */
      const out = [];
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      /** @param {any} n */
      const walk = (n) => {
        if (cls && n.classList?.contains(cls)) out.push(n);
        else if (sel === 'button[role="switch"]' && n.tagName === 'BUTTON' && n.getAttribute?.('role') === 'switch') out.push(n);
        for (const c of n.children || []) walk(c);
      };
      for (const c of node.children) walk(c);
      return out;
    },
  };
  return node;
};

/** @type {Map<string, any>} */
const byId = new Map();
for (const id of ['pj', 'r']) byId.set(id, mkNode('div'));

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id),
  createElement: mkNode,
  activeElement: null,
};

const { ui } = await import('../core/state.mjs');
const { checkCard, contextCard, healthRow, configView } = await import('./config.mjs');

test('checkCard, contextCard, healthRow, and configView render both cards, Dead knowledge, and toggle POST', async () => {
  const z = { scope: 'p', rules: 50, index: 60, lines: 2, skills: 70, parts: { rules: 50, index: 0, skills: 70 }, session: 46000 };
  const c = { bad: [], warn: ['warn: high'], scope: 'p', limit: 44000, shared: { glossary: 10, protocol: 20, globalRules: 30, globalSkills: 40 }, sizes: [z] };
  /** @type {import('../core/dashboard.mjs').ContextData} */
  const x = { switchable: ['rules', 'index', 'skills'], off: [], subagent: { switchable: ['rules', 'skills'], off: ['skills'] }, shared: c.shared };

  ui.S = {
    bank: '/bank',
    files: [
      { p: 'knowledge/p/dead1.md', dir: 'knowledge/p', dead: true },
      { p: 'knowledge/p/live.md', dir: 'knowledge/p', dead: false },
      { p: 'knowledge/other/dead2.md', dir: 'knowledge/other', dead: true },
    ],
    trash: [],
    kinds: ['knowledge'],
  };
  byId.get('pj').value = 'p';

  const cc = checkCard(c, x, z, 'p');
  assert.equal(cc.querySelector('.over')?.textContent, 'over by 2,000');
  assert.match(cc.querySelector('.limit')?.children[0]?.textContent || '', /^Limit 44,000 /);
  const roomy = checkCard({ ...c, limit: 60000 }, x, z, 'p');
  assert.equal(roomy.querySelector('.over'), null);
  assert.match(roomy.querySelector('.limit')?.children[0]?.textContent || '', /^Limit 60,000 /);
  const limitKids = Array.from(roomy.querySelector('.limit')?.children || []);
  assert.equal(limitKids[limitKids.length - 1]?.textContent, '14,000 left');
  const kvs = cc.querySelectorAll('.kv');
  const deadKv = Array.from(kvs).find((/** @type {any} */ k) => k.children[0]?.textContent === 'Dead knowledge');
  assert.ok(deadKv);
  assert.equal(deadKv.children[1]?.textContent, '1');

  /** @type {string[]} */
  const apiCalls = [];
  ui.api = async (path, method = 'POST') => {
    apiCalls.push(`${method} ${path}`);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => ({ ...x, off: ['rules'] }) }));
  };
  /** @type {unknown[]} */
  const changes = [];
  const xc = contextCard(x, (nx) => { changes.push(nx); }, z, 'p');
  const switches = xc.querySelectorAll('button[role="switch"]');
  assert.equal(switches.length, 5);
  await /** @type {any} */ (switches[0]).onclick();
  assert.deepEqual(apiCalls, ['POST /api/context?name=rules&set=off']);
  assert.equal(changes.length, 1);

  ui.api = async (path) => /** @type {Response} */ (/** @type {unknown} */ ({
    ok: true,
    json: async () => (path.startsWith('/api/check') ? c : x),
  }));
  const hr = healthRow();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hr.children.length, 2);

  configView();
  await new Promise((r) => setTimeout(r, 0));
  const cv = byId.get('r').children[0];
  assert.ok(cv.classList.contains('config-view'));
  assert.equal(cv.querySelector('.health')?.children.length, 2);
});

test('healthRow shows a visible message when /api/check or /api/context fails, never an empty row', async () => {
  ui.api = async (path) => /** @type {Response} */ (/** @type {unknown} */ (path.startsWith('/api/check')
    ? { ok: false, status: 500, json: async () => ({}) }
    : { ok: true, status: 200, json: async () => ({}) }));
  const bad = healthRow();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(bad.children.length, 1);
  assert.match(bad.children[0].textContent, /Config unavailable: \/api\/check 500/);

  ui.api = async () => { throw new Error('network down'); };
  const down = healthRow();
  await new Promise((r) => setTimeout(r, 0));
  assert.match(down.children[0].textContent, /network down/);
});
