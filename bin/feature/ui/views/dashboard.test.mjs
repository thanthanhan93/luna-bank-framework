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
    _html: '',
    clientWidth: 0,
    isConnected: true,
    get innerHTML() { return node._html; },
    set innerHTML(v) {
      node._html = String(v || '');
      node.children = [];
      for (const m of node._html.matchAll(/data-v="([^"]+)"/g)) {
        const c = mkNode('div');
        c.setAttribute('data-v', m[1]);
        c.clientWidth = 560;
        node.children.push(c);
      }
    },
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
      const attrM = sel.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
      /** @param {any} n @returns {any} */
      const find = (n) => {
        if (cls && n.classList?.contains(cls)) return n;
        if (attrM && n.getAttribute?.(attrM[1]) === attrM[2]) return n;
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
        else if (sel === 'button[data-lens]' && n.tagName === 'BUTTON' && n.getAttribute?.('data-lens') != null) out.push(n);
        else if (sel === 'button[data-win]' && n.tagName === 'BUTTON' && n.getAttribute?.('data-win') != null) out.push(n);
        else if (sel === 'a[data-topic]' && n.tagName === 'A' && n.getAttribute?.('data-topic') != null) out.push(n);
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
const { registerScreen } = await import('../core/dashboard-shell.mjs');
const { dashItem, checkCard, contextCard, healthRow, dash, init, setDashRoute, getDashState, setLiveCostData, resetLiveCostData } = await import('./dashboard.mjs');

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
  assert.ok(root.classList.contains('dash'));
  assert.ok(root.classList.contains('mon-shell'));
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

test('dashboard shell renders 8-topic rail, Live|Audit lens switch preserving topic, and lens-specific windows', () => {
  setDashRoute('live', 'rules');
  dash();
  let root = byId.get('r').children[0];
  const topics = root.querySelectorAll('a[data-topic]').map((/** @type {any} */ a) => a.getAttribute('data-topic'));
  assert.deepEqual(topics, ['overview', 'tasks', 'workers', 'cost', 'rules', 'reliability', 'bank', 'curate']);

  const liveWins = root.querySelectorAll('button[data-win]').map((/** @type {any} */ b) => b.textContent);
  assert.deepEqual(liveWins, ['Today', '7 days', '2 weeks', '1 month']);

  const auditBtn = root.querySelectorAll('button[data-lens]').find((/** @type {any} */ b) => b.getAttribute('data-lens') === 'audit');
  auditBtn.click();
  assert.equal(getDashState().lens, 'audit');
  assert.equal(getDashState().topic, 'rules');
  assert.equal(/** @type {any} */ (globalThis).location.hash, 'audit/rules');

  setDashRoute('audit', 'rules');
  dash();
  root = byId.get('r').children[0];
  const auditPers = root.querySelectorAll('button[data-win]').map((/** @type {any} */ b) => b.textContent);
  assert.deepEqual(auditPers, ['Daily', 'Weekly', 'Monthly']);
});

test('live tasks screen clamps window selector to Today and 7 days', () => {
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  byId.get('pj').value = '';
  setDashRoute('live', 'tasks');
  dash();
  const root = byId.get('r').children[0];
  const wins = root.querySelectorAll('button[data-win]').map((/** @type {any} */ b) => b.textContent);
  assert.deepEqual(wins, ['Today', '7 days']);
});

test('dash redraws chart panels when container resizes and disconnects previous observer on rerender', () => {
  /** @type {Array<{ cb: () => void, observed: unknown[], disconnected: boolean }>} */
  const observers = [];
  /** @type {Record<string, unknown>} */ (globalThis).ResizeObserver = class {
    /** @param {() => void} cb */
    constructor(cb) {
      this.rec = { cb, observed: /** @type {unknown[]} */ ([]), disconnected: false };
      observers.push(this.rec);
    }
    /** @param {unknown} target */
    observe(target) { this.rec.observed.push(target); }
    disconnect() { this.rec.disconnected = true; }
  };

  /** @type {number[]} */
  const widths = [];
  registerScreen('live', 'tasks', ({ drawQueue }) => {
    const spec = {
      id: 'resize-chart',
      t: 'Resize test',
      help: 'redraws on resize.',
      /** @param {number} w */
      draw: (w) => { widths.push(w); return `<svg width="${w}"></svg>`; },
    };
    drawQueue.push(spec);
    return { say: 'ok', html: `<div class="viz" data-v="resize-chart"></div>` };
  });

  setDashRoute('live', 'tasks');
  dash();
  assert.deepEqual(widths, [560]);
  assert.equal(observers.length, 1);

  const root1 = byId.get('r').children[0];
  const box1 = root1.querySelector('[data-v="resize-chart"]');
  observers[0].cb();
  assert.deepEqual(widths, [560]);

  box1.clientWidth = 380;
  observers[0].cb();
  assert.deepEqual(widths, [560, 380]);
  assert.match(box1.innerHTML, /width="380"/);

  dash();
  assert.equal(observers[0].disconnected, true);
  assert.equal(observers.length, 2);
});

test('live:cost renders KPI strip, burn chart with running day hollow/dashed, CLI columns, collapsed item x role table, and Today/7d windows', async () => {
  const now = Date.parse('2026-12-07T15:30:00.000Z');
  const origApi = ui.api;
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      json: async () => ({
        win: path.includes('win=7d') ? '7d' : 'today',
        now,
        runningWindowMs: 900000,
        missing: [],
        rows: [
          {
            session: 's1',
            cli: 'claude',
            role: 'implementer',
            item: 'lbf-138',
            model: 'claude-sonnet-4-5',
            tokens: { in: 1000, out: 200, cacheRead: 500, cacheWrite: 0, total: 1700 },
            usd: 1.5,
            startedMs: now - 1800000,
            updatedMs: now - 60000,
            running: true,
          },
          {
            session: 's2',
            cli: 'opencode',
            role: 'unassigned',
            item: 'unassigned',
            model: 'openai/gpt-5',
            tokens: { in: 400, out: 100, cacheRead: 0, cacheWrite: 0, total: 500 },
            usd: 0.25,
            startedMs: now - 7200000,
            updatedMs: now - 3600000,
            running: false,
          },
        ],
      }),
    }));
  };

  try {
    resetLiveCostData();
    setDashRoute('live', 'cost');
    dash();
    assert.deepEqual(calls, ['/api/live-cost?win=today']);
    await new Promise((r) => setTimeout(r, 0));

    const root = byId.get('r').children[0];
    const wins = root.querySelectorAll('button[data-win]').map((/** @type {any} */ b) => b.getAttribute('data-win'));
    assert.deepEqual(wins, ['today', '7d']);

    const grid = root.querySelector('.mon-grid');
    assert.match(grid.innerHTML, /Burn rate/);
    assert.match(grid.innerHTML, /Cost today/);
    assert.match(grid.innerHTML, /Tokens today/);
    assert.match(grid.innerHTML, /Cost by CLI/);
    assert.match(grid.innerHTML, /var\(--c1\)/);
    assert.match(grid.innerHTML, /var\(--c2\)/);
    assert.match(grid.innerHTML, /var\(--c3\)/);
    const burnViz = root.querySelector('[data-v="live-burn"]');
    assert.match(burnViz.innerHTML, /stroke-dasharray="2 2"/);
    assert.match(grid.innerHTML, /Helps you:/);
    assert.match(grid.innerHTML, /Grain: Rollup by window/);
    assert.match(grid.innerHTML, /<details class="det"><summary>Item × role breakdown \(2\)<\/summary>/);
    assert.doesNotMatch(grid.innerHTML, /<details class="det" open/);
    assert.match(grid.innerHTML, /unassigned/);

    setLiveCostData({
      now,
      rows: [
        {
          session: 's3',
          cli: 'agy',
          role: 'lead',
          item: 'lbf-138',
          model: 'gemini-4-hydrogen-medium',
          tokens: { in: 800, out: 100, cacheRead: 100, cacheWrite: 0, total: 1000 },
          usd: 0.4,
          startedMs: now - 300000,
          updatedMs: now - 60000,
          running: true,
        },
      ],
    }, '7d');
    getDashState().win = '7d';
    dash();
    const grid7 = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(grid7.innerHTML, /Daily spend \(USD\)/);
    assert.match(grid7.innerHTML, /Cost \(7 days\)/);

    setLiveCostData({
      now,
      missing: ['router-db'],
      rows: [
        {
          session: 's4',
          cli: 'claude',
          role: 'implementer',
          item: 'lbf-138',
          model: 'claude-sonnet-4-5',
          tokens: { in: 500, out: 100, cacheRead: 0, cacheWrite: 0, total: 600 },
          usd: null,
          startedMs: now - 300000,
          updatedMs: now - 60000,
          running: true,
        },
      ],
    }, 'today');
    getDashState().win = 'today';
    dash();
    const gridNoUsd = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(gridNoUsd.innerHTML, /<span class="kl">Burn rate<\/span><span class="kv">–<\/span>/);
    assert.match(gridNoUsd.innerHTML, /partial \(no router DB\)/);
  } finally {
    resetLiveCostData();
    ui.api = origApi;
  }
});

test('audit/rules screen fetches measure results, renders KPI + stacked chart without needs G11, and switches CLI filter', async () => {
  const calls = /** @type {string[]} */ ([]);
  const origApi = ui.api;
  const { setAuditRulesData, resetAuditRulesData } = await import('./dashboard.mjs');

  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      json: async () => ({
        results: [
          { id: 'reviewer-findings-by-kind.bug', period: '2026-W47', value: 2.0, n: 2, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.spec', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.other', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.cli.claude.spec', period: '2026-W48', value: 0.5, n: 2, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.cli.agy.other', period: '2026-W48', value: 1.0, n: 2, unit: 'findings/item' },
        ],
      }),
    }));
  };

  try {
    resetAuditRulesData();
    setDashRoute('audit', 'rules');
    dash();
    assert.deepEqual(calls, ['/api/audit-measure?id=reviewer-findings-by-kind']);
    await new Promise((r) => setTimeout(r, 0));

    const root = byId.get('r').children[0];
    const grid = root.querySelector('.mon-grid');
    assert.match(grid.innerHTML, /Reviewer findings per PR/);
    assert.match(grid.innerHTML, /Reviewer findings per PR, by implementer CLI/);
    assert.match(grid.innerHTML, /var\(--fk/);
    assert.match(grid.innerHTML, /data-fcli="all"/);
    assert.match(grid.innerHTML, /data-fcli="claude"/);
    assert.match(grid.innerHTML, /data-fcli="opencode"/);
    assert.match(grid.innerHTML, /data-fcli="agy"/);
    assert.match(grid.innerHTML, /data-tbl="a-find"/);
    assert.match(grid.innerHTML, /Helps you:/);
    assert.doesNotMatch(grid.innerHTML, /needs G11/);
    assert.match(grid.innerHTML, /bdg good/);

    const { setAuditRulesCli } = await import('./audit-rules.mjs');
    setAuditRulesCli('claude');
    dash();
    const claudeGrid = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(claudeGrid.innerHTML, /data-fcli="claude" aria-pressed="true"/);
    assert.match(claudeGrid.innerHTML, /<tr><td>2026-W48<\/td><td>0\.50<\/td>/);

    setAuditRulesData({ results: [] });
    dash();
    const emptyGrid = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(emptyGrid.innerHTML, /<span class="kl">Reviewer findings per PR<\/span><span class="kv">–<\/span>/);
    assert.doesNotMatch(emptyGrid.innerHTML, /bdg /);
    assert.doesNotMatch(emptyGrid.innerHTML, /needs G11/);
  } finally {
    resetAuditRulesData();
    ui.api = origApi;
  }
});

test('audit/overview and audit/tasks share /api/audit-measures cache and render report card, movers, changes, and tasks panels', async () => {
  const { setAuditMeasuresData, resetAuditMeasuresData } = await import('./dashboard.mjs');
  ui.S.files = [];
  ui.S.curate = '';
  ui.S.bank = 'test-bank';

  const origApi = ui.api;
  /** @type {string[]} */
  const calls = [];
  ui.api = async (p) => {
    calls.push(p);
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W47', value: 4, n: 4, unit: 'items' },
          { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 8, n: 8, unit: 'items' },
          { id: 'session-cost-usd-per-week', period: '2026-W47', value: 10, n: 10, unit: 'USD' },
          { id: 'session-cost-usd-per-week', period: '2026-W48', value: 15, n: 15, unit: 'USD' },
          { id: 'orchestrate-owner-turns-per-run', period: '2026-W47', value: null, n: 0, missing: ['transcript'] },
          { id: 'orchestrate-owner-turns-per-run', period: '2026-W48', value: null, n: 0, missing: ['transcript'] },
        ],
        prs: [
          { number: 901, title: 'prompts(lead): tighten gate', mergedAt: '2026-11-26T10:00:00Z', kind: 'prompt' },
        ],
      }),
    }));
  };

  try {
    resetAuditMeasuresData();
    setDashRoute('audit', 'overview');
    dash();
    assert.deepEqual(calls, ['/api/audit-measures']);
    await new Promise((r) => setTimeout(r, 0));

    const ovGrid = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(ovGrid.innerHTML, /Report card/);
    assert.match(ovGrid.innerHTML, /Biggest wins/);
    assert.match(ovGrid.innerHTML, /Biggest regressions/);
    assert.match(ovGrid.innerHTML, /Did my last changes help\?/);
    assert.match(ovGrid.innerHTML, /#901/);

    setDashRoute('audit', 'tasks');
    dash();
    assert.deepEqual(calls, ['/api/audit-measures']);
    const taskGrid = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(taskGrid.innerHTML, /p-a-merges/);
    assert.match(taskGrid.innerHTML, /p-a-turns/);
    assert.match(taskGrid.innerHTML, /needs collector/);

    setAuditMeasuresData({ results: [], prs: [] });
    setDashRoute('audit', 'overview');
    dash();
    const noPrGrid = byId.get('r').children[0].querySelector('.mon-grid');
    assert.match(noPrGrid.innerHTML, /id="p-changes"/);
    assert.match(noPrGrid.innerHTML, /needs collector/);
  } finally {
    resetAuditMeasuresData();
    ui.api = origApi;
  }
});
