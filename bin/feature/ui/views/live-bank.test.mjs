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
const { setLiveBankData, resetLiveBankData, setLiveBankRefresh } = await import('./live-bank.mjs');

/** @param {'today' | '7d' | '2w' | '1m'} [win] */
const liveState = (win = 'today') => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'bank', win });

test('live bank screen renders KPIs, Bank sync SVG, Left behind scrollBox, and real Log stub coverage', () => {
  resetLiveBankData();
  const now = Date.now();
  setLiveBankData({
    win: 'today',
    now,
    sync: {
      ahead: 2,
      hasUpstream: true,
      dirty: 1,
      commits: [{ sha: 'abc1234', at: new Date(now - 600_000).toISOString(), msg: 'backlog: update' }],
      pushed: [{ sha: 'def5678', at: new Date(now - 3_600_000).toISOString(), msg: 'init' }],
      dirtyFiles: [{ path: 'work/p/backlog/a.md', status: 'M' }],
    },
    leftovers: [
      { project: 'p', kind: 'worktree', name: 'LBF-1', detail: 'worker dead', tone: 'act' },
    ],
    stubs: {
      byCli: { claude: 4, opencode: 1, agy: 0 },
      endedByCli: { claude: 3, opencode: 1, agy: 0 },
      coveredByCli: { claude: 2, opencode: 1, agy: 0 },
      unknown: 0,
      logsTotal: 3,
      stubsTotal: 5,
      endedTotal: 4,
      coveredTotal: 3,
    },
  }, 'today', {
    bad: [],
    warn: [],
    scope: 'p',
    shared: { glossary: 1000, protocol: 2000, globalRules: 500, globalSkills: 500 },
    sizes: [{ scope: 'p', rules: 1000, index: 2000, lines: 20, skills: 500, parts: { rules: 1000, index: 2000, skills: 500 }, session: 12000 }],
  });

  const screen = getScreen('live', 'bank');
  assert.ok(screen);
  /** @type {any[]} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });

  assert.match(out.html, /Commits not pushed/);
  assert.match(out.html, /Dirty files/);
  assert.match(out.html, /Leftovers to tidy/);
  assert.match(out.html, /Session-start context/);
  assert.match(out.html, /12\.0k/);
  assert.match(out.html, /Bank sync/);
  assert.match(out.html, /Left behind/);
  assert.match(out.html, /LBF-1/);
  assert.match(out.html, /Log stub coverage/);
  assert.doesNotMatch(out.html, /needs collector/);
  assert.match(out.html, /75%/);
  assert.match(out.html, /3 of 4 ended sessions · 1 still running/);
  assert.match(out.html, /claude: 2 of 3 ended sessions have a session log/);
  assert.match(out.html, /<th>CLI<\/th><th>ended<\/th><th>covered<\/th><th>coverage %<\/th>/);
  assert.match(out.html, /Helps you:/);

  const syncDraw = queue.find((p) => p.id === 'live-bank-sync')?.draw;
  assert.ok(typeof syncDraw === 'function');
  const svg = syncDraw(560);
  assert.match(svg, /<svg /);
  assert.match(svg, /abc1234/);
});

test('live bank screen shows honest empty state for Log stub coverage when ended is 0', () => {
  resetLiveBankData();
  const now = Date.now();
  setLiveBankData({
    win: 'today',
    now,
    sync: { ahead: 0, hasUpstream: true, dirty: 0, commits: [], pushed: [], dirtyFiles: [] },
    leftovers: [],
    stubs: {
      byCli: { claude: 2, opencode: 0, agy: 0 },
      endedByCli: { claude: 0, opencode: 0, agy: 0 },
      coveredByCli: { claude: 0, opencode: 0, agy: 0 },
      unknown: 0,
      logsTotal: 0,
      stubsTotal: 2,
      endedTotal: 0,
      coveredTotal: 0,
    },
  }, 'today', null);

  const screen = getScreen('live', 'bank');
  assert.ok(screen);
  const out = screen({ state: liveState(), drawQueue: [] });

  assert.doesNotMatch(out.html, /needs collector/);
  assert.doesNotMatch(out.html, /0%/);
  assert.match(out.html, /No ended sessions in this window/);
  assert.match(out.html, /no ended sessions · 2 still running/);
});

test('live bank screen shows unknown-CLI coverage in bars and table when all ended stubs are unknown', () => {
  resetLiveBankData();
  const now = Date.now();
  setLiveBankData({
    win: 'today',
    now,
    sync: { ahead: 0, hasUpstream: true, dirty: 0, commits: [], pushed: [], dirtyFiles: [] },
    leftovers: [],
    stubs: {
      byCli: { claude: 0, opencode: 0, agy: 0 },
      endedByCli: { claude: 0, opencode: 0, agy: 0 },
      coveredByCli: { claude: 0, opencode: 0, agy: 0 },
      unknown: 2,
      unknownEnded: 2,
      unknownCovered: 1,
      logsTotal: 1,
      stubsTotal: 2,
      endedTotal: 2,
      coveredTotal: 1,
    },
  }, 'today', null);

  const screen = getScreen('live', 'bank');
  assert.ok(screen);
  const out = screen({ state: liveState(), drawQueue: [] });

  assert.doesNotMatch(out.html, /No ended sessions/);
  assert.match(out.html, /50%/);
  assert.match(out.html, /1 of 2 ended sessions · 0 still running/);
  assert.match(out.html, /unknown: 1 of 2 ended sessions have a session log/);
  assert.match(out.html, /<td>unknown<\/td><td>2<\/td><td>1<\/td><td>50%<\/td>/);
});

test('live bank screen fetches /api/live-bank and /api/check when window changes', async () => {
  resetLiveBankData();
  /** @type {string[]} */
  const calls = [];
  const origApi = ui.api;
  let refreshed = 0;
  setLiveBankRefresh(() => { refreshed++; });
  ui.api = /** @type {any} */ (async (/** @type {string} */ path) => {
    calls.push(path);
    const data = path.startsWith('/api/check')
      ? { bad: [], warn: [], scope: 'global', shared: { glossary: 0, protocol: 0, globalRules: 0, globalSkills: 0 }, sizes: [] }
      : { win: '7d', now: Date.now(), sync: { ahead: 0, hasUpstream: true, dirty: 0, commits: [], pushed: [], dirtyFiles: [] }, leftovers: [], stubs: { byCli: {}, unknown: 0, logsTotal: 0, stubsTotal: 0 } };
    return { ok: true, status: 200, json: async () => data };
  });

  try {
    const screen = getScreen('live', 'bank');
    assert.ok(screen);
    screen({ state: liveState('7d'), drawQueue: [] });
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(calls.includes('/api/live-bank?win=7d'));
    assert.ok(calls.some((c) => c.startsWith('/api/check')));
    assert.ok(refreshed >= 1);
  } finally {
    ui.api = origApi;
    setLiveBankRefresh(() => {});
  }
});
