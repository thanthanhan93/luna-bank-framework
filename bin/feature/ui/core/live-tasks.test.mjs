import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveTasks, buildIdleWorkers, PHASES, hm, formatPushToGreen } from './live-tasks.mjs';
import { idleWorkersPanel } from '../views/live-tasks.mjs';

test('shapeLiveTasks computes phases, review verdicts, lag, swimlane, idle workers, open PRs, and window merges', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [
    {
      p: 'work/demo/backlog/lbf-10-a.md',
      dir: 'work/demo/backlog',
      key: 'LBF-10',
      title: 'Fix auth',
      state: 'in review',
      status: 'review',
      pr: 901,
      idle: 18,
      idleTier: 'orange',
      ci: { state: 'green', pushAt: '2026-12-08T12:00:00.000Z', greenAt: '2026-12-08T12:04:00.000Z', at: '2026-12-08T12:04:05.000Z' },
      workers: {
        leads: [
          { dispatchId: 'ctx_lead1', cli: 'claude', role: 'lead', liveness: 'live', startedAt: '2026-12-08T10:00:00.000Z' },
        ],
      },
    },
    {
      p: 'work/demo/backlog/done/lbf-9-b-2026-12-08.md',
      dir: 'work/demo/backlog/done',
      key: 'LBF-9',
      title: 'Shipped item',
      state: 'done',
      doneDate: '2026-12-08',
      pr: 900,
    },
  ];
  const apiData = {
    win: /** @type {const} */ ('today'),
    now,
    byItem: {
      'lbf-10-a': [
        { t: '2026-12-08T10:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', detail: 'implementer' },
        { t: '2026-12-08T10:06:00.000Z', action: 'commit', role: 'implementer', cli: 'claude', detail: 'abc' },
        { t: '2026-12-08T10:30:00.000Z', action: 'review', role: 'reviewer', cli: 'agy', detail: 'CHANGES', meta: { verdict: 'CHANGES' } },
        { t: '2026-12-08T11:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', detail: 'implementer' },
        { t: '2026-12-08T11:30:00.000Z', action: 'review', role: 'reviewer', cli: 'agy', detail: 'APPROVE', meta: { verdict: 'APPROVE' } },
      ],
    },
    merges: [
      { project: 'demo', item: 'lbf-9-b', key: 'LBF-9', title: 'Shipped item', pr: 900, t: '2026-12-08T09:00:00.000Z' },
      { project: 'demo', item: 'lbf-8-c', key: 'LBF-8', title: 'Yesterday', pr: 899, t: '2026-12-07T09:00:00.000Z' },
    ],
  };

  const out = shapeLiveTasks({ files, apiData, win: 'today', pjv: '', now });
  assert.equal(PHASES.length, 5);
  assert.equal(out.items.length, 1);
  const item = out.items[0];
  assert.equal(item.lagMin, 6);
  assert.equal(item.rounds.length, 2);
  assert.deepEqual(item.reviewVerdicts, ['x', 'ok']);
  assert.equal(item.ph, 4);
  assert.equal(item.st, 'act');
  assert.equal(item.word, 'stuck');
  assert.ok(item.tl.some((e) => e.lane === 'reviewer' && e.kind === 'x'));
  assert.ok(item.tl.some((e) => e.lane === 'reviewer' && e.kind === 'ok'));

  assert.equal(out.openPrs.length, 1);
  assert.equal(out.openPrs[0].p2g, '4m');
  assert.equal(out.openPrs[0].reviewWord, 'approved · r2');
  assert.equal(out.openPrs[0].gate, 'your approval');

  assert.equal(out.done.rows.length, 1);
  assert.equal(out.done.rows[0].pr, 900);
  assert.equal(out.counts.prevMerged, 1);
  assert.equal(hm(95), '1h 35m');
  assert.equal(formatPushToGreen('2026-12-08T12:00:00Z', '2026-12-08T12:04:00Z'), '4m');
});

test('shapeLiveTasks recognizes real Orca liveness=live for idleMin and moving status', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [
    {
      p: 'work/demo/backlog/lbf-11-live.md',
      dir: 'work/demo/backlog',
      key: 'LBF-11',
      title: 'Active task',
      state: 'running',
      status: 'running',
      idle: 0,
      workers: {
        leads: [
          { dispatchId: 'ctx_lead_live', cli: 'claude', role: 'lead', liveness: 'live', startedAt: '2026-12-08T13:30:00.000Z', lastProgressAt: now },
        ],
      },
    },
  ];
  const out = shapeLiveTasks({ files, apiData: null, win: 'today', pjv: '', now });
  assert.equal(out.items[0].word, 'moving');
  assert.equal(out.items[0].rounds[0].status, 'live');
  assert.equal(out.idleWorkers[0].idleMin, 0);
});

test('shapeLiveTasks ages items by UiFile.idle days and marks them stuck from the idle tier, not from one idle day', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  /** @param {number} n @param {number} idle @param {string} idleTier */
  const mk = (n, idle, idleTier) => ({
    p: `work/demo/backlog/lbf-${n}-x.md`,
    dir: 'work/demo/backlog',
    key: `LBF-${n}`,
    title: `Item ${n}`,
    state: 'running',
    status: 'running',
    idle,
    idleTier,
  });
  const out = shapeLiveTasks({ files: [mk(20, 1, ''), mk(21, 0, ''), mk(22, 7, 'amber')], apiData: null, win: 'today', pjv: '', now });
  const idleOne = out.items.find((i) => i.key === 'LBF-20');
  const idleZero = out.items.find((i) => i.key === 'LBF-21');
  const idleAmber = out.items.find((i) => i.key === 'LBF-22');
  assert.equal(idleOne?.ageMin, 1440);
  assert.equal(idleOne?.age, '24h');
  assert.notEqual(idleOne?.word, 'stuck');
  assert.equal(idleZero?.ageMin, 0);
  assert.notEqual(idleZero?.word, 'stuck');
  assert.equal(idleAmber?.word, 'stuck');
  assert.equal(idleAmber?.st, 'act');
  assert.equal(out.counts.stuck, 1);
  assert.deepEqual(out.idleWorkers.map((w) => [w.item, w.idleMin, w.stuck]), [['LBF-22', 10080, true], ['LBF-20', 1440, false], ['LBF-21', 0, false]]);
  const rows = String(idleWorkersPanel(out.idleWorkers, { queue: [], lens: '' })).split('class="idl"').slice(1);
  assert.match(rows[0], /▲ /);
  assert.doesNotMatch(rows[1], /▲/);
});

test('shapeLiveTasks counts previous-window merged PRs from the ledger and done files, the same sources as the current window', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const cur = new Date(now - 60 * 60_000).toISOString();
  const prev = new Date(now - 24 * 3_600_000).toISOString();
  /** @param {number} n @param {number} pr @param {string} finishedAt */
  const doneFile = (n, pr, finishedAt) => ({
    p: `work/demo/backlog/done/lbf-${n}-x-2026-12-08.md`, dir: 'work/demo/backlog/done', key: `LBF-${n}`, title: `Item ${n}`, state: 'done', status: 'done', pr, finishedAt,
  });
  const files = [doneFile(61, 901, cur), doneFile(62, 899, prev), doneFile(63, 898, prev)];
  const merges = [
    { project: 'demo', item: 'lbf-60-x', key: 'LBF-60', title: 'Item 60', pr: 900, t: cur },
    { project: 'demo', item: 'lbf-63-x', key: 'LBF-63', title: 'Item 63', pr: 898, t: prev },
  ];
  const out = shapeLiveTasks({ files, apiData: { win: 'today', now, byItem: {}, merges }, win: 'today', pjv: '', now });
  assert.equal(out.counts.merged, 2);
  assert.equal(out.counts.prevMerged, 2);
});

test('shapeLiveTasks lagMed is the mean of the two middle values for an even count', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const lags = { 30: 6, 31: 10 };
  const files = Object.keys(lags).map((n) => ({
    p: `work/demo/backlog/lbf-${n}-x.md`,
    dir: 'work/demo/backlog',
    key: `LBF-${n}`,
    title: `Item ${n}`,
    state: 'running',
    status: 'running',
    idle: 0,
  }));
  const byItem = Object.fromEntries(Object.entries(lags).map(([n, m]) => [`lbf-${n}-x`, [
    { t: '2026-12-08T10:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', detail: 'implementer' },
    { t: new Date(Date.parse('2026-12-08T10:00:00.000Z') + m * 60_000).toISOString(), action: 'commit', role: 'implementer', cli: 'claude', detail: 'abc' },
  ]]));
  const out = shapeLiveTasks({ files, apiData: { win: 'today', now, byItem, merges: [] }, win: 'today', pjv: '', now });
  assert.equal(out.counts.lagMed, 8);
  assert.equal(shapeLiveTasks({ files: [], apiData: null, win: 'today', pjv: '', now }).counts.lagMed, null);
});

test('buildIdleWorkers keeps the item-age fallback row by default and drops it with workersOnly', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [{ p: 'work/demo/backlog/lbf-40-x.md', dir: 'work/demo/backlog', key: 'LBF-40', title: 'No leads', state: 'running', status: 'running', idle: 2 }];
  assert.deepEqual(buildIdleWorkers(files, now).map((w) => [w.item, w.role, w.idleMin]), [['LBF-40', 'item', 2880]]);
  assert.deepEqual(buildIdleWorkers(files, now, { workersOnly: true }), []);
});

/** @param {string} key @param {Array<Record<string, unknown>>} leads */
const runningItem = (key, leads) => ({
  p: `work/demo/backlog/${key.toLowerCase()}-x.md`, dir: 'work/demo/backlog', key, title: key, state: 'running', status: 'running', idle: 0, workers: { leads },
});

test('shapeLiveTasks idle panel drops finished workers: Orca terminal state or exited/dead liveness', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const startedAt = '2026-12-08T13:00:00.000Z';
  const files = [runningItem('LBF-50', [
    { dispatchId: 'done-open-term', cli: 'claude', role: 'researcher', state: 'succeeded', liveness: 'live', startedAt, completedAt: '2026-12-08T13:10:00.000Z' },
    { dispatchId: 'exited', cli: 'claude', role: 'implementer', state: 'running', liveness: 'exited', startedAt },
    { dispatchId: 'working', cli: 'claude', role: 'lead', state: 'running', liveness: 'live', startedAt, lastProgressAt: now },
  ])];
  const out = shapeLiveTasks({ files, apiData: null, win: 'today', pjv: '', now });
  assert.deepEqual(out.idleWorkers.map((w) => w.id), ['working']);
});

test('shapeLiveTasks ages a live worker from its last Orca progress and the panel raises the alarm at 15m', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [runningItem('LBF-51', [
    { dispatchId: 'quiet', cli: 'claude', role: 'lead', state: 'running', liveness: 'live', startedAt: '2026-12-08T12:00:00.000Z', lastProgressAt: now - 20 * 60_000 },
    { dispatchId: 'busy', cli: 'claude', role: 'implementer', state: 'running', liveness: 'live', startedAt: '2026-12-08T12:00:00.000Z', lastProgressAt: now },
  ])];
  const out = shapeLiveTasks({ files, apiData: null, win: 'today', pjv: '', now });
  assert.deepEqual(out.idleWorkers.map((w) => [w.id, w.idleMin]), [['quiet', 20], ['busy', 0]]);
  const html = idleWorkersPanel(out.idleWorkers, { queue: [], lens: '' });
  const rows = String(html).split('class="idl"').slice(1);
  assert.match(rows[0], /▲ 20m/);
  assert.doesNotMatch(rows[1], /▲/);
});
