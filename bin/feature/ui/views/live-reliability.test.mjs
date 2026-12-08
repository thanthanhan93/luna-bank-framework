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
  setLiveHookLatencyData,
  resetLiveHookLatencyData,
  setLiveErrorKindsData,
  resetLiveErrorKindsData,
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

const latPayload = () => ({
  win: 'today',
  rows: [
    { cli: 'claude', event: 'SessionStart', p50: 5100, p95: 5400, n: 12 },
    { cli: 'opencode', event: 'PostToolUse', p50: 210, p95: 1800, n: 30 },
  ],
});

const errorKindsPayload = () => ({
  win: 'today',
  tool: { total: 4, byCli: { claude: 3, opencode: 1, agy: 0 }, recent: [] },
  adapter: { total: 2, byCli: { claude: 0, opencode: 2, agy: 0 }, recent: [] },
});

const liveState = () => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'reliability' });

test('live reliability screen loads /api/adapters, /api/orca-errors, /api/hook-latency, and /api/error-kinds and shows tool and adapter counts without ghost tags', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData?.();
  resetLiveHookLatencyData();
  resetLiveErrorKindsData();
  const screen = getScreen('live', 'reliability');
  assert.ok(screen, 'live:reliability screen must be registered');
  let refreshed = 0;
  setLiveReliabilityRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    const data = path === '/api/orca-errors'
      ? orcaPayload()
      : path.startsWith('/api/hook-latency')
        ? latPayload()
        : path.startsWith('/api/error-kinds')
          ? errorKindsPayload()
          : payload();
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => data }));
  };

  const loading = screen({ state: liveState(), drawQueue: [] });
  assert.deepEqual(calls, ['/api/adapters', '/api/orca-errors', '/api/hook-latency?win=today', '/api/error-kinds?win=today']);
  assert.match(loading.html, /Reading adapter traces/);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(refreshed >= 1);

  const out = screen({ state: liveState(), drawQueue: [] });
  assert.equal(calls.length, 4, 'loaded data is reused, not refetched');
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
  assert.match(out.html, /Tool error.*4|<td>Tool error<\/td><td>all<\/td><td>4<\/td>/);
  assert.match(out.html, /Adapter error.*2|<td>Adapter error<\/td><td>all<\/td><td>2<\/td>/);
  assert.doesNotMatch(out.html, /needs G5/);
  assert.doesNotMatch(out.html, /needs collector/);
  assert.doesNotMatch(out.html, /needs G12/);
});

test('live reliability screen shows load failure and empty error list', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData?.();
  resetLiveHookLatencyData();
  resetLiveErrorKindsData();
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

test('live hook latency panel draws opencode and agy rows with no needs-collector tag and refetches on window change', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData();
  resetLiveHookLatencyData();
  resetLiveErrorKindsData();
  setLiveReliabilityData(payload());
  setLiveOrcaErrorsData({ rows: [], byClass: {}, total: 0 });
  setLiveErrorKindsData(errorKindsPayload(), 'today');
  const screen = getScreen('live', 'reliability');
  assert.ok(screen);
  setLiveReliabilityRefresh(() => {});
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => latPayload() }));
  };
  const loading = screen({ state: liveState(), drawQueue: [] });
  assert.match(loading.html, /id="p-live-hooklat"/);
  assert.match(loading.html, /Reading hook latency/);
  await new Promise((r) => setTimeout(r, 0));

  /** @type {Array<{ id: string, draw?: (w: number) => string }>} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });
  assert.deepEqual(calls, ['/api/hook-latency?win=today']);
  const panelHtml = out.html.slice(out.html.indexOf('id="p-live-hooklat"'), out.html.indexOf('</section>', out.html.indexOf('id="p-live-hooklat"')));
  assert.match(panelHtml, /Hook latency, p50 to p95/);
  assert.match(panelHtml, /Helps you: see which hook slows every session down/);
  assert.match(panelHtml, /Grain: Rollup by window\./);
  assert.match(panelHtml, /data-tbl="live-hooklat"/);
  assert.match(panelHtml, /<td>opencode<\/td><td>PostToolUse<\/td><td>210<\/td><td>1800<\/td>/);
  assert.doesNotMatch(panelHtml, /needs collector/);
  const svg = queue.find((p) => p.id === 'live-hooklat')?.draw?.(640) || '';
  assert.match(svg, />opencode PostToolUse</);
  assert.match(svg, /no hook timing in this window/);
  assert.doesNotMatch(svg, /needs collector/);

  setLiveErrorKindsData(errorKindsPayload(), '7d');
  screen({ state: { ...liveState(), win: '7d' }, drawQueue: [] });
  assert.deepEqual(calls, ['/api/hook-latency?win=today', '/api/hook-latency?win=7d']);
});

test('live hook latency panel shows load failure', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData();
  resetLiveHookLatencyData();
  resetLiveErrorKindsData();
  setLiveReliabilityData(payload());
  setLiveOrcaErrorsData({ rows: [], byClass: {}, total: 0 });
  setLiveErrorKindsData(errorKindsPayload(), 'today');
  const screen = getScreen('live', 'reliability');
  assert.ok(screen);
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
  screen({ state: liveState(), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(screen({ state: liveState(), drawQueue: [] }).html, /Failed to load hook latency/);
  setLiveHookLatencyData({ win: 'today', rows: [] }, 'today');
  assert.match(screen({ state: liveState(), drawQueue: [] }).html, /no hook timing in this window|id="p-live-hooklat"/);
});

test('errors by kind panel shows dashes instead of 0 when /api/error-kinds fails', async () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData();
  resetLiveHookLatencyData();
  resetLiveErrorKindsData();
  setLiveReliabilityData(payload());
  setLiveOrcaErrorsData(orcaPayload());
  setLiveHookLatencyData(latPayload(), 'today');
  const screen = getScreen('live', 'reliability');
  assert.ok(screen);
  setLiveReliabilityRefresh(() => {});
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
  screen({ state: liveState(), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));

  const out = screen({ state: liveState(), drawQueue: [] });
  const panelHtml = out.html.slice(out.html.indexOf('id="p-live-errors-kind"'));
  assert.match(panelHtml, /data-tip="Tool error: Failed to load error kinds\."/);
  assert.match(panelHtml, /data-tip="Adapter error: Failed to load error kinds\."/);
  assert.match(panelHtml, /<td>Tool error<\/td><td>all<\/td><td>–<\/td><td>–<\/td>/);
  assert.match(panelHtml, /<td>Adapter error<\/td><td>all<\/td><td>–<\/td><td>–<\/td>/);
  assert.doesNotMatch(panelHtml, /data-tip="Tool error: 0"/);
  assert.doesNotMatch(panelHtml, /data-tip="Adapter error: 0"/);
});

test('errors by kind panel shows dashes instead of 0 while /api/error-kinds is loading', () => {
  resetLiveReliabilityData();
  resetLiveOrcaErrorsData();
  resetLiveHookLatencyData();
  resetLiveErrorKindsData();
  setLiveReliabilityData(payload());
  setLiveOrcaErrorsData(orcaPayload());
  setLiveHookLatencyData(latPayload(), 'today');
  const screen = getScreen('live', 'reliability');
  assert.ok(screen);
  setLiveReliabilityRefresh(() => {});
  ui.api = () => new Promise(() => {});

  const out = screen({ state: liveState(), drawQueue: [] });
  const panelHtml = out.html.slice(out.html.indexOf('id="p-live-errors-kind"'));
  assert.match(panelHtml, /data-tip="Tool error: Reading error kinds…"/);
  assert.match(panelHtml, /data-tip="Adapter error: Reading error kinds…"/);
  assert.match(panelHtml, /<td>Tool error<\/td><td>all<\/td><td>–<\/td><td>–<\/td>/);
  assert.match(panelHtml, /<td>Adapter error<\/td><td>all<\/td><td>–<\/td><td>–<\/td>/);
  assert.doesNotMatch(panelHtml, /data-tip="Tool error: 0"/);
  assert.doesNotMatch(panelHtml, /data-tip="Adapter error: 0"/);
});
