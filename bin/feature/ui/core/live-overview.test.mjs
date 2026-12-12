import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../../../infra/time.mjs';
import { shapeLiveOverview } from './live-overview.mjs';

const DAY_MS = 86_400_000;

test('shapeLiveOverview builds needs-you queue, since-last-visit deltas, river lanes, and 7 area rows with real cost', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const lastVisitMs = now - 30 * 60_000;
  const files = [
    {
      p: 'work/demo/backlog/lbf-10.md',
      dir: 'work/demo/backlog',
      key: 'LBF-10',
      title: 'Fix bug',
      status: 'review',
      state: 'in review',
      pr: 901,
      ci: { state: 'green' },
      workers: { leads: [] },
    },
    {
      p: 'work/demo/backlog/lbf-11.md',
      dir: 'work/demo/backlog',
      key: 'LBF-11',
      title: 'Active task',
      status: 'running',
      state: 'running',
      workers: { leads: [{ dispatchId: 'd-1', cli: 'claude', role: 'implementer', liveness: 'dead', startedAt: new Date(now - 3600_000).toISOString() }] },
    },
  ];
  const freshness = {
    snapshot: { lastAt: null, periodMs: DAY_MS, running: false },
    curate: { lastAt: now - 1000, periodMs: DAY_MS, running: false },
  };
  const overviewData = {
    win: 'today',
    now,
    byItem: {},
    merges: [{ project: 'demo', item: 'lbf-9', key: 'LBF-9', title: 'PR 900 merged', pr: 900, t: new Date(now - 10 * 60_000).toISOString(), detail: 'PR 900 merged', cli: 'claude' }],
    dispatches: [
      { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', item: 'lbf-10', key: 'LBF-10', role: 'implementer', cli: 'agy', session: 's-agy', actor: '', detail: '', via: 'orca', dispatchId: 'd-2', doneAt: null, orcaState: 'failed', lastSign: 'dispatch' },
    ],
    idleMs: 10 * 60_000,
    ledgerRows: [
      { t: new Date(now - 25 * 60_000).toISOString(), project: 'demo', cli: 'claude', session: 's-c1', role: 'lead', action: 'dispatch', item: 'lbf-10', detail: 'lead', isMerge: false },
      { t: new Date(now - 10 * 60_000).toISOString(), project: 'demo', cli: 'opencode', session: 's-o1', role: 'dispatcher', action: 'merge', item: 'lbf-9', detail: 'PR 900 merged', isMerge: true },
    ],
    guardSignals: [
      { date: today(new Date(now)), project: 'demo', guard: 'g1', kind: 'error', cli: 'claude', effect: '', detail: 'boom' },
    ],
    orcaErrors: [
      { ts: new Date(now - 5 * 60_000).toISOString(), project: 'demo', item: 'lbf-10', cli: 'agy', role: 'implementer', class: 'process_exited', error: 'exit 1' },
    ],
    curateRuns: [
      { run: 'r-1', project: 'demo', state: 'ready', step: 'write', class: '', costUsd: 0.35, durationMs: 10_000, at: now - 15 * 60_000 },
    ],
  };
  const costData = {
    now,
    missing: [],
    rows: [
      { cli: 'claude', item: 'lbf-10', role: 'lead', session: 's-c1', running: true, usd: 1.25, tokens: { in: 500, out: 200, cacheRead: 300, cacheWrite: 0, total: 1000 }, startedMs: now - 10 * 60_000, updatedMs: now - 5 * 60_000 },
    ],
  };
  const questions = [{ proj: 'demo', item: 'lbf-10', key: 'LBF-10', title: 'Fix bug', n: 1, at: new Date(now - 5 * 60_000).toISOString(), text: 'Ship now?', opts: [{ key: 'a', text: 'yes' }], rec: 'a. yes', recLetter: 'a' }];

  const out = shapeLiveOverview({
    files,
    freshness,
    dirty: 2,
    ahead: 3,
    overviewData,
    costData,
    questions,
    win: 'today',
    lastVisitMs,
    now,
  });

  assert.ok(out.needs.some((n) => n.kind === 'Background run' && n.lv === 'act'));
  assert.ok(out.needs.some((n) => n.kind === 'Worker dead' && n.lv === 'act'));
  assert.ok(out.needs.some((n) => n.kind === 'PR approval' && n.lv === 'watch'));
  assert.ok(out.needs.some((n) => n.kind === 'Open question' && n.lv === 'watch'));
  assert.equal(out.since.counts.merged, 1);
  assert.equal(out.since.counts.silent, 1);
  assert.equal(out.since.counts.err, 1);
  assert.equal(out.since.counts.q, 1);
  assert.ok(out.needs.some((n) => n.kind === 'Open question' && n.msg === 'lbf-10: Ship now?'));
  assert.equal(out.river.lanes.length, 3);
  assert.equal(out.areas.length, 7);
  const costArea = out.areas.find((a) => a.id === 'cost');
  assert.equal(costArea?.cur, 1.25);
  assert.equal(costArea?.fmt, 'usd');
});

test('shapeLiveOverview passes 2w and 1m windows to cost aggregation for daily series and total', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const costData = {
    now,
    missing: [],
    rows: [
      { cli: 'claude', item: 'lbf-1', role: 'lead', session: 's1', running: false, usd: 2.5, tokens: { in: 100, out: 50, cacheRead: 0, cacheWrite: 0, total: 150 }, startedMs: now - 10 * DAY_MS, updatedMs: now - 10 * DAY_MS },
      { cli: 'claude', item: 'lbf-2', role: 'lead', session: 's2', running: false, usd: 1.5, tokens: { in: 100, out: 50, cacheRead: 0, cacheWrite: 0, total: 150 }, startedMs: now - 20 * DAY_MS, updatedMs: now - 20 * DAY_MS },
    ],
  };

  const out2w = shapeLiveOverview({ costData, win: '2w', now });
  const cost2w = out2w.areas.find((a) => a.id === 'cost');
  assert.equal(cost2w?.cur, 4);
  assert.equal(cost2w?.sparkVals.length, 14);
  assert.equal(cost2w?.sparkVals[3], 2.5);

  const out1m = shapeLiveOverview({ costData, win: '1m', now });
  const cost1m = out1m.areas.find((a) => a.id === 'cost');
  assert.equal(cost1m?.cur, 4);
  assert.equal(cost1m?.sparkVals.length, 30);
  assert.equal(cost1m?.sparkVals[9], 1.5);
  assert.equal(cost1m?.sparkVals[19], 2.5);
});

test('shapeLiveOverview windows guard signal errors to the selected window in local date basis', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const overviewData = {
    now,
    guardSignals: [
      { date: today(new Date(now)), project: 'demo', guard: 'g0', kind: 'error', cli: 'claude', effect: '', detail: 'today' },
      { date: today(new Date(now - 5 * DAY_MS)), project: 'demo', guard: 'g1', kind: 'error', cli: 'claude', effect: '', detail: '5d' },
      { date: today(new Date(now - 20 * DAY_MS)), project: 'demo', guard: 'g2', kind: 'error', cli: 'claude', effect: '', detail: '20d' },
      { date: today(new Date(now - 40 * DAY_MS)), project: 'demo', guard: 'g3', kind: 'error', cli: 'claude', effect: '', detail: '40d' },
    ],
  };

  const rToday = shapeLiveOverview({ overviewData, win: 'today', now }).areas.find((a) => a.id === 'rules');
  assert.equal(rToday?.cur, 1);
  assert.equal(rToday?.worst, '1 guard error');
  assert.equal(rToday?.st, 'watch');

  const r7d = shapeLiveOverview({ overviewData, win: '7d', now }).areas.find((a) => a.id === 'rules');
  assert.equal(r7d?.cur, 2);
  assert.equal(r7d?.worst, '2 guard errors');

  const r2w = shapeLiveOverview({ overviewData, win: '2w', now }).areas.find((a) => a.id === 'rules');
  assert.equal(r2w?.cur, 2);
  assert.equal(r2w?.worst, '2 guard errors');

  const r1m = shapeLiveOverview({ overviewData, win: '1m', now }).areas.find((a) => a.id === 'rules');
  assert.equal(r1m?.cur, 3);
  assert.equal(r1m?.worst, '3 guard errors');

  const onlyOld = {
    now,
    guardSignals: [
      { date: today(new Date(now - 10 * DAY_MS)), project: 'demo', guard: 'g-old', kind: 'error', cli: 'claude', effect: '', detail: 'old' },
    ],
  };
  const rNone = shapeLiveOverview({ overviewData: onlyOld, win: 'today', now }).areas.find((a) => a.id === 'rules');
  assert.equal(rNone?.cur, 0);
  assert.equal(rNone?.st, 'ok');
  assert.equal(rNone?.worst, 'none in window');
});

test('shapeLiveOverview restricts stuck/dead worker detection to running items, ignoring in-review items', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const reviewOnlyFiles = [
    {
      p: 'work/demo/backlog/lbf-20.md',
      dir: 'work/demo/backlog',
      key: 'LBF-20',
      title: 'Waiting PR',
      status: 'review',
      state: 'in review',
      pr: 910,
      ci: { state: 'green' },
      workers: {
        leads: [
          { dispatchId: 'd-rev-dead', cli: 'claude', role: 'lead', liveness: 'dead', startedAt: new Date(now - 3600_000).toISOString() },
          { dispatchId: 'd-rev-idle', cli: 'agy', role: 'implementer', liveness: 'idle', startedAt: new Date(now - 30 * 60_000).toISOString(), lastActivityAt: new Date(now - 25 * 60_000).toISOString() },
        ],
      },
    },
  ];

  const outReview = shapeLiveOverview({ files: reviewOnlyFiles, win: 'today', now });
  assert.equal(outReview.needs.some((n) => n.kind === 'Worker dead' || n.kind === 'Worker stuck'), false);
  const workersReview = outReview.areas.find((a) => a.id === 'workers');
  assert.equal(workersReview?.st, 'ok');
  assert.equal(workersReview?.worst, 'all healthy');

  const runningFiles = [
    {
      ...reviewOnlyFiles[0],
      status: 'running',
      state: 'running',
    },
  ];
  const outRunning = shapeLiveOverview({ files: runningFiles, win: 'today', now });
  assert.ok(outRunning.needs.some((n) => n.kind === 'Worker dead' && n.lv === 'act'));
  const workersRunning = outRunning.areas.find((a) => a.id === 'workers');
  assert.equal(workersRunning?.st, 'act');
});

test('shapeLiveOverview windows Reliability worst line to errors inside the selected window', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const overviewData = {
    now,
    orcaErrors: [
      { ts: new Date(now - 10 * DAY_MS).toISOString(), project: 'demo', item: 'lbf-1', cli: 'agy', role: 'implementer', class: 'timeout', error: 'stale 10d error' },
    ],
  };

  const relToday = shapeLiveOverview({ overviewData, win: 'today', now }).areas.find((a) => a.id === 'reliability');
  assert.equal(relToday?.cur, 0);
  assert.equal(relToday?.st, 'ok');
  assert.equal(relToday?.worst, 'no errors in window');

  const rel2w = shapeLiveOverview({ overviewData, win: '2w', now }).areas.find((a) => a.id === 'reliability');
  assert.equal(rel2w?.cur, 1);
  assert.equal(rel2w?.st, 'act');
  assert.equal(rel2w?.worst, 'timeout: stale 10d error');
});

test('shapeLiveOverview counts silent exits only for unfinished dispatches in failed or stopped orcaState', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const lastVisitMs = now - 30 * 60_000;
  const idleMs = 10 * 60_000;
  const overviewData = {
    now,
    idleMs,
    dispatches: [
      { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'agy', session: 's-run', dispatchId: 'd-run', doneAt: null, orcaState: 'running' },
      { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'agy', session: 's-empty', dispatchId: 'd-empty', doneAt: null, orcaState: '' },
      { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'agy', session: 's-fail', dispatchId: 'd-fail', doneAt: null, orcaState: 'failed' },
      { t: new Date(now - 25 * 60_000).toISOString(), project: 'demo', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'claude', session: 's-stop', dispatchId: 'd-stop', doneAt: null, orcaState: 'stopped' },
      { t: new Date(now - 50 * 60_000).toISOString(), project: 'demo', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'claude', session: 's-old', dispatchId: 'd-old', doneAt: null, orcaState: 'failed' },
      { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', item: 'lbf-1', key: 'LBF-1', role: 'implementer', cli: 'claude', session: 's-done', dispatchId: 'd-done', doneAt: new Date(now - 5 * 60_000).toISOString(), orcaState: 'failed' },
    ],
  };

  const out = shapeLiveOverview({ overviewData, win: 'today', lastVisitMs, now });
  assert.equal(out.since.counts.silent, 2);
});

test('shapeLiveOverview raises no Worker stuck for a finished worker and keeps Worker dead for a dead unfinished one', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  const startedAt = new Date(now - 3600_000).toISOString();
  const files = [{
    p: 'work/demo/backlog/lbf-70.md', dir: 'work/demo/backlog', key: 'LBF-70', title: 'Mixed', status: 'running', state: 'running',
    workers: {
      leads: [
        { dispatchId: 'd-finished', cli: 'claude', role: 'researcher', state: 'succeeded', liveness: 'exited', startedAt, completedAt: new Date(now - 40 * 60_000).toISOString() },
        { dispatchId: 'd-dead', cli: 'claude', role: 'implementer', state: 'running', liveness: 'dead', startedAt },
      ],
    },
  }];
  const out = shapeLiveOverview({ files, win: 'today', now });
  assert.equal(out.needs.some((n) => n.kind === 'Worker stuck'), false);
  assert.ok(out.needs.some((n) => n.kind === 'Worker dead' && n.msg.startsWith('d-dead')));
});

test('shapeLiveOverview raises Worker stuck for a running item with no worker only from its idle tier', () => {
  const now = new Date().setHours(14, 0, 0, 0);
  /** @param {number} n @param {number} idle @param {string} idleTier */
  const mk = (n, idle, idleTier) => ({ p: `work/demo/backlog/lbf-${n}.md`, dir: 'work/demo/backlog', key: `LBF-${n}`, title: `Item ${n}`, status: 'running', state: 'running', idle, idleTier });
  const stuck = (/** @type {any[]} */ files) => shapeLiveOverview({ files, win: 'today', now }).needs.filter((n) => n.kind === 'Worker stuck').map((n) => n.msg);
  assert.deepEqual(stuck([mk(80, 1, '')]), []);
  assert.deepEqual(stuck([mk(81, 7, 'amber')]), ['LBF-81 (? item) idle on LBF-81']);
});
