import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @param {string} tag */
const mkNode = (tag) => ({
  tagName: tag.toUpperCase(),
  textContent: '',
  innerHTML: '',
  children: [],
  style: {},
  classList: { add: () => {}, contains: () => false },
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
  getElementById: (/** @type {string} */ id) => byId.get(id),
  createElement: mkNode,
  activeElement: null,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '' };

const { ui } = await import('../core/state.mjs');
const { getScreen, createShellState } = await import('../core/dashboard-shell.mjs');
const { setLiveReliabilityData, resetLiveReliabilityData, setLiveReliabilityRefresh } = await import('./live-reliability.mjs');

const ago = (/** @type {number} */ ms) => new Date(Date.now() - ms).toISOString();

const payload = () => ({
  clis: ['claude', 'opencode', 'agy'],
  events: ['UserPromptSubmit', 'PostToolUse', 'SubagentStart'],
  matrix: {
    claude: {
      UserPromptSubmit: { status: 'ok', lastTs: ago(120000), expected: ['guard'], landed: { guard: true } },
      PostToolUse: { status: 'ok', lastTs: ago(60000), expected: ['guard', 'ledger'], landed: { guard: true, ledger: false } },
      SubagentStart: { status: 'gh', lastTs: '', expected: ['guard', 'ledger'], landed: { guard: false, ledger: false } },
    },
    opencode: {
      UserPromptSubmit: { status: 'ok', lastTs: ago(60000), expected: ['guard'], landed: { guard: true } },
      PostToolUse: { status: 'act', lastTs: '', expected: ['guard', 'ledger'], landed: { guard: false, ledger: false } },
      SubagentStart: { status: 'gh', lastTs: '', expected: ['guard'], landed: { guard: false } },
    },
    agy: {
      UserPromptSubmit: { status: 'watch', lastTs: ago(3 * 86400000), expected: ['guard'], landed: { guard: true } },
      PostToolUse: { status: 'ok', lastTs: ago(60000), expected: ['guard', 'ledger'], landed: { guard: true, ledger: true } },
      SubagentStart: { status: 'na', lastTs: '', expected: [], landed: {} },
    },
  },
  errors: {
    byCli: { claude: 0, opencode: 2, agy: 0 },
    total: 2,
    recent: [{ ts: ago(300000), cli: 'opencode', event: 'PostToolUse', detail: 'bank: timeout <x>', project: 'demo' }],
  },
});

const liveState = () => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'reliability' });

test('live reliability screen loads /api/adapters and shows matrix, KPIs and adapter errors', async () => {
  resetLiveReliabilityData();
  const screen = getScreen('live', 'reliability');
  assert.ok(screen, 'live:reliability screen must be registered');
  let refreshed = 0;
  setLiveReliabilityRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => payload() }));
  };

  const loading = screen({ state: liveState(), drawQueue: [] });
  assert.deepEqual(calls, ['/api/adapters']);
  assert.match(loading.html, /Reading adapter traces/);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);

  const out = screen({ state: liveState(), drawQueue: [] });
  assert.equal(calls.length, 1, 'loaded data is reused, not refetched');
  assert.match(out.say, /^1 silent hook · 2 adapter errors$/);
  assert.match(out.html, /Silent hooks/);
  assert.match(out.html, /Late hooks/);
  assert.match(out.html, /Helps you: see when an adapter change silences a hook/);
  assert.match(out.html, /Grain: State\./);
  assert.match(out.html, /Grain: Event\./);
  assert.match(out.html, /class="mx-cell mx-act"/);
  assert.match(out.html, /class="mx-cell mx-watch"/);
  assert.match(out.html, /class="mx-cell mx-na"/);
  assert.match(out.html, /mx-tr miss">L</);
  assert.match(out.html, /opencode PostToolUse: silent while CLI is active/);
  assert.match(out.html, /var\(--c2\)/);
  assert.match(out.html, /bank: timeout &lt;x&gt;/);
  assert.match(out.html, /data-tbl="live-adapters"/);
  assert.match(out.html, /data-tbl="live-adapter-errors"/);
  assert.match(out.html, /<td>missing<\/td>/);
});

test('live reliability screen shows load failure and empty error list', async () => {
  resetLiveReliabilityData();
  const screen = getScreen('live', 'reliability');
  assert.ok(screen);
  let refreshed = 0;
  setLiveReliabilityRefresh(() => { refreshed++; });
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
  screen({ state: liveState(), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);
  assert.match(screen({ state: liveState(), drawQueue: [] }).html, /Failed to load adapter status/);

  const empty = payload();
  empty.errors = { byCli: { claude: 0, opencode: 0, agy: 0 }, total: 0, recent: [] };
  setLiveReliabilityData(empty);
  assert.match(screen({ state: liveState(), drawQueue: [] }).html, /No adapter errors recorded/);
});
