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
  setAuditReliabilityData,
  resetAuditReliabilityData,
  setAuditReliabilityRefresh,
  setAuditHookLatencyData,
  resetAuditHookLatencyData,
} = await import('./audit-reliability.mjs');

const auditState = () => ({ ...createShellState(), lens: /** @type {const} */ ('audit'), topic: 'reliability', per: /** @type {const} */ ('week') });

/** @param {string} id @param {string} period @param {number} value */
const latRow = (id, period, value) => ({ id: `hook-latency-by-event.${id}`, period, value, n: 5, unit: 'ms', missing: false });
const latResults = () => ({
  results: [
    latRow('claude.SessionStart.p50', '2026-W49', 5100), latRow('claude.SessionStart.p95', '2026-W49', 5400),
    latRow('opencode.SessionStart.p50', '2026-W49', 900), latRow('opencode.SessionStart.p95', '2026-W49', 1500),
    latRow('agy.SessionStart.p50', '2026-W49', 700), latRow('agy.SessionStart.p95', '2026-W49', 1100),
  ],
});

const orcaPayload = () => ({
  rows: [
    { dispatch: 'ctx_a', project: 'demo', item: 'LBF-10', cli: 'claude', role: 'implementer', state: 'failed', stage: 'terminal_create', class: 'terminal_create', error: 'spawn error', ts: '2026-12-01T10:00:00.000Z', week: '2026-W49' },
    { dispatch: 'ctx_b', project: 'demo', item: 'LBF-11', cli: 'opencode', role: 'reviewer', state: 'failed', stage: 'agent_readiness', class: 'agent_readiness', error: 'ready timeout', ts: new Date().toISOString(), week: '2026-W50' },
  ],
  byClass: { terminal_create: 1, agent_readiness: 1 },
  total: 2,
});

test('audit reliability screen loads /api/orca-errors and renders a-errkind stacked chart and table', async () => {
  resetAuditReliabilityData();
  resetAuditHookLatencyData();
  const screen = getScreen('audit', 'reliability');
  assert.ok(screen, 'audit:reliability screen must be registered');
  let refreshed = 0;
  setAuditReliabilityRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    const data = path.startsWith('/api/audit-measure') ? latResults() : orcaPayload();
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => data }));
  };

  const loading = screen({ state: auditState(), drawQueue: [] });
  assert.ok(calls.includes('/api/orca-errors') && calls.includes('/api/audit-measure?id=hook-latency-by-event'));
  assert.match(loading.html, /Reading Orca errors/);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(refreshed >= 1);

  /** @type {Array<{ id: string, draw?: (w: number) => string }>} */
  const queue = [];
  const out = screen({ state: auditState(), drawQueue: queue });
  assert.equal(calls.filter((c) => c === '/api/orca-errors').length, 1, 'loaded data is reused');
  assert.match(out.html, /id="p-a-errkind"/);
  assert.match(out.html, /Errors by kind/);
  assert.match(out.html, /Grain: Rollup by period\./);
  assert.match(out.html, /data-tbl="a-errkind"/);
  assert.match(out.html, /▲/);
  assert.doesNotMatch(out.html, /needs G12/);
  const panelSpec = queue.find((p) => p.id === 'a-errkind');
  assert.ok(panelSpec?.draw, 'a-errkind must have a draw callback');
  const svg = panelSpec.draw(640);
  assert.match(svg, /<svg /);
  assert.match(svg, /<rect class="mk"/);
});

test('audit reliability screen handles load failure and empty state', async () => {
  resetAuditReliabilityData();
  resetAuditHookLatencyData();
  const screen = getScreen('audit', 'reliability');
  assert.ok(screen);
  setAuditReliabilityRefresh(() => {});
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
  screen({ state: auditState(), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(screen({ state: auditState(), drawQueue: [] }).html, /Failed to load Orca errors/);

  setAuditReliabilityData({ rows: [], byClass: {}, total: 0 });
  const emptyOut = screen({ state: auditState(), drawQueue: [] });
  assert.match(emptyOut.html, /No Orca dispatch errors recorded/);
});

test('audit hook latency panel draws one band series per CLI with no needs-collector tag', async () => {
  resetAuditReliabilityData();
  resetAuditHookLatencyData();
  setAuditReliabilityData({ rows: [], byClass: {}, total: 0 });
  setAuditHookLatencyData(latResults());
  const screen = getScreen('audit', 'reliability');
  assert.ok(screen);
  /** @type {Array<{ id: string, draw?: (w: number) => string }>} */
  const queue = [];
  const out = screen({ state: auditState(), drawQueue: queue });
  const start = out.html.indexOf('id="p-a-lat"');
  assert.ok(start >= 0, 'a-lat panel rendered');
  const panelHtml = out.html.slice(start, out.html.indexOf('</section>', start));
  assert.match(panelHtml, /Hook latency per week, p50 to p95/);
  assert.match(panelHtml, /Grain: Rollup by period\./);
  assert.match(panelHtml, /data-tbl="a-lat"/);
  assert.match(panelHtml, /<td>2026-W49<\/td><td>opencode<\/td><td>0\.9<\/td><td>1\.5<\/td>/);
  assert.doesNotMatch(panelHtml, /needs collector/);
  const svg = queue.find((p) => p.id === 'a-lat')?.draw?.(640) || '';
  assert.match(svg, /opencode SessionStart p95/);
  assert.match(svg, /agy SessionStart p95/);
});

test('audit hook latency panel names a CLI with no weeks as no data yet', () => {
  resetAuditReliabilityData();
  resetAuditHookLatencyData();
  setAuditReliabilityData({ rows: [], byClass: {}, total: 0 });
  setAuditHookLatencyData({ results: [latRow('claude.SessionStart.p50', '2026-W49', 5100)] });
  const out = /** @type {NonNullable<ReturnType<typeof getScreen>>} */ (getScreen('audit', 'reliability'))({ state: auditState(), drawQueue: [] });
  assert.match(out.html, /opencode, agy: no data yet/);
});
