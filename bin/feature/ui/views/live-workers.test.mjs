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
      { t: new Date(now - 3600_000).toISOString(), project: 'p', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 'd-silent', childSession: 'ses-1', doneAt: null, orcaState: 'succeeded', lastSign: 'commit: wip' },
      { t: new Date(now - 3600_000).toISOString(), project: 'p', item: 'lbf-1', key: 'LBF-1', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 'd-failed', childSession: '', doneAt: null, orcaState: 'stopped', lastSign: 'dispatch' },
      { t: new Date(now - 600_000).toISOString(), project: 'p', item: 'lbf-2', key: 'LBF-2', role: 'lead', cli: 'claude', via: 'orca', dispatchId: 'd-live', childSession: 'ses-live', doneAt: null, orcaState: '', lastSign: 'commit: a' },
    ],
    contextFill: [
      { session: 'ses-1', cli: 'agy', tokens: 99000, compactions: 3 },
      { session: 'ses-live', cli: 'claude', tokens: 142000, compactions: 1 },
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
      { p: 'work/p/backlog/lbf-1.md', dir: 'work/p/backlog', key: 'LBF-1', title: 'Silent exit item', state: 'running', status: 'running', workers: { leads: [] } },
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
  assert.doesNotMatch(out.html, /needs G7/);
  assert.doesNotMatch(out.html, /returns when G7 lands/);
  assert.match(out.html, /data-tip="Helps you: /);
  assert.match(out.html, /<th>CLI<\/th><th>alive<\/th><th>idle<\/th><th>ended<\/th><th>failed<\/th>/);
  assert.match(out.html, /1 ended/);
  assert.match(out.html, /✖ 1 failed/);
  assert.match(out.html, /failed = Orca reported failed or stopped/);

  const ganttSpec = queue.find((p) => p.id === 'workers-gantt');
  assert.ok(ganttSpec && typeof ganttSpec.draw === 'function');
  const svg = ganttSpec.draw(800);
  assert.match(svg, /<svg /);
  assert.doesNotMatch(svg, /needs G7/);
  assert.doesNotMatch(svg, /context fill/);
  assert.match(svg, /lead 142k · 1 compaction/);
  assert.doesNotMatch(svg, /99k/, 'ended sessions carry no context figure');
  assert.doesNotMatch(svg, /stroke-dasharray/, 'ended sessions draw no dashed tail');

  const order = ['workers-silent', 'workers-idle', 'workers-liveness', 'p-live-quota'].map((id) => out.html.indexOf(`id="${id.startsWith('p-') ? id : `p-${id}`}"`));
  assert.ok(order.every((i) => i >= 0) && order.every((i, k) => k === 0 || i > order[k - 1]), 'Silent exits, Idle, Liveness, Quota in that order');
  for (const id of ['workers-silent', 'workers-idle', 'workers-liveness', 'live-quota']) {
    assert.match(out.html, new RegExp(`class="pn s6[^"]*" id="p-${id}"`), `${id} spans 6`);
  }
  assert.match(out.html, /<b>LBF-1<\/b> <span class="mute">Silent exit item<\/span>/);
  assert.match(out.html, /<span[^>]*>role<\/span><span[^>]*>CLI<\/span><span[^>]*>last sign<\/span><span[^>]*>when<\/span>/);
});

test('workers-gantt SVG has no overlapping text boxes across 480, 800, 1400 px and draws one lane per item', () => {
  resetLiveWorkersData();
  const now = Date.now();
  const dispatches = [];
  for (let i = 0; i < 7; i++) {
    const start = new Date(now - (180 - i * 15) * 60_000);
    const done = new Date(start.getTime() + ((i % 3) + 1) * 60_000);
    dispatches.push({
      t: start.toISOString(),
      project: 'p',
      item: 'lbf-154',
      key: 'LBF-154',
      role: 'reviewer',
      cli: 'agy',
      via: 'orca',
      dispatchId: `ctx_rev_${i.toString().padStart(8, '0')}`,
      doneAt: done.toISOString(),
      lastSign: 'review: APPROVE',
    });
  }
  dispatches.push(
    { t: new Date(now - 240 * 60_000).toISOString(), project: 'p', item: 'lbf-154', key: 'LBF-154', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 'ctx_impl_deadbeef', doneAt: new Date(now - 228 * 60_000).toISOString(), lastSign: 'commit' },
    { t: new Date(now - 90 * 60_000).toISOString(), project: 'p', item: 'lbf-154', key: 'LBF-154', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'ctx_rev_cafebabe', doneAt: null, orcaState: 'succeeded', lastSign: 'wip' },
    { t: new Date(now - 5 * 60_000).toISOString(), project: 'p', item: 'lbf-154', key: 'LBF-154', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'ctx_impl_live0001', childSession: 'ses-impl-live', doneAt: null, orcaState: '', lastSign: 'commit' },
    { t: new Date(now - 50 * 60_000).toISOString(), project: 'p', item: '', key: '', role: 'dispatcher', cli: 'claude', via: 'orca', dispatchId: 'ctx_disp_12345678', doneAt: new Date(now - 45 * 60_000).toISOString(), lastSign: 'done' },
  );
  setLiveWorkersData({ win: 'today', now, idleMs: 15 * 60_000, dispatches, contextFill: [{ session: 'ses-impl-live', cli: 'claude', tokens: 61000, compactions: 12 }] }, 'today');
  ui.S = {
    bank: '/bank',
    files: [
      {
        p: 'work/p/backlog/lbf-154.md',
        dir: 'work/p/backlog',
        key: 'LBF-154',
        title: 'header + sidebar + config tab with a very long title that could overflow narrow viewports',
        state: 'running',
        status: 'running',
        workers: {
          leads: [
            { dispatchId: 'ctx_lead_00001111', cli: 'claude', role: 'lead', state: 'ready', liveness: 'idle', startedAt: new Date(now - 242 * 60_000).toISOString(), completedAt: new Date(now - 95 * 60_000).toISOString() },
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
  screen({ state: liveState(), drawQueue: queue });
  const ganttSpec = queue.find((p) => p.id === 'workers-gantt');
  assert.ok(ganttSpec && typeof ganttSpec.draw === 'function');

  for (const w of [480, 800, 1400]) {
    const svg = ganttSpec.draw(w);
    const svgs = svg.match(/<svg[\s\S]*?<\/svg>/g) || [];
    assert.equal(svgs.length, 2, `width ${w}: running lanes and the folded finished lanes are two SVGs`);
    const texts = svgs.flatMap((/** @type {string} */ one, /** @type {number} */ svgIdx) => [...one.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => {
      const attrs = m[1];
      const rawText = m[2].replace(/<[^>]+>/g, '');
      const x = Number(attrs.match(/\bx="([^"]+)"/)?.[1] ?? 0);
      const y = Number(attrs.match(/\by="([^"]+)"/)?.[1] ?? 0);
      const anchor = attrs.match(/\btext-anchor="([^"]+)"/)?.[1] ?? 'start';
      const width = rawText.length * 6.2;
      const x0 = anchor === 'end' ? x - width : anchor === 'middle' ? x - width / 2 : x;
      const x1 = x0 + width;
      return { rawText, x0, x1, y0: y - 12, y1: y, svgIdx };
    }));

    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i];
        const b = texts[j];
        if (a.svgIdx !== b.svgIdx) continue;
        const overlapX = a.x0 < b.x1 && a.x1 > b.x0;
        const overlapY = a.y0 < b.y1 && a.y1 > b.y0;
        assert.ok(!(overlapX && overlapY), `width ${w}: text overlap between "${a.rawText}" (${a.x0.toFixed(1)}..${a.x1.toFixed(1)}, y=${a.y1}) and "${b.rawText}" (${b.x0.toFixed(1)}..${b.x1.toFixed(1)}, y=${b.y1})`);
      }
      assert.doesNotMatch(texts[i].rawText, /ctx_|[0-9a-f]{8}/, `width ${w}: session id leaked into visible text "${texts[i].rawText}"`);
    }

    assert.doesNotMatch(svg, /stroke-dasharray/);
    assert.doesNotMatch(svg, /context fill/);
    assert.doesNotMatch(svg, /needs G7/);

    const [runSvg, finSvg] = svgs;
    assert.equal([...runSvg.matchAll(/font-weight:650/g)].length, 1, `width ${w}: one lane label for the running item`);
    assert.match(finSvg, /no item/, `width ${w}: the all-ended dispatcher lane folds into Finished`);
    assert.match(svg, /<details class="gfin"><summary>Finished in the last 4h 30m · 1 item<\/summary>/);

    const runBars = [...svg.matchAll(/<rect\b[^>]*data-tip="[^"]*on [^"]*"[^>]*\/>/g)];
    assert.equal(runBars.length, 12, `width ${w}: expected 12 run bars`);
    assert.match(runSvg, />idle 1h 35m<\/text>/, `width ${w}: idle tag present beside the live unit's context line`);
    assert.match(runSvg, /implementer 61k/, `width ${w}: live unit context line present`);
  }
});

test('workers-gantt fades ended sessions, hatches an idle lead with its tag, and shows no-context for a running session without a session id', () => {
  resetLiveWorkersData();
  const now = Date.now();
  setLiveWorkersData({
    win: 'today',
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: new Date(now - 100 * 60_000).toISOString(), project: 'p', item: 'lbf-7', key: 'LBF-7', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 'rev-ended', doneAt: new Date(now - 90 * 60_000).toISOString(), lastSign: 'review: APPROVE' },
      { t: new Date(now - 5 * 60_000).toISOString(), project: 'p', item: 'lbf-7', key: 'LBF-7', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'impl-live', doneAt: null, orcaState: '', lastSign: 'commit' },
      { t: new Date(now - 4 * 60_000).toISOString(), project: 'p', item: 'lbf-7', key: 'LBF-7', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'rev-live', childSession: 'ses-rev', doneAt: null, orcaState: '', lastSign: 'review' },
    ],
    contextFill: [{ session: 'ses-rev', cli: 'claude', tokens: 61000, compactions: 0 }],
  }, 'today');
  ui.S = {
    bank: '/bank',
    files: [{
      p: 'work/p/backlog/lbf-7.md', dir: 'work/p/backlog', key: 'LBF-7', title: 'Seven', state: 'running', status: 'running',
      workers: { leads: [{ dispatchId: 'lead-7', cli: 'claude', role: 'lead', state: 'ready', liveness: 'idle', startedAt: new Date(now - 120 * 60_000).toISOString(), completedAt: new Date(now - 22 * 60_000).toISOString() }] },
    }],
    trash: [],
    kinds: ['work'],
  };
  byId.get('pj').value = '';
  /** @type {any[]} */
  const queue = [];
  getScreen('live', 'workers')?.({ state: liveState(), drawQueue: queue });
  const svg = queue.find((p) => p.id === 'workers-gantt').draw(1200);
  const runSvg = svg.match(/<svg[\s\S]*?<\/svg>/)[0];

  assert.match(runSvg, /fill-opacity="\.5"[^>]*data-tip="rev-ended reviewer on agy, 10 min, done"/);
  assert.doesNotMatch(runSvg, /fill-opacity="\.5"[^>]*data-tip="impl-live/, 'running session is not faded');
  assert.match(runSvg, />idle 22m<\/text>/);
  assert.match(runSvg, /fill="url\(#wk-hatch-run\)"/);
  assert.match(runSvg, /<pattern id="wk-hatch-run"/);
  assert.match(runSvg, />implementer: no context data<\/text>/);
  assert.match(runSvg, /data-tip="impl-live: no context read: Orca exposes no session id while the worker runs/);
  assert.match(runSvg, />lead: no context data<\/text>/, 'an idle lead still shows its context line');
  assert.match(runSvg, />reviewer 61k<\/text>/, 'zero compactions are not printed');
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
