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
const {
  setLiveReliabilityData,
  resetLiveReliabilityData,
  setLiveReliabilityRefresh,
  setLiveOrcaErrorsData,
  resetLiveOrcaErrorsData,
} = await import('./live-reliability.mjs');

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

const orcaPayload = () => ({
  rows: [
    { dispatch: 'ctx_100', project: 'demo', item: 'LBF-145', cli: 'claude', role: 'implementer', state: 'failed', stage: 'terminal_create', class: 'terminal_create', error: 'tmux spawn failed', ts: ago(120000), week: '2026-W50' },
    { dispatch: 'ctx_101', project: 'demo', item: 'LBF-146', cli: 'opencode', role: 'reviewer', state: 'failed', stage: 'agent_readiness', class: 'agent_readiness', error: 'ready timeout', ts: ago(60000), week: '2026-W50' },
  ],
  byClass: { terminal_create: 1, agent_readiness: 1 },
  total: 2,
});

const liveState = () => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'reliability' });

test('live reliability screen loads /api/adapters and /api/orca-errors and shows Errors by kind without needs G12', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData?.();
  const screen = getScreen('live', 'reliability');
  assert.ok(screen, 'live:reliability screen must be registered');
  let refreshed = 0;
  setLiveReliabilityRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    const data = path === '/api/orca-errors' ? orcaPayload() : payload();
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => data }));
  };

  const loading = screen({ state: liveState(), drawQueue: [] });
  assert.deepEqual(calls, ['/api/adapters', '/api/orca-errors']);
  assert.match(loading.html, /Reading adapter traces/);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(refreshed >= 1);

  const out = screen({ state: liveState(), drawQueue: [] });
  assert.equal(calls.length, 2, 'loaded data is reused, not refetched');
  assert.match(out.say, /^1 silent hook · 2 adapter errors/);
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
  assert.match(out.html, /id="p-live-errors-kind"/);
  assert.match(out.html, /Errors by kind/);
  assert.match(out.html, /Helps you: see which /);
  assert.match(out.html, /Orca error/);
  assert.match(out.html, /▲/);
  assert.match(out.html, /✚/);
  assert.match(out.html, /★/);
  assert.match(out.html, /tmux spawn failed/);
  assert.match(out.html, /ready timeout/);
  assert.match(out.html, /class="scrollbox"/);
  assert.match(out.html, /data-tbl="live-errors-kind"/);
  assert.match(out.html, /needs G5/);
  assert.match(out.html, /needs collector/);
  assert.doesNotMatch(out.html, /needs G12/);
});

test('live reliability screen shows load failure and empty error list', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData?.();
  const screen = getScreen('live', 'reliability');
  assert.ok(screen);
  let refreshed = 0;
  setLiveReliabilityRefresh(() => { refreshed++; });
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
  screen({ state: liveState(), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(refreshed >= 1);
  const failOut = screen({ state: liveState(), drawQueue: [] });
  assert.match(failOut.html, /Failed to load adapter status/);
  assert.match(failOut.html, /Failed to load Orca errors/);

  const empty = payload();
  empty.errors = { byCli: { claude: 0, opencode: 0, agy: 0 }, total: 0, recent: [] };
  setLiveReliabilityData(empty);
  setLiveOrcaErrorsData?.({ rows: [], byClass: {}, total: 0 });
  const emptyOut = screen({ state: liveState(), drawQueue: [] });
  assert.match(emptyOut.html, /No adapter errors recorded/);
  assert.match(emptyOut.html, /No Orca errors in this window/);
});
