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
const { setLiveQuotaData } = await import('./live-quota.mjs');
const { setLiveWorkersData, resetLiveWorkersData, setLiveWorkersRefresh } = await import('./live-workers.mjs');

/** @param {'today' | '7d' | '2w' | '1m'} [win] */
const liveState = (win = 'today') => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'workers', win });

test('live workers screen renders KPIs, Gantt with G7 column, CLI liveness, silent exits, idle workers, and quota', () => {
  resetLiveWorkersData();
  const now = new Date('2026-12-08T14:00:00').getTime();
  setLiveWorkersData({
    win: 'today',
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: new Date(now - 3600_000).toISOString(), project: 'p', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 'd-silent', doneAt: null, orcaState: 'succeeded', lastSign: 'commit: wip' },
      { t: new Date(now - 3600_000).toISOString(), project: 'p', item: 'lbf-1', key: 'LBF-1', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 'd-failed', doneAt: null, orcaState: 'stopped', lastSign: 'dispatch' },
    ],
  }, 'today');
  setLiveQuotaData({
    rows: [
      { cli: 'claude', name: 'Claude 1', session: { usedPercent: 40, resetsAt: null }, weekly: { usedPercent: 10, resetsAt: null } },
    ],
    errors: {},
  });
  ui.S = {
    bank: '/bank',
    files: [
      {
        p: 'work/p/backlog/lbf-2.md',
        dir: 'work/p/backlog',
        key: 'LBF-2',
        title: 'Live worker item',
        state: 'running',
        status: 'running',
        workers: {
          leads: [
            { dispatchId: 'd-live', cli: 'claude', role: 'lead', state: 'ready', liveness: 'live', startedAt: new Date(now - 600_000).toISOString() },
          ],
        },
      },
    ],
    trash: [],
    kinds: ['work'],
  };
  byId.get('pj').value = '';
  const screen = getScreen('live', 'workers');
  assert.ok(screen);
  /** @type {any[]} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });

  assert.match(out.html, /Sessions alive/);
  assert.match(out.html, /Sessions started/);
  assert.match(out.html, /Silent exits/);
  assert.match(out.html, /Idle &gt;= 15 min/);
  assert.match(out.html, /id="p-workers-gantt"/);
  assert.match(out.html, /id="p-workers-liveness"/);
  assert.match(out.html, /id="p-workers-silent"/);
  assert.match(out.html, /id="p-workers-idle"/);
  assert.match(out.html, /id="p-live-quota"/);
  assert.match(out.html, /needs G7/);
  assert.match(out.html, /data-tip="Helps you: /);
  assert.match(out.html, /<th>CLI<\/th><th>alive<\/th><th>idle<\/th><th>ended<\/th><th>failed<\/th>/);
  assert.match(out.html, /1 ended/);
  assert.match(out.html, /✖ 1 failed/);
  assert.match(out.html, /failed = Orca reported failed or stopped/);

  const ganttSpec = queue.find((p) => p.id === 'workers-gantt');
  assert.ok(ganttSpec && typeof ganttSpec.draw === 'function');
  const svg = ganttSpec.draw(800);
  assert.match(svg, /<svg /);
  assert.match(svg, /needs G7/);
  assert.match(svg, /stroke-dasharray/);
});

test('live workers screen fetches /api/live-workers?win= and triggers refresh', async () => {
  resetLiveWorkersData();
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  let refreshed = 0;
  setLiveWorkersRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => ({ win: '7d', now: Date.now(), idleMs: 900000, dispatches: [] }) }));
  };
  const screen = getScreen('live', 'workers');
  assert.ok(screen);
  screen({ state: liveState('7d'), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(calls.includes('/api/live-workers?win=7d'));
  assert.ok(refreshed >= 1);
});
