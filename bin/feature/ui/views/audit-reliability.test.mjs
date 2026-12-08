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
} = await import('./audit-reliability.mjs');

const auditState = () => ({ ...createShellState(), lens: /** @type {const} */ ('audit'), topic: 'reliability', per: /** @type {const} */ ('week') });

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
  const screen = getScreen('audit', 'reliability');
  assert.ok(screen, 'audit:reliability screen must be registered');
  let refreshed = 0;
  setAuditReliabilityRefresh(() => { refreshed++; });
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => orcaPayload() }));
  };

  const loading = screen({ state: auditState(), drawQueue: [] });
  assert.ok(calls.includes('/api/orca-errors'));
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
