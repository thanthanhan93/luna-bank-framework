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
const { setLiveRulesData, resetLiveRulesData, setLiveRulesRefresh } = await import('./live-rules.mjs');

/** @param {'today' | '7d' | '2w' | '1m'} [win] */
const liveState = (win = 'today') => ({ ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'rules', win });

test('live rules screen renders KPIs, invariants by role, violation feed, guard chart, and finding kinds', () => {
  resetLiveRulesData();
  const now = Date.now();
  setLiveRulesData({
    win: 'today',
    now,
    invariants: {
      sessionsChecked: { lead: 2, dispatcher: 1, brainstormer: 0 },
      byInv: { L9: 1 },
      unreliable: [],
      total: 1,
      prevTotal: 0,
      mergeWithoutApproval: 1,
      prevMergeWithoutApproval: 0,
      violations: [
        { inv: 'L9', role: 'lead', evidence: 1, detail: 'gh pr merge 42', session: 'lead-s1', cli: 'claude', ts: new Date(now - 300_000).toISOString() },
      ],
    },
    guards: {
      rows: [
        { id: 'git-guard', scope: 'global', effect: 'block', runs: 120, fires: 3, block: 2, inject: 1, errors: 0 },
        { id: 'idle-guard', scope: 'global', effect: 'inject', runs: 40, fires: 0, block: 0, inject: 0, errors: 0 },
      ],
      errors: 0,
      prev: { blocks: 1, injects: 0, errors: 0, neverFiring: 1 },
    },
    findings: {
      total: 3,
      reviews: 2,
      prevTotal: 1,
      prevReviews: 1,
      byKind: { bug: 2, spec: 1 },
    },
  }, 'today');

  const screen = getScreen('live', 'rules');
  assert.ok(screen);
  /** @type {any[]} */
  const queue = [];
  const out = screen({ state: liveState(), drawQueue: queue });

  assert.match(out.html, /Invariant violations/);
  assert.match(out.html, /Merge without approval/);
  assert.match(out.html, /Invariants by role/);
  assert.match(out.html, /no invariants defined/);
  assert.match(out.html, /gh pr merge 42/);
  assert.match(out.html, /Guard fires against runs/);
  assert.match(out.html, /Reviewer finding kinds/);
  assert.match(out.html, /Helps you:/);
  assert.match(out.html, /Grain:/);

  const guardSpec = queue.find((p) => p.id === 'guards');
  assert.ok(guardSpec && typeof guardSpec.draw === 'function');
  const svg = guardSpec.draw(700);
  assert.match(svg, /git-guard/);
  assert.match(svg, /never fires/);
});

test('live rules screen fetches /api/live-rules when window changes', async () => {
  resetLiveRulesData();
  /** @type {string[]} */
  const calls = [];
  let refreshed = false;
  setLiveRulesRefresh(() => { refreshed = true; });
  ui.api = async (url) => {
    calls.push(url);
    return /** @type {any} */ ({
      ok: true,
      json: async () => ({
        win: '7d',
        now: Date.now(),
        invariants: { sessionsChecked: {}, byInv: {}, unreliable: [], total: 0, prevTotal: 0, mergeWithoutApproval: 0, prevMergeWithoutApproval: 0, violations: [] },
        guards: { rows: [], errors: 0, prev: { blocks: 0, injects: 0, errors: 0, neverFiring: 0 } },
        findings: { total: 0, reviews: 0, prevTotal: 0, prevReviews: 0, byKind: {} },
      }),
    });
  };
  const screen = getScreen('live', 'rules');
  assert.ok(screen);
  screen({ state: liveState('7d'), drawQueue: [] });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls, ['/api/live-rules?win=7d']);
  assert.equal(refreshed, true);
});

test('live rules screen renders graphify use panel, KPIs, empty state, and collector error state', () => {
  const basePayload = {
    win: /** @type {const} */ ('today'),
    now: Date.now(),
    invariants: { sessionsChecked: {}, byInv: {}, unreliable: [], total: 0, prevTotal: 0, mergeWithoutApproval: 0, prevMergeWithoutApproval: 0, violations: [] },
    guards: { rows: [], errors: 0, prev: { blocks: 0, injects: 0, errors: 0, neverFiring: 0 } },
    findings: { total: 0, reviews: 0, prevTotal: 0, prevReviews: 0, byKind: {} },
  };

  resetLiveRulesData();
  setLiveRulesData({
    ...basePayload,
    graphify: {
      roles: [
        { role: 'lead', graphify: 12, grep: 8 },
        { role: 'implementer', graphify: 7, grep: 13 },
      ],
      total: { graphify: 19, grep: 21 },
      blocks: { total: 21, followed: 13 },
      prev: { graphify: 5, grep: 15, blocks: 10, followed: 4 },
      skipped: { opencode: 2 },
    },
  }, 'today');

  const screen = getScreen('live', 'rules');
  assert.ok(screen);
  const out = screen({ state: liveState(), drawQueue: [] });
  assert.match(out.html, /id="p-l-graphify"/);
  assert.match(out.html, /Graphify use by role/);
  assert.match(out.html, /Graphify share/);
  assert.match(out.html, /Blocked then used/);
  assert.match(out.html, /13 of 21 blocks/);
  assert.match(out.html, /12 \/ 8/);
  assert.match(out.html, /7 \/ 13/);
  assert.match(out.html, /2 skipped/);

  resetLiveRulesData();
  setLiveRulesData({
    ...basePayload,
    graphify: {
      roles: [],
      total: { graphify: 0, grep: 0 },
      blocks: { total: 0, followed: 0 },
      prev: { graphify: 0, grep: 0, blocks: 0, followed: 0 },
      skipped: { opencode: 0 },
    },
  }, 'today');
  const emptyOut = screen({ state: liveState(), drawQueue: [] });
  assert.match(emptyOut.html, /No graphify or graph-node search commands in this window\./);

  resetLiveRulesData();
  setLiveRulesData({ ...basePayload, graphify: null }, 'today');
  const errOut = screen({ state: liveState(), drawQueue: [] });
  assert.match(errOut.html, /Graphify use could not be read\./);
});

test('live rules screen shows "not yet reliable" only on unreliable invariant cells and feed rows', () => {
  const now = Date.now();
  const payload = (/** @type {string[]} */ unreliable) => ({
    win: /** @type {const} */ ('today'),
    now,
    invariants: {
      sessionsChecked: {},
      byInv: { L1: 1 },
      unreliable,
      total: 1,
      prevTotal: 0,
      mergeWithoutApproval: 0,
      prevMergeWithoutApproval: 0,
      violations: [{ inv: 'L1', role: 'lead', evidence: 1, detail: 'edit other file', session: 's', cli: 'claude', ts: new Date(now).toISOString() }],
    },
    guards: { rows: [], errors: 0, prev: { blocks: 0, injects: 0, errors: 0, neverFiring: 0 } },
    findings: { total: 0, reviews: 0, prevTotal: 0, prevReviews: 0, byKind: {} },
  });
  const screen = getScreen('live', 'rules');
  assert.ok(screen);

  resetLiveRulesData();
  setLiveRulesData(payload([]), 'today');
  assert.doesNotMatch(screen({ state: liveState(), drawQueue: [] }).html, /not yet reliable/);

  resetLiveRulesData();
  setLiveRulesData(payload(['L1']), 'today');
  const html = screen({ state: liveState(), drawQueue: [] }).html;
  assert.match(html, /<small class="mute">not yet reliable<\/small>/);
  assert.match(html, /not yet reliable · lead/);
});
