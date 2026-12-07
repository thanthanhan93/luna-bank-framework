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
    checked: false,
    disabled: false,
    open: false,
    title: '',
    tabIndex: 0,
    style: {},
    children: [],
    listeners: new Map(),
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
    /** @param {string} t @param {(e: unknown) => void} fn */ addEventListener: (t, fn) => {
      node.listeners.set(t, [...(node.listeners.get(t) || []), fn]);
    },
    /** @param {{ type: string }} ev */ dispatchEvent: (ev) => {
      for (const fn of node.listeners.get(ev.type) || []) fn(ev);
    },
    click: () => node.onclick?.({ stopPropagation() {} }),
    scrollIntoView: () => {},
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
for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 't', 'r']) byId.set(id, mkNode('div'));
byId.get('s').value = 'created';

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id),
  createElement: mkNode,
  activeElement: null,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '' };

const { ui } = await import('../core/state.mjs');
const { dashItem, checkCard, contextCard, healthRow, dash, init } = await import('./dashboard.mjs');

test('dash renders stats, cards, sections, and triggers injected selectKindTab and input events', async () => {
  ui.S = {
    bank: '/bank',
    curate: '1 uncurated log',
    files: [
      { p: 'work/p/backlog/a.md', dir: 'work/p/backlog', status: 'blocked', created: '2026-12-03', mtime: '2026-12-04', summary: 'Blocked item' },
      { p: 'work/p/log/2026-12-01-s.md', dir: 'work/p/log', curated: false, created: '2026-12-01', mtime: '2026-12-02' },
      { p: 'knowledge/p/dead.md', dir: 'knowledge/p', dead: true, created: '2026-11-20', mtime: '2026-11-21' },
    ],
    trash: [],
    kinds: ['knowledge', 'work'],
  };
  ui.opened = new Set(['#open']);
  byId.get('pj').value = '';
  byId.get('uc').checked = false;
  byId.get('hd').checked = true;

  /** @type {string[]} */
  const events = [];
  byId.get('uc').addEventListener('input', () => events.push('uc:input'));
  byId.get('hd').addEventListener('input', () => events.push('hd:input'));

  const checkPayload = {
    bad: ['broken'],
    warn: ['warn: large note'],
    scope: 'p',
    shared: { glossary: 10, protocol: 20, globalRules: 30, globalSkills: 40 },
    sizes: [{ scope: 'p', rules: 50, index: 60, lines: 3, skills: 70, parts: { rules: 50, index: 0, skills: 70 }, session: 220 }],
  };
  const ctxPayload = {
    switchable: ['rules', 'index', 'skills'],
    off: ['index'],
    subagent: { switchable: ['rules', 'skills'], off: ['skills'] },
    shared: checkPayload.shared,
  };

  ui.api = async (path, method = 'GET') => {
    events.push(`${method} ${path}`);
    const data = path.startsWith('/api/check') ? checkPayload : ctxPayload;
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => data }));
  };

  init({ selectKindTab: (v) => events.push(`tab:${v}`) });
  dash();

  await new Promise((r) => setTimeout(r, 0));
  const root = byId.get('r').children[0];
  assert.equal(root.className, 'dash');
  assert.equal(root.querySelector('.dash-notice')?.textContent, '1 uncurated log');
  assert.equal(root.querySelector('.stat-uncurated')?.textContent, '1');
  assert.equal(root.querySelector('.stat-open')?.textContent, '1');
  assert.equal(root.querySelector('.stat-dead')?.textContent, '1');

  const cards = root.querySelectorAll('.dash-card');
  cards[1].click();
  assert.equal(byId.get('t').querySelector('.pin')?.open, true);
  cards[0].click();
  assert.equal(byId.get('uc').checked, true);
  cards[2].click();
  assert.equal(byId.get('hd').checked, false);

  assert.ok(events.includes('tab:work'));
  assert.ok(events.includes('uc:input'));
  assert.ok(events.includes('tab:knowledge'));
  assert.ok(events.includes('hd:input'));
  assert.ok(events.includes('GET /api/check?scope='));
  assert.ok(events.includes('GET /api/context'));
});

test('checkCard, contextCard, healthRow, and dashItem render check/context controls and item click', async () => {
  const z = { scope: 'p', rules: 50, index: 60, lines: 2, skills: 70, parts: { rules: 50, index: 0, skills: 70 }, session: 46000 };
  const c = { bad: [], warn: ['warn: high'], scope: 'p', shared: { glossary: 10, protocol: 20, globalRules: 30, globalSkills: 40 }, sizes: [z] };
  /** @type {import('../core/dashboard.mjs').ContextData} */
  const x = { switchable: ['rules', 'index', 'skills'], off: [], subagent: { switchable: ['rules', 'skills'], off: ['skills'] }, shared: c.shared };

  const cc = checkCard(c, x, z, 'p');
  assert.equal(cc.querySelector('.over')?.textContent, 'over by 1,000');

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

  const item = dashItem({ p: 'knowledge/p/n.md', dir: 'knowledge/p', summary: 'Note' });
  assert.equal(item.getAttribute('aria-label'), 'knowledge/p/n.md');
  assert.equal(item.querySelector('.dash-item-sum')?.textContent, 'Note');

  ui.api = async (path) => /** @type {Response} */ (/** @type {unknown} */ ({
    ok: true,
    json: async () => (path.startsWith('/api/check') ? c : x),
  }));
  byId.get('pj').value = 'p';
  const hr = healthRow();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hr.children.length, 2);
});

test('hookMatrixCard and adapterErrorsCard render CLI matrix and error rows', async () => {
  const { hookMatrixCard, adapterErrorsCard } = await import('./dashboard.mjs');
  const data = {
    clis: ['claude', 'opencode', 'agy'],
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse'],
    matrix: {
      claude: {
        SessionStart: { status: 'gh', lastTs: '', expected: ['guard'], landed: { guard: false } },
        UserPromptSubmit: { status: 'ok', lastTs: new Date(Date.now() - 120000).toISOString(), expected: ['guard'], landed: { guard: true } },
        PreToolUse: { status: 'ok', lastTs: new Date(Date.now() - 60000).toISOString(), expected: ['guard', 'ledger'], landed: { guard: true, ledger: false } },
      },
      opencode: {
        SessionStart: { status: 'gh', lastTs: '', expected: ['guard'], landed: { guard: false } },
        UserPromptSubmit: { status: 'act', lastTs: '', expected: ['guard'], landed: { guard: false } },
        PreToolUse: { status: 'ok', lastTs: new Date(Date.now() - 60000).toISOString(), expected: ['guard', 'ledger'], landed: { guard: true, ledger: true } },
      },
      agy: {
        SessionStart: { status: 'na', lastTs: '', expected: [], landed: {} },
        UserPromptSubmit: { status: 'ok', lastTs: new Date(Date.now() - 60000).toISOString(), expected: ['guard'], landed: { guard: true } },
        PreToolUse: { status: 'watch', lastTs: new Date(Date.now() - 3 * 86400000).toISOString(), expected: ['guard', 'ledger'], landed: { guard: true, ledger: false } },
      },
    },
    errors: {
      byCli: { claude: 0, opencode: 1, agy: 0 },
      total: 1,
      recent: [{ ts: new Date(Date.now() - 300000).toISOString(), cli: 'opencode', event: 'PreToolUse', detail: 'bank: timeout', project: 'demo' }],
    },
  };
  const mx = hookMatrixCard(data);
  const errs = adapterErrorsCard(data);
  assert.ok(mx.querySelector('.mx-table'));
  assert.ok(mx.querySelector('.mx-act'));
  assert.ok(mx.querySelector('.mx-watch'));
  assert.ok(errs.querySelector('.err-table'));
  assert.ok(errs.querySelector('.err-cli-counts'));
});
