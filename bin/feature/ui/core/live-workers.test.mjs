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
          { dispatchId: 'd-live', cli: 'claude', role: 'lead', state: 'ready', liveness: 'live', modelShort: 'opus', startedAt: '2026-12-08T13:00:00.000Z', lastProgressAt: now },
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
  assert.equal(agyLive?.ended.length, 1);
  assert.equal(agyLive?.failed.length, 1);

  assert.ok(out.ganttSessions.some((s) => s.id === 'd-live' && s.item === 'LBF-10'));
  assert.ok(out.ganttSessions.some((s) => s.id === 'd-silent' && s.state === 'ended'));
  assert.ok(out.ganttSessions.some((s) => s.id === 'd-stopped' && s.state === 'failed'));
  assert.equal(out.idleWorkers.length, 2);
});

test('shapeLiveWorkers draws one lane per item with the lead on top, folds all-ended items, and gives ended sessions no tail', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  /** @param {number} n @param {string} title @param {Array<Record<string, any>>} leads */
  const mk = (n, title, leads) => ({ p: `work/demo/backlog/lbf-${n}.md`, dir: 'work/demo/backlog', key: `LBF-${n}`, title, state: 'running', status: 'running', workers: { leads } });
  const files = [
    mk(154, 'header + sidebar', [
      { dispatchId: 'lead-154', cli: 'claude', role: 'lead', state: 'ready', liveness: 'live', startedAt: '2026-12-08T12:00:00.000Z', lastProgressAt: now },
    ]),
    mk(155, 'quiet lead', [
      { dispatchId: 'lead-155', cli: 'claude', role: 'lead', state: 'ready', liveness: 'idle', startedAt: '2026-12-08T12:30:00.000Z', completedAt: '2026-12-08T13:30:00.000Z' },
    ]),
  ];
  const apiData = {
    win: /** @type {const} */ ('today'),
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: '2026-12-08T12:00:00.000Z', project: 'demo', item: 'lbf-154', key: 'LBF-154', role: 'lead', cli: 'claude', via: 'orca', dispatchId: 'lead-154', doneAt: null, childSession: 'ses-lead' },
      { t: '2026-12-08T11:00:00.000Z', project: 'demo', item: 'lbf-154', key: 'LBF-154', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 'r-1', doneAt: '2026-12-08T11:05:00.000Z', childSession: 'ses-r1' },
      { t: '2026-12-08T11:10:00.000Z', project: 'demo', item: 'lbf-154', key: 'LBF-154', role: 'reviewer', cli: 'claude', via: 'orca', dispatchId: 'r-2', doneAt: '2026-12-08T11:14:00.000Z', childSession: '' },
      { t: '2026-12-08T10:00:00.000Z', project: 'demo', item: 'lbf-9', key: 'LBF-9', role: 'lead', cli: 'claude', via: 'orca', dispatchId: 'lead-9', doneAt: '2026-12-08T10:30:00.000Z', childSession: '' },
      { t: '2026-12-08T10:10:00.000Z', project: 'demo', item: 'lbf-9', key: 'LBF-9', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 'i-9', doneAt: '2026-12-08T10:20:00.000Z', childSession: '' },
    ],
    contextFill: [
      { session: 'ses-lead', cli: /** @type {const} */ ('claude'), tokens: 409000, compactions: 0 },
      { session: 'ses-r1', cli: /** @type {const} */ ('agy'), tokens: 50000, compactions: 2 },
    ],
  };

  const out = shapeLiveWorkers({ files, apiData, win: 'today', pjv: '', now });
  assert.deepEqual(out.ganttLanes.map((l) => l.item), ['LBF-154', 'LBF-155']);
  assert.deepEqual(out.finishedLanes.map((l) => l.item), ['LBF-9']);

  const lane = out.ganttLanes[0];
  assert.equal(lane.itemTitle, 'header + sidebar');
  assert.deepEqual(lane.lead.map((s) => s.id), ['lead-154']);
  assert.deepEqual(lane.units.map((s) => s.id), ['r-1', 'r-2']);
  assert.deepEqual(lane.lead[0].fill, { tokens: 409000, compactions: 0 });
  assert.deepEqual(lane.units[0].fill, { tokens: 50000, compactions: 2 });
  assert.equal(lane.units[1].fill, null);

  assert.equal(lane.lead[0].endMinAgo, 0, 'running session reaches now');
  for (const ended of [...lane.units, ...out.finishedLanes[0].lead, ...out.finishedLanes[0].units]) {
    assert.ok(ended.endMinAgo > 0, `${ended.id} stops at its own end, no tail to now`);
    assert.equal(ended.quiet, false);
  }

  const quiet = out.ganttLanes[1].lead[0];
  assert.equal(quiet.state, 'idle');
  assert.equal(quiet.idleMin, 30);
  assert.equal(quiet.quiet, true);
  assert.equal(quiet.endMinAgo, 0, 'an idle session is not ended: its bar reaches now');
  assert.equal(lane.lead[0].quiet, false);
});

test('shapeLiveWorkers idle workers list worker sessions only: no item fallback row, no ended sessions', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [
    { p: 'work/demo/backlog/lbf-1.md', dir: 'work/demo/backlog', key: 'LBF-1', title: 'No workers', state: 'running', status: 'running', idle: 3, workers: { leads: [] } },
    {
      p: 'work/demo/backlog/lbf-2.md', dir: 'work/demo/backlog', key: 'LBF-2', title: 'Has workers', state: 'running', status: 'running', idle: 5,
      workers: {
        leads: [
          { dispatchId: 'quiet', cli: 'claude', role: 'lead', liveness: 'idle', startedAt: '2026-12-08T12:00:00.000Z', completedAt: '2026-12-08T13:00:00.000Z' },
          { dispatchId: 'gone', cli: 'claude', role: 'implementer', liveness: 'exited', state: 'succeeded', startedAt: '2026-12-08T10:00:00.000Z', completedAt: '2026-12-08T10:30:00.000Z' },
        ],
      },
    },
  ];
  const out = shapeLiveWorkers({ files, apiData: null, win: 'today', pjv: '', now });
  assert.deepEqual(out.idleWorkers.map((w) => w.id), ['quiet']);
  assert.ok(out.idleWorkers.every((w) => w.role !== 'item'));
  assert.equal(out.counts.idle15, 1);
});

test('shapeLiveWorkers silent exits carry the item title', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [{ p: 'work/demo/backlog/lbf-9.md', dir: 'work/demo/backlog', key: 'LBF-9', title: 'Nine', state: 'running', status: 'running', workers: { leads: [] } }];
  const apiData = {
    win: /** @type {const} */ ('today'),
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: '2026-12-08T11:00:00.000Z', project: 'demo', item: 'lbf-9', key: 'LBF-9', role: 'implementer', cli: 'agy', via: 'orca', dispatchId: 's-1', doneAt: null, orcaState: 'succeeded', lastSign: 'commit: wip' },
      { t: '2026-12-08T11:30:00.000Z', project: 'demo', item: 'lbf-404', key: 'LBF-404', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 's-2', doneAt: null, orcaState: 'succeeded', lastSign: 'dispatch' },
      { t: '2026-12-08T11:40:00.000Z', project: 'demo', item: 'lbf-9-nine-long-slug', key: 'lbf-9-nine-long-slug', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 's-3', doneAt: null, orcaState: 'succeeded', lastSign: 'dispatch' },
      { t: '2026-12-08T11:45:00.000Z', project: 'demo', item: 'lbf-77-gone-item', key: 'lbf-77-gone-item', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 's-4', doneAt: null, orcaState: 'succeeded', lastSign: 'dispatch' },
    ],
  };
  const out = shapeLiveWorkers({ files, apiData, win: 'today', pjv: '', now });
  assert.equal(out.silentExits.find((e) => e.id === 's-1')?.title, 'Nine');
  assert.equal(out.silentExits.find((e) => e.id === 's-2')?.title, '');
  const byId = (/** @type {string} */ id) => out.silentExits.find((e) => e.id === id);
  assert.deepEqual([byId('s-3')?.item, byId('s-3')?.title], ['LBF-9', 'Nine'], 'an item id splits into its key and the file title');
  assert.deepEqual([byId('s-4')?.item, byId('s-4')?.title], ['LBF-77', 'gone item'], 'with no file the slug becomes the title');
});

test('shapeLiveWorkers puts the lead and the units of a keyless item in one lane with the file title', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [{
    p: 'work/demo/backlog/cds-3710-ab-harness.md', dir: 'work/demo/backlog', key: '', title: 'AB harness', state: 'running', status: 'running',
    workers: { leads: [{ dispatchId: 'lead-k', cli: 'claude', role: 'lead', liveness: 'live', startedAt: '2026-12-08T13:00:00.000Z' }] },
  }];
  const apiData = {
    win: /** @type {const} */ ('today'),
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { t: '2026-12-08T13:10:00.000Z', project: 'demo', item: 'cds-3710-ab-harness', key: 'cds-3710-ab-harness', role: 'reviewer', cli: 'agy', via: 'orca', dispatchId: 'r-k', doneAt: '2026-12-08T13:20:00.000Z' },
    ],
  };
  const out = shapeLiveWorkers({ files, apiData, win: 'today', pjv: '', now });
  assert.equal(out.ganttLanes.length, 1);
  assert.equal(out.ganttLanes[0].item, 'CDS-3710');
  assert.equal(out.ganttLanes[0].itemTitle, 'AB harness');
  assert.deepEqual([out.ganttLanes[0].lead.length, out.ganttLanes[0].units.length], [1, 1]);
});

test('shapeLiveWorkers draws one bar per subagent child id, and names why a running row shows no context', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [{ p: 'work/demo/backlog/lbf-20.md', dir: 'work/demo/backlog', key: 'LBF-20', title: 'Context', state: 'running', status: 'running', workers: { leads: [] } }];
  const base = { project: 'demo', item: 'lbf-20', key: 'LBF-20', cli: 'claude', doneAt: null, lastSign: 'dispatch' };
  const apiData = {
    win: /** @type {const} */ ('today'),
    now,
    idleMs: 15 * 60_000,
    dispatches: [
      { ...base, t: '2026-12-08T13:30:00.000Z', role: 'implementer', via: 'subagent', session: 'sid-parent', dispatchId: '', childSession: 'sub-one' },
      { ...base, t: '2026-12-08T13:30:01.000Z', role: 'implementer', via: 'subagent', session: 'sid-parent', dispatchId: '', childSession: 'sub-one' },
      { ...base, t: '2026-12-08T13:40:00.000Z', role: 'reviewer', via: 'subagent', session: 'sid-parent', dispatchId: '', childSession: 'sub-two' },
      { ...base, t: '2026-12-08T13:45:00.000Z', role: 'researcher', via: 'subagent', session: 'sid-parent', dispatchId: '', childSession: 'sub-gone' },
      { ...base, t: '2026-12-08T13:50:00.000Z', role: 'implementer', via: 'orca', session: 'sid-lead', dispatchId: 'd-orca', childSession: '' },
      { ...base, t: '2026-12-08T13:10:00.000Z', role: 'researcher', via: 'subagent', session: 'sid-parent', dispatchId: '', childSession: 'sub-resumed', doneAt: '2026-12-08T13:12:00.000Z' },
      { ...base, t: '2026-12-08T13:55:00.000Z', role: 'researcher', via: 'subagent', session: 'sid-parent', dispatchId: '', childSession: 'sub-resumed' },
    ],
    contextFill: [
      { session: 'sub-one', cli: /** @type {const} */ ('claude'), tokens: 31000, compactions: 0 },
      { session: 'sub-two', cli: /** @type {const} */ ('claude'), tokens: 52000, compactions: 1 },
    ],
  };
  const out = shapeLiveWorkers({ files, apiData, win: 'today', pjv: '', now });
  const units = out.ganttLanes[0].units;
  assert.deepEqual(units.map((s) => s.id).sort(), ['d-orca', 'sub-gone', 'sub-one', 'sub-resumed', 'sub-two']);
  /** @param {string} id */
  const by = (id) => units.find((s) => s.id === id);
  assert.deepEqual(by('sub-one')?.fill, { tokens: 31000, compactions: 0 });
  assert.deepEqual(by('sub-two')?.fill, { tokens: 52000, compactions: 1 });
  assert.equal(by('sub-resumed')?.state, 'live', 'a subagent resumed after its first finish draws as running');
  assert.equal(by('sub-one')?.noFill, '');
  assert.match(by('sub-gone')?.noFill || '', /transcript/);
  assert.match(by('d-orca')?.noFill || '', /Orca exposes no session id while the worker runs/);
});

test('shapeLiveWorkers: a finished worker with its terminal still open is ended in the Gantt and absent from the idle panel', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [{
    p: 'work/demo/backlog/lbf-60.md', dir: 'work/demo/backlog', key: 'LBF-60', title: 'Finished', state: 'running', status: 'running',
    workers: {
      leads: [
        { dispatchId: 'done-open', cli: 'claude', role: 'researcher', state: 'succeeded', liveness: 'live', startedAt: '2026-12-08T13:00:00.000Z', completedAt: '2026-12-08T13:10:00.000Z' },
        { dispatchId: 'working', cli: 'claude', role: 'lead', state: 'running', liveness: 'live', startedAt: '2026-12-08T13:00:00.000Z', lastProgressAt: now - 20 * 60_000 },
      ],
    },
  }];
  const out = shapeLiveWorkers({ files, apiData: null, win: 'today', pjv: '', now });
  assert.equal(out.ganttSessions.find((s) => s.id === 'done-open')?.state, 'ended');
  assert.deepEqual(out.idleWorkers.map((w) => [w.id, w.idleMin]), [['working', 20]]);
});

test('shapeLiveWorkers: a live lead waiting at its prompt since its last Orca progress 16m ago counts toward idle 15+', () => {
  const now = Date.parse('2026-12-08T14:00:00.000Z');
  const files = [{
    p: 'work/demo/backlog/lbf-61.md', dir: 'work/demo/backlog', key: 'LBF-61', title: 'Waiting', state: 'running', status: 'running',
    workers: {
      leads: [
        { dispatchId: 'waiting', cli: 'claude', role: 'lead', state: 'running', liveness: 'live', startedAt: '2026-12-08T13:00:00.000Z', lastProgressAt: now - 16 * 60_000 },
        { dispatchId: 'busy', cli: 'claude', role: 'implementer', state: 'running', liveness: 'live', startedAt: '2026-12-08T13:00:00.000Z', lastProgressAt: now },
      ],
    },
  }];
  const out = shapeLiveWorkers({ files, apiData: null, win: 'today', pjv: '', now });
  assert.deepEqual(out.idleWorkers.map((w) => [w.id, w.idleMin]), [['waiting', 16], ['busy', 0]]);
  assert.equal(out.counts.idle15, 1);
});
