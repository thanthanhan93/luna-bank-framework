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
const { setLiveCurateData, resetLiveCurateData, setLiveCurateRefresh } = await import('./live-curate.mjs');

/** @param {'today' | '7d' | '2w' | '1m'} [win] */
const liveState = (win = 'today') => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'curate', win });

test('live curate screen renders KPIs, Current run pipeline, Run funnel SVG, Batch time, and Last runs SVG with failed glyph', () => {
  resetLiveCurateData();
  const now = Date.parse('2026-12-08T12:00:00.000Z');
  setLiveCurateData({
    win: 'today',
    now,
    inFlight: {
      run: '20261208-115400-alpha',
      project: 'alpha',
      step: 'draft',
      stepKey: 'draft',
      elapsedMs: 374_000,
      costUsd: 0.42,
      costUnknown: 0,
      startedAt: now - 374_000,
      manual: false,
    },
    lastRun: null,
    summary: {
      runs: 4,
      prevRuns: 4,
      failed: 1,
      prevFailed: 2,
      spendUsd: 1.4,
      prevSpendUsd: 1.8,
      accepted: 8,
      acceptedPerRun: 2,
      prevAcceptedPerRun: 1.5,
    },
    funnel: { run: '20261208-115400-alpha', claims: 148, grouped: 52, drafts: 14, applied: 9, committed: 7 },
    batches: [
      { attempt: 1, durationMs: 52_000, ok: true, running: false },
      { attempt: 2, durationMs: 95_000, ok: true, running: false },
      { attempt: 3, durationMs: 30_000, ok: true, running: true },
    ],
    runs: [
      { run: 'r1', project: 'alpha', state: 'ready', ok: true, step: 'verify', failClass: '', durationMs: 240_000, costUsd: 0.3, applied: 2, at: now - 7_200_000 },
      { run: 'r2', project: 'alpha', state: 'failed', ok: false, step: 'verify', failClass: 'content', durationMs: 420_000, costUsd: 0.4, applied: 0, at: now - 3_600_000 },
    ],
  }, 'today');

  const screen = getScreen('live', 'curate');
  assert.ok(screen);
  if (!screen) return;
  /** @type {any[]} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });

  assert.match(out.html, /Run in flight/);
  assert.match(out.html, /step 3 of 5/);
  assert.match(out.html, /Failed runs/);
  assert.match(out.html, /Curate spend/);
  assert.match(out.html, /Accepted per run/);
  assert.match(out.html, /Current run/);
  assert.match(out.html, /Extract/);
  assert.match(out.html, /Ground/);
  assert.match(out.html, /Draft/);
  assert.match(out.html, /Write/);
  assert.match(out.html, /Verify/);
  assert.match(out.html, /Run funnel/);
  assert.match(out.html, /Batch time, current run/);
  assert.match(out.html, /1 of 3/);
  assert.match(out.html, /▲ slow/);
  assert.match(out.html, /20261208-115400-alpha/);
  assert.match(out.html, /Last runs/);
  assert.match(out.html, /Grain: State/);
  assert.match(out.html, /Grain: Rollup by window/);
  assert.doesNotMatch(out.html, /needs collector|needs G/);

  const funnelDraw = queue.find((p) => p.id === 'live-curate-funnel')?.draw;
  assert.ok(typeof funnelDraw === 'function');
  const funnelSvg = funnelDraw(560);
  assert.match(funnelSvg, /var\(--st1\)/);
  assert.match(funnelSvg, /var\(--st5\)/);

  const runsDraw = queue.find((p) => p.id === 'live-curate-runs')?.draw;
  assert.ok(typeof runsDraw === 'function');
  const runsSvg = runsDraw(560);
  assert.match(runsSvg, /var\(--crit\)/);
  assert.match(runsSvg, /✖/);
});

test('live curate screen fetches /api/live-curate when window changes', async () => {
  resetLiveCurateData();
  /** @type {string[]} */
  const calls = [];
  const origApi = ui.api;
  let refreshed = 0;
  setLiveCurateRefresh(() => { refreshed++; });
  ui.api = /** @type {any} */ (async (/** @type {string} */ path) => {
    calls.push(path);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        win: '7d',
        now: Date.now(),
        inFlight: null,
        lastRun: null,
        summary: { runs: 0, prevRuns: null, failed: 0, prevFailed: null, spendUsd: 0, prevSpendUsd: null, accepted: 0, acceptedPerRun: null, prevAcceptedPerRun: null },
        funnel: { run: null, claims: 0, grouped: 0, drafts: 0, applied: 0, committed: 0 },
        batches: [],
        runs: [],
      }),
    };
  });

  try {
    const screen = getScreen('live', 'curate');
    assert.ok(screen);
    screen({ state: liveState('7d'), drawQueue: [] });
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(calls.includes('/api/live-curate?win=7d'));
    assert.ok(refreshed >= 1);
  } finally {
    ui.api = origApi;
    setLiveCurateRefresh(() => {});
  }
});

test('live curate screen labels Batch time as latest run when idle, shows run id, n of N, and slow icon', () => {
  resetLiveCurateData();
  const now = Date.parse('2026-12-08T12:00:00.000Z');
  setLiveCurateData({
    win: 'today',
    now,
    inFlight: null,
    lastRun: {
      run: '20261208-102435-luna-bank-framework',
      project: 'luna-bank-framework',
      state: 'ready',
      step: 'verify',
      class: '',
      durationMs: 2_327_000,
      costUsd: 1.2,
      at: now - 600_000,
    },
    summary: { runs: 1, prevRuns: null, failed: 0, prevFailed: null, spendUsd: 1.2, prevSpendUsd: null, accepted: 3, acceptedPerRun: 3, prevAcceptedPerRun: null },
    funnel: { run: '20261208-102435-luna-bank-framework', claims: 20, grouped: 10, drafts: 5, applied: 3, committed: 3 },
    batches: [
      { attempt: 1, durationMs: 109_000, ok: true, running: false },
      { attempt: 2, durationMs: 97_000, ok: true, running: false },
    ],
    runs: [],
  }, 'today');

  const screen = getScreen('live', 'curate');
  assert.ok(screen);
  if (!screen) return;
  const out = screen({ state: liveState(), drawQueue: [] });

  assert.match(out.html, /Batch time, latest run/);
  assert.doesNotMatch(out.html, /Batch time, current run/);
  assert.match(out.html, /20261208-102435-luna-bank-framework/);
  assert.match(out.html, /1 of 2/);
  assert.match(out.html, /2 of 2/);
  assert.match(out.html, /109s/);
  assert.match(out.html, /▲ slow/);
});
