import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @param {string} tag */
const mkNode = (tag) => ({
  tagName: tag.toUpperCase(),
  id: '',
  className: '',
  textContent: '',
  innerHTML: '',
  hidden: false,
  clientWidth: 640,
  children: [],
  style: {},
  dataset: {},
  classList: { add: () => {}, remove: () => {}, contains: () => false },
  setAttribute: () => {},
  getAttribute: () => null,
  append: () => {},
  replaceChildren: () => {},
  addEventListener: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
});

/** @type {Map<string, any>} */
const byId = new Map();
for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 't', 'r']) byId.set(id, mkNode('div'));

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id) || null,
  createElement: mkNode,
  body: { append: () => {} },
  addEventListener: () => {},
  querySelectorAll: () => [],
  activeElement: null,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '' };

const { ui } = await import('../core/state.mjs');
const { getScreen, createShellState } = await import('../core/dashboard-shell.mjs');
const {
  setLiveOverviewData,
  resetLiveOverviewData,
  setLiveOverviewRefresh,
} = await import('./live-overview.mjs');

const liveState = (win = /** @type {import('../core/dashboard-shell.mjs').LiveWindow} */ ('today')) => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'overview', win });

test('live overview screen renders needs-you, since-you-last-looked, who-worked-when, and each-area panels', () => {
  resetLiveOverviewData();
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  ui.S = {
    bank: '/bank',
    files: [
      { p: 'work/demo/backlog/lbf-10.md', dir: 'work/demo/backlog', key: 'LBF-10', title: 'Fix bug', status: 'review', state: 'in review', pr: 901, ci: { state: 'green' } },
    ],
    trash: [],
    kinds: ['work'],
    dirty: 1,
    ahead: 2,
    freshness: {
      snapshot: { lastAt: null, periodMs: 86400_000, running: false },
      curate: { lastAt: now - 1000, periodMs: 86400_000, running: false },
    },
  };
  setLiveOverviewData({
    overviewData: {
      win: 'today',
      now,
      byItem: {},
      merges: [],
      dispatches: [],
      idleMs: 600_000,
      ledgerRows: [
        { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', cli: 'claude', session: 's-1', role: 'lead', action: 'dispatch', item: 'lbf-10', detail: 'lead', isMerge: false },
      ],
      guardSignals: [],
      orcaErrors: [],
      curateRuns: [],
    },
    costData: {
      now,
      missing: [],
      rows: [{ cli: 'claude', item: 'lbf-10', role: 'lead', session: 's-1', running: true, usd: 2.5, tokens: 1000, inTok: 500, outTok: 200, cacheReadTok: 300, ts: now - 60_000 }],
    },
    questions: [{ proj: 'demo', item: 'LBF-10', key: 'q-1', title: 'Approve', n: 1, at: new Date(now - 5 * 60_000).toISOString(), text: 'Approve?', opts: [], rec: '' }],
  }, 'today');

  const screen = getScreen('live', 'overview');
  assert.ok(screen);
  /** @type {any[]} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });

  assert.match(out.html, /id="p-ov-needs"/);
  assert.match(out.html, /LBF-10: Approve\?/);
  assert.match(out.html, /bank audit snapshot --due/);
  assert.match(out.html, /data-run-kind="snapshot"/);
  assert.match(out.html, /id="p-ov-since"/);
  assert.match(out.html, /id="p-ov-areas"/);
  assert.match(out.html, /id="p-ov-river"/);
  assert.match(out.html, /data-tip="Helps you: /);
  assert.match(out.html, /Grain: State/);
  assert.match(out.html, /Grain: Event/);
  assert.match(out.html, /Grain: Rollup by window/);
  assert.match(out.html, /href="#live\/tasks"/);
  assert.match(out.html, /href="#live\/cost"/);
  assert.match(out.html, /\$2\.50/);
  assert.ok(queue.some((p) => p.id === 'ov-since' && typeof p.draw === 'function'));
  assert.ok(queue.some((p) => p.id === 'ov-river' && typeof p.draw === 'function'));
});

test('live overview screen fetches /api/live-overview, /api/live-cost, and /api/questions and triggers refresh', async () => {
  resetLiveOverviewData();
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  let refreshed = 0;
  setLiveOverviewRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => ({ rows: [], ledgerRows: [], merges: [], dispatches: [], guardSignals: [], orcaErrors: [], curateRuns: [] }) }));
  };

  const screen = getScreen('live', 'overview');
  assert.ok(screen);
  screen({ state: liveState('7d'), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));

  assert.ok(calls.includes('/api/live-overview?win=7d'));
  assert.ok(calls.includes('/api/live-cost?win=7d'));
  assert.ok(calls.includes('/api/questions'));
  assert.equal(refreshed, 1);
});

test('live overview needs-you panel renders curate notice', () => {
  resetLiveOverviewData();
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  ui.S = {
    bank: '/bank',
    curate: '2 uncurated logs ready',
    files: [],
    trash: [],
    kinds: ['work'],
    freshness: {
      snapshot: { lastAt: now - 1000, periodMs: 86400_000, running: false },
      curate: { lastAt: now - 1000, periodMs: 86400_000, running: false },
    },
  };
  setLiveOverviewData({
    overviewData: { win: 'today', now, ledgerRows: [], dispatches: [], guardSignals: [], orcaErrors: [], curateRuns: [] },
    costData: { now, missing: [], rows: [] },
    questions: [],
  }, 'today');
  const screen = getScreen('live', 'overview');
  assert.ok(screen);
  const out = screen({ state: liveState(), drawQueue: [] });
  assert.match(out.html, /2 uncurated logs ready/);
});
