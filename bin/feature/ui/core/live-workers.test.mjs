import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveWorkers } from './live-workers.mjs';

test('shapeLiveWorkers computes KPIs, Gantt sessions, CLI liveness, silent exits, and idle workers', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [
    {
      p: 'work/demo/backlog/lbf-10.md',
      dir: 'work/demo/backlog',
      key: 'LBF-10',
      title: 'Worker screen',
      state: 'running',
      status: 'running',
      idle: 20,
      workers: {
        leads: [
          { dispatchId: 'd-live', cli: 'claude', role: 'lead', state: 'ready', liveness: 'live', modelShort: 'opus', startedAt: '2026-12-08T13:00:00.000Z' },
          { dispatchId: 'd-idle', cli: 'opencode', role: 'implementer', liveness: 'idle', startedAt: '2026-12-08T12:30:00.000Z', completedAt: '2026-12-08T13:35:00.000Z' },
        ],
      },
    },
  ];
  const apiData = {
    win: /** @type {const} */ ('today'),
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: '2026-12-08T13:00:00.000Z', project: 'demo', item: 'lbf-10', key: 'LBF-10', role: 'lead', cli: 'claude', via: 'orca', dispatchId: 'd-live', doneAt: null, lastSign: 'commit: a1' },
      { t: '2026-12-08T11:00:00.000Z', project: 'demo', item: 'lbf-9', key: 'LBF-9', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 'd-silent', doneAt: null, orcaState: 'succeeded', lastSign: 'commit: wip' },
      { t: '2026-12-08T11:10:00.000Z', project: 'demo', item: 'lbf-9', key: 'LBF-9', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 'd-stopped', doneAt: null, orcaState: 'stopped', lastSign: 'dispatch' },
      { t: '2026-12-08T11:20:00.000Z', project: 'demo', item: 'lbf-9', key: 'LBF-9', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'd-failed', doneAt: null, orcaState: 'failed', lastSign: 'dispatch' },
      { t: '2026-12-08T10:00:00.000Z', project: 'demo', item: 'lbf-8', key: 'LBF-8', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'd-done', doneAt: '2026-12-08T10:12:00.000Z', lastSign: 'review: APPROVE' },
      { t: '2026-12-07T10:00:00.000Z', project: 'demo', item: 'lbf-7', key: 'LBF-7', role: 'implementer', cli: 'agy', via: 'subagent', dispatchId: 'd-prev-silent', doneAt: null, lastSign: 'dispatch' },
    ],
  };

  const out = shapeLiveWorkers({ files, apiData, win: 'today', pjv: '', now });
  assert.equal(out.counts.alive, 1);
  assert.equal(out.counts.started, 5);
  assert.equal(out.counts.prevStarted, 1);
  assert.equal(out.counts.silentExits, 3);
  assert.equal(out.counts.prevSilentExits, 0);
  assert.equal(out.counts.idle15, 1);

  assert.equal(out.silentExits.length, 3);
  assert.ok(out.silentExits.some((e) => e.id === 'd-silent' && e.cli === 'agy' && e.lastSign === 'commit: wip'));

  const claudeLive = out.livenessByCli.find((c) => c.cli === 'claude');
  assert.equal(claudeLive?.alive.length, 1);
  assert.equal(claudeLive?.failed.length, 1);
  assert.equal(claudeLive?.ended.length, 0);
  const opencodeLive = out.livenessByCli.find((c) => c.cli === 'opencode');
  assert.equal(opencodeLive?.idle.length, 1);
  const agyLive = out.livenessByCli.find((c) => c.cli === 'agy');
  assert.equal(agyLive?.ended.length, 2);
  assert.equal(agyLive?.failed.length, 1);

  assert.ok(out.ganttSessions.some((s) => s.id === 'd-live' && s.item === 'LBF-10'));
  assert.ok(out.ganttSessions.some((s) => s.id === 'd-silent' && s.state === 'ended'));
  assert.ok(out.ganttSessions.some((s) => s.id === 'd-stopped' && s.state === 'failed'));
  assert.equal(out.idleWorkers.length, 2);
});
