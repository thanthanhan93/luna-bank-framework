import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveOverview } from './live-overview.mjs';

test('shapeLiveOverview builds needs-you queue, since-last-visit deltas, river lanes, and 7 area rows with real cost', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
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
      workers: { leads: [{ dispatchId: 'd-1', cli: 'claude', role: 'implementer', liveness: 'dead', startedAt: new Date(now - 3600_000).toISOString() }] },
    },
  ];
  const freshness = {
    snapshot: { lastAt: null, periodMs: 86400_000, running: false },
    curate: { lastAt: now - 1000, periodMs: 86400_000, running: false },
  };
  const overviewData = {
    win: 'today',
    now,
    byItem: {},
    merges: [{ project: 'demo', item: 'lbf-9', key: 'LBF-9', title: 'PR 900 merged', pr: 900, t: new Date(now - 10 * 60_000).toISOString(), detail: 'PR 900 merged', cli: 'claude' }],
    dispatches: [
      { t: new Date(now - 20 * 60_000).toISOString(), project: 'demo', item: 'lbf-10', key: 'LBF-10', role: 'implementer', cli: 'agy', session: 's-agy', actor: '', detail: '', via: 'orca', dispatchId: 'd-2', doneAt: null, lastSign: 'dispatch' },
    ],
    idleMs: 10 * 60_000,
    ledgerRows: [
      { t: new Date(now - 25 * 60_000).toISOString(), project: 'demo', cli: 'claude', session: 's-c1', role: 'lead', action: 'dispatch', item: 'lbf-10', detail: 'lead', isMerge: false },
      { t: new Date(now - 10 * 60_000).toISOString(), project: 'demo', cli: 'opencode', session: 's-o1', role: 'dispatcher', action: 'merge', item: 'lbf-9', detail: 'PR 900 merged', isMerge: true },
    ],
    guardSignals: [
      { date: '2026-12-08', project: 'demo', guard: 'g1', kind: 'error', cli: 'claude', effect: '', detail: 'boom' },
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
      { cli: 'claude', item: 'lbf-10', role: 'lead', session: 's-c1', running: true, usd: 1.25, tokens: 1000, inTok: 500, outTok: 200, cacheReadTok: 300, ts: now - 5 * 60_000 },
    ],
  };
  const questions = [{ proj: 'demo', item: 'LBF-10', q: 'Ship now?' }];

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
  assert.equal(out.river.lanes.length, 3);
  assert.equal(out.areas.length, 7);
  const costArea = out.areas.find((a) => a.id === 'cost');
  assert.equal(costArea?.cur, 1.25);
  assert.equal(costArea?.fmt, 'usd');
});
