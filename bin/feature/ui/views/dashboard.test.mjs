import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withKinds } from '../core/testkit.mjs';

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
      for (const m of node._html.matchAll(/data-run-kind="([^"]+)"/g)) {
        const wrap = mkNode('div');
        const st = mkNode('span');
        st.className = 'needs-you-status';
        const btn = mkNode('button');
        btn.setAttribute('data-run-kind', m[1]);
        wrap.append(st, btn);
        btn.parentElement = wrap;
        node.children.push(wrap);
      }
    },
    classList: {
      /** @param {string} c */ add: (c) => { classes.add(c); node._cls = [...classes].join(' '); },
      /** @param {string} c */ remove: (c) => { classes.delete(c); node._cls = [...classes].join(' '); },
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
        else if (sel === 'button[data-run-kind]' && n.tagName === 'BUTTON' && n.getAttribute?.('data-run-kind') != null) out.push(n);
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
const { dash, init, setDashRoute, getDashState, setLiveCostData, resetLiveCostData } = await import('./dashboard.mjs');

test('dash places Live/Audit on top of .mon-rail, window picker in .mon-head, and omits .mon-top and old stat cards', () => {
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
  byId.get('pj').value = '';
  setDashRoute('live', 'overview');
  dash();

  const root = byId.get('r').children[0];
  assert.ok(root.classList.contains('dash'));
  assert.ok(root.classList.contains('mon-shell'));
  assert.equal(root.querySelector('.mon-top'), null);
  assert.equal(root.querySelector('.mchip'), null);
  assert.equal(root.querySelector('.stat-uncurated'), null);
  assert.equal(root.querySelector('.stat-open'), null);
  assert.equal(root.querySelector('.stat-dead'), null);
  assert.equal(root.querySelector('.needs-you'), null);

  const rail = root.querySelector('.mon-rail');
  assert.ok(rail);
  assert.equal(rail.children[0]?.id, 'mon-lens');
  const head = root.querySelector('.mon-head');
  assert.ok(head);
  assert.ok(head.querySelector('.seg'));
});

test('dash wires Run now buttons in Needs-you panel to POST /api/run-bg and onRunStarted', async () => {
  /** @type {string[]} */
  const calls = [];
  /** @type {string[]} */
  const started = [];
  ui.api = async (path, method = 'GET') => {
    calls.push(`${method} ${path}`);
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      text: async () => JSON.stringify({ started: true }),
    }));
  };
  ui.S = {
    bank: '/bank',
    files: [],
    trash: [],
    kinds: ['work'],
    freshness: {
      snapshot: { lastAt: null, periodMs: 86400_000, running: false },
      curate: { lastAt: Date.now() - 1000, periodMs: 86400_000, running: false },
    },
  };
  init({ onRunStarted: (k) => started.push(k) });
  registerScreen('live', 'overview', () => ({
    say: 'ok',
    html: '<button data-run-kind="snapshot">Run now</button>',
  }));
  setDashRoute('live', 'overview');
  dash();

  const root = byId.get('r').children[0];
  const btn = root.querySelectorAll('button[data-run-kind]')[0];
  assert.ok(btn);
  await btn.onclick();
  assert.deepEqual(calls, ['POST /api/run-bg?kind=snapshot']);
  assert.deepEqual(started, ['snapshot']);
  assert.equal(btn.textContent, 'Started');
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

test('live:cost renders Cost per task, by role panel with item rows, unassigned row, Helps you, and excludes dispatcher-only items', () => {
  const now = Date.parse('2026-12-07T15:30:00.000Z');
  try {
    setDashRoute('live', 'cost');
    setLiveCostData({
      now,
      rows: [
        {
          session: 's1',
          cli: 'claude',
          role: 'lead',
          item: 'lbf-201',
          model: 'claude-sonnet-4-5',
          tokens: { in: 100, out: 50, cacheRead: 0, cacheWrite: 0, total: 150 },
          usd: 1.2,
          startedMs: now - 60000,
          updatedMs: now - 1000,
          running: false,
        },
        {
          session: 's2',
          cli: 'claude',
          role: 'dispatcher',
          item: 'lbf-202-disp-only',
          model: 'claude-sonnet-4-5',
          tokens: { in: 100, out: 50, cacheRead: 0, cacheWrite: 0, total: 150 },
          usd: 2.5,
          startedMs: now - 60000,
          updatedMs: now - 1000,
          running: false,
        },
      ],
    }, 'today');
    dash();

    const grid = byId.get('r').children[0].querySelector('.mon-grid');
    const panelStart = grid.innerHTML.indexOf('id="p-live-cost-per-task"');
    assert.ok(panelStart >= 0, 'expected #p-live-cost-per-task panel');
    const panelHtml = grid.innerHTML.slice(panelStart, grid.innerHTML.indexOf('</section>', panelStart));
    assert.match(panelHtml, /Cost per task, by role/);
    assert.match(panelHtml, /Helps you:/);
    assert.match(panelHtml, /lbf-201/);
    assert.match(panelHtml, /unassigned/);
    assert.doesNotMatch(panelHtml, /lbf-202-disp-only/);
  } finally {
    resetLiveCostData();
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
        results: withKinds([
          { id: 'reviewer-findings-by-kind.bug', period: '2026-W47', value: 2.0, n: 2, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.spec', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.other', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.cli.claude.spec', period: '2026-W48', value: 0.5, n: 2, unit: 'findings/item' },
          { id: 'reviewer-findings-by-kind.cli.agy.other', period: '2026-W48', value: 1.0, n: 2, unit: 'findings/item' },
        ]),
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

    setAuditRulesData({ results: withKinds([]) });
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
        results: withKinds([
          { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W47', value: 4, n: 4, unit: 'items' },
          { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 8, n: 8, unit: 'items' },
          { id: 'session-cost-usd-per-week', period: '2026-W47', value: 10, n: 10, unit: 'USD' },
          { id: 'session-cost-usd-per-week', period: '2026-W48', value: 15, n: 15, unit: 'USD' },
          { id: 'orchestrate-owner-turns-per-run', period: '2026-W47', value: null, n: 0, missing: ['transcript'] },
          { id: 'orchestrate-owner-turns-per-run', period: '2026-W48', value: null, n: 0, missing: ['transcript'] },
        ]),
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

    setAuditMeasuresData({ results: withKinds([]), prs: [] });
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
