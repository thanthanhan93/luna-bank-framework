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
  focus: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
});

/** @type {Map<string, any>} */
const byId = new Map();
for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 't', 'r']) byId.set(id, mkNode('div'));

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id) || null,
  createElement: mkNode,
  body: {
    append: (/** @type {any} */ node) => { if (node?.id) byId.set(node.id, node); },
  },
  addEventListener: () => {},
  querySelectorAll: () => [],
  activeElement: null,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '' };

const { ui } = await import('../core/state.mjs');
const { getScreen, createShellState } = await import('../core/dashboard-shell.mjs');
const {
  setLiveTasksData,
  resetLiveTasksData,
  setLiveTasksRefresh,
  openTaskDrawer,
  closeTaskDrawer,
  itemLaneTicks,
} = await import('./live-tasks.mjs');

/** @param {'today' | '7d'} [win] */
const liveState = (win = 'today') => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'tasks', win });

test('live tasks screen renders race track, idle workers with ch min-widths, open PR CI, and done in window', () => {
  resetLiveTasksData();
  setLiveTasksData(null, 'today');
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => ({ win: 'today', now: Date.now(), byItem: {}, merges: [] }) }));
  ui.S = {
    bank: '/bank',
    files: [
      { p: 'work/p/backlog/a.md', dir: 'work/p/backlog', key: 'LBF-1', title: 'Green PR', state: 'in review', pr: 101, idle: 5, ci: { state: 'green', pushAt: '2026-12-07T10:00:00Z', greenAt: '2026-12-07T10:04:00Z', at: '2026-12-07T10:04:05Z' }, workers: { leads: [{ dispatchId: 'ctx_1', cli: 'claude', role: 'implementer', liveness: 'live', startedAt: new Date(Date.now() - 600_000).toISOString() }] } },
      { p: 'work/p/backlog/b.md', dir: 'work/p/backlog', key: 'LBF-2', title: 'Failed PR', state: 'in review', pr: 102, ci: { state: 'failed', pushAt: '2026-12-07T10:00:00Z', greenAt: null, at: '2026-12-07T10:02:00Z' } },
      { p: 'work/p/backlog/c.md', dir: 'work/p/backlog', key: 'LBF-3', title: 'No run PR', state: 'in review', pr: 103, ci: { state: 'no-run', pushAt: '2026-12-07T10:00:00Z', greenAt: null, at: '2026-12-07T10:01:00Z' } },
      { p: 'work/p/backlog/d.md', dir: 'work/p/backlog', key: 'LBF-4', title: 'Pending PR', state: 'in review', pr: 104, ci: { state: 'pending', pushAt: '2026-12-07T10:00:00Z', greenAt: null, at: '2026-12-07T10:01:00Z' } },
      { p: 'work/p/backlog/done/e-2026-12-01.md', dir: 'work/p/backlog/done', key: 'LBF-5', title: 'Old Done PR', state: 'done', doneDate: '2026-12-01', pr: 105 },
      { p: 'work/p/backlog/f.md', dir: 'work/p/backlog', key: 'LBF-72', title: 'Long item', state: 'running', idle: 5, workers: { leads: [{ dispatchId: 'ctx_72', cli: 'claude', role: 'lead', liveness: 'live', startedAt: new Date(Date.now() - 124 * 3600_000).toISOString() }] } },
    ],
    trash: [],
    kinds: ['work'],
  };
  byId.get('pj').value = '';
  const screen = getScreen('live', 'tasks');
  assert.ok(screen);
  /** @type {any[]} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });

  assert.match(out.html, /id="p-tasks-race"/);
  assert.match(out.html, /id="p-tasks-idle"/);
  assert.match(out.html, /id="p-tasks-live-ci"/);
  assert.match(out.html, /id="p-tasks-done"/);
  assert.match(out.html, /data-tip="Helps you: /);
  assert.match(out.html, /Grain: Item/);
  assert.match(out.html, /Grain: State/);
  assert.match(out.html, /Grain: Rollup by window/);
  assert.match(out.html, /<span class="stb st-ok">✓ green<\/span>/);
  assert.match(out.html, /<span class="stb st-act">✖ failed<\/span>/);
  assert.match(out.html, /<span class="stb st-none">○ no run<\/span>/);
  assert.match(out.html, /<span class="stb st-watch">▲ pending<\/span>/);
  assert.match(out.html, /<span class="kl">Pending<\/span><span class="kv">1<\/span>/);
  assert.match(out.say, /1 pending/);
  assert.match(out.html, /4m/);
  assert.doesNotMatch(out.html, /#105/);
  assert.match(out.html, /min-width:14ch/);
  assert.match(out.html, /min-width:8ch/);
  assert.ok(queue.some((p) => p.id === 'tasks-done' && typeof p.draw === 'function'));

  openTaskDrawer('LBF-1');
  const drawer = byId.get('mon-drawer');
  const scrim = byId.get('mon-scrim');
  assert.ok(drawer && !drawer.hidden);
  assert.ok(scrim && !scrim.hidden);
  assert.match(drawer.innerHTML, /LBF-1 Green PR/);
  assert.match(drawer.innerHTML, /<svg /);

  openTaskDrawer('LBF-72');
  const tickMatches = drawer.innerHTML.match(/<text class="tick"[^>]*>/g) || [];
  assert.ok(tickMatches.length <= 5, `expected <=5 tick labels, got ${tickMatches.length}`);
  assert.match(drawer.innerHTML, /-124h/);
  assert.match(drawer.innerHTML, /data-tip="\d{2}:\d{2}"/);

  const ticks = itemLaneTicks(7440);
  assert.ok(ticks.length <= 5 && ticks.length >= 2);
  assert.deepEqual(ticks.map((/** @type {{ m: number }} */ t) => t.m), [0, 1860, 3720, 5580, 7440]);

  closeTaskDrawer();
  assert.equal(drawer.hidden, true);
  assert.equal(scrim.hidden, true);
});

test('live tasks screen fetches /api/live-tasks?win= and triggers refresh', async () => {
  resetLiveTasksData();
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  let refreshed = 0;
  setLiveTasksRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => ({ win: '7d', now: Date.now(), byItem: {}, merges: [] }) }));
  };
  const screen = getScreen('live', 'tasks');
  assert.ok(screen);
  screen({ state: liveState('7d'), drawQueue: [] });
  assert.deepEqual(calls, ['/api/live-tasks?win=7d']);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);
});
