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

/** @type {Array<[string, (e: any) => void]>} */
const docListeners = [];
/** @type {any[]} */
let docMarks = [];
/** @type {Map<string, any>} */
const byId = new Map();
for (const id of ['q', 'k', 'pj', 's', 'hd', 'uc', 't', 'r']) byId.set(id, mkNode('div'));

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id) || null,
  createElement: mkNode,
  body: { append: () => {} },
  addEventListener: (/** @type {string} */ type, /** @type {(e: any) => void} */ fn) => { docListeners.push([type, fn]); },
  querySelectorAll: () => docMarks,
  activeElement: null,
};
/** @type {Record<string, unknown>} */ (globalThis).location = { hash: '' };

const { ui } = await import('../core/state.mjs');
const { getScreen, createShellState } = await import('../core/dashboard-shell.mjs');
const { setLiveQuotaData } = await import('./live-quota.mjs');
const { setLiveWorkersData, resetLiveWorkersData, setLiveWorkersRefresh, contextAxisMax } = await import('./live-workers.mjs');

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
  assert.match(svg, /<rect data-sid="d-live"[^>]*data-tip="d-live lead: 142k last-call context, 1 compaction \(live\)"/, 'running lead is a square');
  assert.match(svg, /<circle data-sid="d-live"[^>]*r="7\.5"[^>]*stroke="var\(--serious\)"/, 'compaction ring around the dot');
  assert.match(svg, /<circle data-sid="d-silent"[^>]*data-tip="d-silent implementer: 99k last-call context, 3 compactions \(ended\)"/, 'finished lane draws its context dot too');
  assert.match(svg, />99k<\/text>/, 'finished lane labels its peak');
  assert.match(svg, />implementer<\/text>/, 'finished lane labels the peak role');
  assert.doesNotMatch(svg, /stroke-dasharray/, 'ended sessions draw no dashed tail');

  const order = ['workers-silent', 'workers-idle', 'workers-liveness', 'p-live-quota'].map((id) => out.html.indexOf(`id="${id.startsWith('p-') ? id : `p-${id}`}"`));
  assert.ok(order.every((i) => i >= 0) && order.every((i, k) => k === 0 || i > order[k - 1]), 'Silent exits, Idle, Liveness, Quota in that order');
  for (const id of ['workers-silent', 'workers-idle', 'workers-liveness', 'live-quota']) {
    assert.match(out.html, new RegExp(`class="pn s6[^"]*" id="p-${id}"`), `${id} spans 6`);
  }
  assert.match(out.html, /<b>LBF-1<\/b> <span class="mute">Silent exit item<\/span>/);
  assert.match(out.html, /<span[^>]*>role<\/span><span[^>]*>CLI<\/span><span[^>]*>last sign<\/span><span[^>]*>when<\/span>/);
});

test('workers-gantt SVG has no overlapping or clipped text boxes across 374, 480, 800, 1400 px and draws one lane per item', () => {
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

  for (const w of [374, 480, 800, 1400]) {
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
      assert.ok(texts[i].x1 <= w + 1, `width ${w}: text "${texts[i].rawText}" ends at ${texts[i].x1.toFixed(1)}, past the SVG edge`);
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
    assert.match(runSvg, /<circle data-sid="ctx_impl_live0001"[^>]*data-tip="ctx_impl_live0001 implementer: 61k last-call context, 12 compactions \(live\)"/, `width ${w}: live unit context dot present`);
    assert.match(runSvg, />61k<\/text>/, `width ${w}: peak labelled`);
    assert.equal([...runSvg.matchAll(/<circle data-sid="[^"]*" cx="[^"]*" cy="[^"]*" r="3\.5" fill="none"/g)].length, 10, `width ${w}: every session without context data is a hollow ring`);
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
      { t: new Date(now - 100 * 60_000).toISOString(), project: 'p', item: 'lbf-7', key: 'LBF-7', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 'rev-ended', childSession: 'ses-ended', doneAt: new Date(now - 90 * 60_000).toISOString(), lastSign: 'review: APPROVE' },
      { t: new Date(now - 5 * 60_000).toISOString(), project: 'p', item: 'lbf-7', key: 'LBF-7', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'impl-live', doneAt: null, orcaState: '', lastSign: 'commit' },
      { t: new Date(now - 4 * 60_000).toISOString(), project: 'p', item: 'lbf-7', key: 'LBF-7', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'rev-live', childSession: 'ses-rev', doneAt: null, orcaState: '', lastSign: 'review' },
    ],
    contextFill: [{ session: 'ses-rev', cli: 'claude', tokens: 61000, compactions: 0 }, { session: 'ses-ended', cli: 'agy', tokens: 88000, compactions: 0 }],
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

  assert.match(runSvg, /fill-opacity="\.5"[^>]*data-tip="rev-ended reviewer on agy, 10 min, done · context 88k"/);
  assert.match(runSvg, /<circle data-sid="rev-ended"[^>]*fill-opacity="\.5"[^>]*data-tip="rev-ended reviewer: 88k last-call context \(done\)"/, 'an ended session in a running lane has a faded dot');
  assert.doesNotMatch(runSvg, /<circle data-sid="rev-live"[^>]*fill-opacity/, 'a live dot is not faded');
  assert.match(runSvg, /<rect data-sid="lead-7"[^>]*fill="url\(#wk-hatch-run\)"/, 'the idle hatch shares its session id, so hover dims it with its bar');
  assert.doesNotMatch(runSvg, /fill-opacity="\.5"[^>]*data-tip="impl-live/, 'running session is not faded');
  assert.match(runSvg, />idle 22m<\/text>/);
  assert.match(runSvg, /fill="url\(#wk-hatch-run\)"/);
  assert.match(runSvg, /<pattern id="wk-hatch-run"/);
  assert.match(runSvg, /<circle data-sid="impl-live"[^>]*fill="none"[^>]*data-tip="impl-live implementer: no context data \(Orca exposes no session id while the worker runs/);
  assert.match(runSvg, /<circle data-sid="lead-7"[^>]*fill="none"[^>]*data-tip="lead-7 lead: no context data/, 'an idle lead without a session id is a hollow ring');
  assert.match(runSvg, /<circle data-sid="rev-live"[^>]*data-tip="rev-live reviewer: 61k last-call context \(live\)"/, 'zero compactions are not printed');
  assert.doesNotMatch(runSvg, /r="7\.5"/, 'no compaction ring without compactions');
  assert.doesNotMatch(runSvg, /no context data<\/text>/, 'the text column is gone');
});

/** @param {number} tokens */
const sessionAt = (tokens) => ({ lead: [{ fill: { tokens, compactions: 0 } }], units: [] });

test('contextAxisMax is 300k, or the largest last-call context rounded up to 100k', () => {
  assert.equal(contextAxisMax([]), 300_000);
  assert.equal(contextAxisMax([[/** @type {any} */ (sessionAt(297_685))]]), 300_000);
  assert.equal(contextAxisMax([[/** @type {any} */ (sessionAt(300_001))]]), 400_000);
  assert.equal(contextAxisMax([[/** @type {any} */ (sessionAt(120_000))], [/** @type {any} */ (sessionAt(850_000))]]), 900_000, 'the axis is shared by the running and finished charts');
  assert.equal(contextAxisMax([[/** @type {any} */ ({ lead: [{ fill: null }], units: [] })]]), 300_000, 'a session without context data never moves the axis');
});

test('workers-gantt finished lane draws a dot strip: lead square, unit dot, peak and role, hollow ring, shared 0-300k axis, no limit line', () => {
  resetLiveWorkersData();
  const now = Date.now();
  const at = (/** @type {number} */ minAgo) => new Date(now - minAgo * 60_000).toISOString();
  setLiveWorkersData({
    win: 'today',
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: at(120), project: 'p', item: 'lbf-9', key: 'LBF-9', role: 'lead', cli: 'claude', via: 'orca', dispatchId: 'lead-9', childSession: 'ses-lead', doneAt: at(60), lastSign: 'done' },
      { t: at(110), project: 'p', item: 'lbf-9', key: 'LBF-9', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'rev-9', childSession: 'ses-rev', doneAt: at(100), lastSign: 'review' },
      { t: at(90), project: 'p', item: 'lbf-9', key: 'LBF-9', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'impl-9', doneAt: at(88), orcaState: 'failed', lastSign: 'dispatch' },
    ],
    contextFill: [
      { session: 'ses-lead', cli: 'claude', tokens: 210_000, compactions: 0 },
      { session: 'ses-rev', cli: 'claude', tokens: 60_000, compactions: 2 },
    ],
  }, 'today');
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  byId.get('pj').value = '';
  /** @type {any[]} */
  const queue = [];
  const out = getScreen('live', 'workers')?.({ state: liveState(), drawQueue: queue });
  const spec = queue.find((p) => p.id === 'workers-gantt');
  const svg = spec.draw(1200);
  const finSvg = svg.match(/<details[\s\S]*<\/details>/)?.[0] ?? '';

  assert.match(finSvg, /<rect data-sid="lead-9" x="[^"]*" y="[^"]*" width="10" height="10"[^>]*data-tip="lead-9 lead: 210k last-call context \(done\)"/, 'lead is a square');
  assert.match(finSvg, /<circle data-sid="rev-9" [^>]*r="4\.2"[^>]*data-tip="rev-9 reviewer: 60k last-call context, 2 compactions \(done\)"/, 'unit is a dot');
  assert.match(finSvg, /<circle data-sid="rev-9" [^>]*r="7\.5"/, 'compacted unit has a ring');
  assert.match(finSvg, /<circle data-sid="impl-9" [^>]*r="3\.5" fill="none"[^>]*data-tip="impl-9 implementer: no context data/, 'no-data session is a hollow ring, never a zero dot');
  assert.match(finSvg, />210k<\/text><text[^>]*>lead<\/text>/, 'peak and its role are labelled');
  assert.doesNotMatch(finSvg, /fill-opacity="\.5"[^>]*data-tip="[^"]*last-call/, 'finished lane is not faded');
  for (const t of ['0', '100k', '200k', '300k']) assert.match(finSvg, new RegExp(`text-anchor="middle">${t}</text>`), `axis tick ${t}`);
  assert.doesNotMatch(finSvg, />(400k|500k)</, 'axis stops at 300k');
  assert.doesNotMatch(finSvg, /1M|200k limit|limit/i, 'no limit line');

  const leadX = Number(finSvg.match(/<rect data-sid="lead-9" x="([^"]+)" y="[^"]+" width="10" height="10"/)?.[1]) + 5;
  const revX = Number(finSvg.match(/<circle data-sid="rev-9" cx="([^"]+)"/)?.[1]);
  const x0 = Number(finSvg.match(/<text class="tick" x="([^"]+)" y="10" text-anchor="middle">0<\/text>/)?.[1]);
  const x300 = Number(finSvg.match(/<text class="tick" x="([^"]+)" y="10" text-anchor="middle">300k<\/text>/)?.[1]);
  assert.ok(Math.abs(leadX - (x0 + (210 / 300) * (x300 - x0))) < 0.01, 'dot x is linear on the shared axis');
  assert.ok(Math.abs(revX - (x0 + (60 / 300) * (x300 - x0))) < 0.01);

  assert.match(out?.html ?? '', /right: last-call context of every session/);
  assert.doesNotMatch(out?.html ?? '', /context of running sessions/);
  assert.match(out?.html ?? '', /■ lead ● unit ◯ no data · orange ring = compacted/);
  const table = spec.table();
  assert.deepEqual(table[0], ['item', 'session', 'role', 'cli', 'model', 'state', 'minutes', 'context tokens', 'compactions'], 'Table view unchanged');
});

test('workers-gantt widens the shared axis to the data peak so a 1M-window session is not clamped', () => {
  resetLiveWorkersData();
  const now = Date.now();
  const at = (/** @type {number} */ minAgo) => new Date(now - minAgo * 60_000).toISOString();
  setLiveWorkersData({
    win: 'today',
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: at(120), project: 'p', item: 'lbf-9', key: 'LBF-9', role: 'lead', cli: 'claude', via: 'orca', dispatchId: 'lead-9', childSession: 'ses-big', doneAt: at(60), lastSign: 'done' },
      { t: at(5), project: 'p', item: 'lbf-8', key: 'LBF-8', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'impl-8', childSession: 'ses-small', doneAt: null, orcaState: '', lastSign: 'commit' },
    ],
    contextFill: [
      { session: 'ses-big', cli: 'claude', tokens: 940_000, compactions: 0 },
      { session: 'ses-small', cli: 'claude', tokens: 100_000, compactions: 0 },
    ],
  }, 'today');
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  byId.get('pj').value = '';
  /** @type {any[]} */
  const queue = [];
  getScreen('live', 'workers')?.({ state: liveState(), drawQueue: queue });
  const svgs = queue.find((p) => p.id === 'workers-gantt').draw(1200).match(/<svg[\s\S]*?<\/svg>/g) || [];
  assert.equal(svgs.length, 2);
  for (const one of svgs) {
    assert.match(one, /text-anchor="middle">500k<\/text>/, 'ticks step by 500k on a 1M axis');
    assert.match(one, /y="10" text-anchor="middle">1M<\/text>/, 'the axis end is labelled');
    assert.doesNotMatch(one, /y="10" text-anchor="middle">(100k|200k)<\/text>/, 'tick step widens so labels do not touch');
    const x0 = Number(one.match(/<text class="tick" x="([^"]+)" y="10" text-anchor="middle">0<\/text>/)?.[1]);
    const xs = [...one.matchAll(/<line class="grid tgrid" x1="([^"]+)"/g)].map((m) => Number(m[1]));
    const xEnd = Math.max(...xs);
    assert.ok(xEnd > x0, 'token ticks span the axis');
  }
  const big = Number(svgs[1].match(/<rect data-sid="lead-9" x="([^"]+)" y="[^"]+" width="10" height="10"/)?.[1]) + 5;
  const small = Number(svgs[0].match(/<circle data-sid="impl-8" cx="([^"]+)"/)?.[1]);
  const axisX0 = (/** @type {string} */ one) => Number(one.match(/<line class="grid" x1="([^"]+)" x2="[^"]+" y1="[^"]+" y2="[^"]+" style="stroke:var\(--line\)"/)?.[1]);
  const axisX1 = (/** @type {string} */ one) => Number(one.match(/<line class="grid" x1="[^"]+" x2="([^"]+)" y1="[^"]+" y2="[^"]+" style="stroke:var\(--line\)"/)?.[1]);
  assert.ok(Math.abs(big - (axisX0(svgs[1]) + 0.94 * (axisX1(svgs[1]) - axisX0(svgs[1])))) < 0.01, '940k sits at 94% of a 1M axis');
  assert.ok(Math.abs(small - (axisX0(svgs[0]) + 0.1 * (axisX1(svgs[0]) - axisX0(svgs[0])))) < 0.01, 'the running chart shares the same 1M axis: 100k at 10%');
});

test('workers-gantt idle tag and peak labels stay clear of the context strip at every width', () => {
  resetLiveWorkersData();
  const now = Date.now();
  setLiveWorkersData({
    win: 'today',
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: new Date(now - 4 * 60_000).toISOString(), project: 'p', item: 'lbf-5', key: 'LBF-5', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'impl-5', childSession: 'ses-5', doneAt: null, orcaState: '', lastSign: 'commit' },
    ],
    contextFill: [{ session: 'ses-5', cli: 'claude', tokens: 80_000, compactions: 0 }],
  }, 'today');
  ui.S = {
    bank: '/bank',
    files: [{
      p: 'work/p/backlog/lbf-5.md', dir: 'work/p/backlog', key: 'LBF-5', title: 'Five', state: 'running', status: 'running',
      workers: { leads: [{ dispatchId: 'lead-5', cli: 'claude', role: 'lead', state: 'ready', liveness: 'idle', startedAt: new Date(now - 700 * 60_000).toISOString(), completedAt: new Date(now - 615 * 60_000).toISOString() }] },
    }],
    trash: [],
    kinds: ['work'],
  };
  byId.get('pj').value = '';
  /** @type {any[]} */
  const queue = [];
  getScreen('live', 'workers')?.({ state: liveState(), drawQueue: queue });
  const spec = queue.find((p) => p.id === 'workers-gantt');
  for (const w of [370, 374, 439, 440, 453, 454, 480, 699, 700, 1400]) {
    const runSvg = spec.draw(w).match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? '';
    const tag = runSvg.match(/<text class="tick" x="([^"]+)" y="[^"]+" style="fill:var\(--serious\);font-weight:600">(idle [^<]+)<\/text>/);
    assert.ok(tag, `width ${w}: idle tag drawn`);
    const tagEnd = Number(tag[1]) + tag[2].length * 6.2;
    const ringLeft = Number(runSvg.match(/<circle data-sid="lead-5" cx="([^"]+)" cy="[^"]+" r="3\.5"/)?.[1]) - 3.5;
    assert.ok(tagEnd < ringLeft, `width ${w}: idle tag ends at ${tagEnd.toFixed(1)}, strip starts at ${ringLeft.toFixed(1)}`);
    const peak = runSvg.match(/<text class="tick" x="([^"]+)" y="[^"]+">implementer<\/text>/);
    assert.ok(peak, `width ${w}: peak role drawn in full`);
    assert.ok(Number(peak[1]) + 'implementer'.length * 6.2 <= Math.max(w, 370) + 1, `width ${w}: peak role label inside the SVG`);
  }
});

test('workers-gantt labels the axis end at every width', () => {
  resetLiveWorkersData();
  const now = Date.now();
  setLiveWorkersData({
    win: 'today',
    now,
    idleMs: 15 * 60_000,
    dispatches: [{ t: new Date(now - 5 * 60_000).toISOString(), project: 'p', item: 'lbf-4', key: 'LBF-4', role: 'implementer', cli: 'claude', via: 'orca', dispatchId: 'impl-4', childSession: 'ses-4', doneAt: null, orcaState: '', lastSign: 'commit' }],
    contextFill: [{ session: 'ses-4', cli: 'claude', tokens: 298_000, compactions: 0 }],
  }, 'today');
  ui.S = { bank: '/bank', files: [], trash: [], kinds: ['work'] };
  byId.get('pj').value = '';
  /** @type {any[]} */
  const queue = [];
  getScreen('live', 'workers')?.({ state: liveState(), drawQueue: queue });
  const spec = queue.find((p) => p.id === 'workers-gantt');
  for (const w of [374, 480, 700, 1200]) {
    const labels = [...spec.draw(w).matchAll(/y="10" text-anchor="middle">([0-9]+k?)<\/text>/g)].map((m) => m[1]);
    assert.equal(labels[0], '0', `width ${w}: axis starts at 0`);
    assert.equal(labels[labels.length - 1], '300k', `width ${w}: axis end labelled, got ${labels.join(',')}`);
  }
});

test('hovering a bar or dot dims every other session in the same chart and leaving clears it', () => {
  const over = docListeners.filter(([t]) => t === 'mouseover').map(([, fn]) => fn);
  assert.ok(over.length >= 1, 'the view binds a document mouseover handler');
  /** @param {string} sid */
  const mark = (sid) => {
    /** @type {Set<string>} */
    const cls = new Set();
    return { sid, cls, getAttribute: () => sid, classList: { add: (/** @type {string} */ c) => cls.add(c), remove: (/** @type {string} */ c) => cls.delete(c) } };
  };
  const marks = [mark('a'), mark('a'), mark('b'), mark('c')];
  docMarks = marks;
  const svg = { querySelectorAll: () => marks };
  const target = (/** @type {any} */ hit) => ({ closest: (/** @type {string} */ sel) => (sel === 'svg' ? svg : hit) });
  for (const fn of over) fn({ target: target(marks[0]) });
  assert.deepEqual(marks.map((m) => m.cls.has('dim')), [false, false, true, true], 'every mark of another session is dimmed, both marks of the hovered session stay');
  for (const fn of over) fn({ target: target(null) });
  assert.deepEqual(marks.map((m) => m.cls.has('dim')), [false, false, false, false], 'leaving a mark clears the dimming');
  docMarks = [];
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
