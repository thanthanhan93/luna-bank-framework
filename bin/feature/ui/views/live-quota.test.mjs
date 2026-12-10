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
const { setLiveQuotaData, resetLiveQuotaData, setLiveQuotaRefresh } = await import('./live-quota.mjs');

test('live-quota registers live:workers screen and shows loading then loaded state via ui.api', async () => {
  resetLiveQuotaData();
  const screen = getScreen('live', 'workers');
  assert.ok(screen, 'live:workers screen must be registered');

  let refreshed = 0;
  setLiveQuotaRefresh(() => { refreshed++; });

  const futureMs = Date.now() + 3 * 3600 * 1000 + 15 * 60 * 1000;
  /** @type {string[]} */
  const calls = [];
  ui.api = async (path) => {
    calls.push(path);
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      json: async () => ({
        rows: [
          {
            cli: 'agy',
            id: 'acct-123',
            active: true,
            name: 'active@example.com',
            session: { usedPercent: 92, resetsAt: futureMs },
            weekly: { usedPercent: 30, resetsAt: futureMs + 86400000 },
          },
          {
            cli: 'claude',
            name: 'Claude 1',
            session: { usedPercent: 40, resetsAt: new Date(futureMs).toISOString() },
            weekly: { usedPercent: 15, resetsAt: null },
          },
          {
            cli: 'codex',
            name: 'codex@example.com',
            session: null,
            weekly: null,
            error: '9router unreadable',
          },
        ],
        errors: {},
      }),
    }));
  };

  const state = { ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'workers' };
  const loadingOut = screen({ state, drawQueue: [] });
  assert.equal(calls[0], '/api/quota');
  assert.match(loadingOut.html, /Account quota/);
  assert.match(loadingOut.html, /Reading account quotas/);

  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);

  const loadedOut = screen({ state, drawQueue: [] });
  assert.match(loadedOut.html, /Helps you: explain a quota stop/);
  assert.match(loadedOut.html, /Grain: State\./);
  assert.match(loadedOut.html, /Accounts tracked/);
  assert.match(loadedOut.html, /Near limit/);
  assert.match(loadedOut.html, /Highest session/);
  assert.match(loadedOut.html, /92%/);
  assert.match(loadedOut.html, /active@example\.com/);
  assert.match(loadedOut.html, /acct-123/);
  assert.match(loadedOut.html, />active</);
  assert.match(loadedOut.html, /var\(--c3\)/);
  assert.match(loadedOut.html, /var\(--c1\)/);
  assert.match(loadedOut.html, /resets in 3h/);
  assert.match(loadedOut.html, /stb st-act/);
  assert.match(loadedOut.html, /9router unreadable/);
  assert.match(loadedOut.html, /<table>/);
});

test('live-quota renders error state when ui.api fails', async () => {
  resetLiveQuotaData();
  const screen = getScreen('live', 'workers');
  assert.ok(screen);

  let refreshed = 0;
  setLiveQuotaRefresh(() => { refreshed++; });
  ui.api = async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));

  const state = { ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'workers' };
  screen({ state, drawQueue: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(refreshed, 1);

  const errOut = screen({ state, drawQueue: [] });
  assert.match(errOut.html, /Failed to load account quota/);
});

test('live-quota setLiveQuotaData seeds data directly for synchronous rendering', () => {
  setLiveQuotaData({
    rows: [
      {
        cli: 'agy',
        id: 'a1',
        active: false,
        name: 'user@example.com',
        session: { usedPercent: 10, resetsAt: null },
        weekly: { usedPercent: 5, resetsAt: null },
      },
    ],
    errors: { router: '9router unreadable' },
  });
  const screen = getScreen('live', 'workers');
  assert.ok(screen);
  const state = { ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'workers' };
  const out = screen({ state, drawQueue: [] });
  assert.match(out.html, /user@example\.com/);
  assert.match(out.html, /9router unreadable/);
  assert.match(out.html, /stb st-ok/);
});

test('live-quota shows no reset time when resetsAt is 0', () => {
  setLiveQuotaData({
    rows: [
      {
        cli: 'agy',
        id: 'a0',
        active: false,
        name: 'zero@example.com',
        session: { usedPercent: 10, resetsAt: 0 },
        weekly: { usedPercent: 5, resetsAt: 0 },
      },
    ],
    errors: {},
  });
  const screen = getScreen('live', 'workers');
  assert.ok(screen);
  const state = { ...createShellState(), lens: /** @type {const} */ ('live'), topic: 'workers' };
  const out = screen({ state, drawQueue: [] });
  assert.match(out.html, /zero@example\.com/);
  assert.doesNotMatch(out.html, /resets (now|in )|<td>now<|<td>in /);
});
