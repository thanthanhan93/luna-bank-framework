import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveOrcaErrors, shapeAuditOrcaErrors, ORCA_ERROR_CLASSES } from './orca-errors.mjs';

const NOW = Date.parse('2026-12-07T15:00:00.000Z');
const H = 3600_000;
const D = 86400_000;

const samplePayload = () => ({
  rows: [
    { dispatch: 'ctx_1', project: 'p1', item: 'LBF-1', cli: 'claude', role: 'implementer', state: 'failed', stage: 'terminal_create', class: 'terminal_create', error: 'spawn failed', ts: new Date(NOW - 2 * H).toISOString(), week: '2026-W50' },
    { dispatch: 'ctx_2', project: 'p1', item: 'LBF-2', cli: 'opencode', role: 'reviewer', state: 'failed', stage: 'agent_readiness', class: 'agent_readiness', error: 'ready timeout', ts: new Date(NOW - 1 * H).toISOString(), week: '2026-W50' },
    { dispatch: 'ctx_3', project: 'p1', item: 'LBF-3', cli: 'agy', role: 'implementer', state: 'abandoned', stage: '', class: 'abandoned', error: '', ts: new Date(NOW - 3 * D).toISOString(), week: '2026-W49' },
    { dispatch: 'ctx_4', project: 'p1', item: 'LBF-4', cli: 'claude', role: 'lead', state: 'stopped', stage: 'process_exited', class: 'process_exited', error: 'exit 1', ts: new Date(NOW - 10 * D).toISOString(), week: '2026-W48' },
    { dispatch: 'ctx_5', project: 'p1', item: 'LBF-5', cli: 'claude', role: 'lead', state: 'failed', stage: 'terminal_missing', class: 'terminal_missing', error: 'gone', ts: new Date(NOW - 20 * D).toISOString(), week: '2026-W47' },
  ],
  byClass: { terminal_create: 1, agent_readiness: 1, abandoned: 1, process_exited: 1, terminal_missing: 1 },
  total: 5,
});

test('shapeLiveOrcaErrors filters by window, counts per class, and orders messages newest-first', () => {
  const today = shapeLiveOrcaErrors(samplePayload(), 'today', NOW);
  assert.equal(today.total, 2);
  assert.equal(today.byClass.terminal_create, 1);
  assert.equal(today.byClass.agent_readiness, 1);
  assert.equal(today.byClass.abandoned, 0);
  assert.deepEqual(today.messages.map((m) => m.dispatch), ['ctx_2', 'ctx_1']);

  const w7 = shapeLiveOrcaErrors(samplePayload(), '7d', NOW);
  assert.equal(w7.total, 3);
  assert.equal(w7.byClass.abandoned, 1);

  const w2 = shapeLiveOrcaErrors(samplePayload(), '2w', NOW);
  assert.equal(w2.total, 4);

  const w1m = shapeLiveOrcaErrors(samplePayload(), '1m', NOW);
  assert.equal(w1m.total, 5);
  assert.deepEqual(Object.keys(w1m.byClass), [...ORCA_ERROR_CLASSES]);
});

test('shapeAuditOrcaErrors aggregates per ISO week stacked by class and flags running week', () => {
  const shaped = shapeAuditOrcaErrors(samplePayload(), NOW);
  assert.deepEqual(shaped.weeks, ['2026-W47', '2026-W48', '2026-W49', '2026-W50']);
  assert.deepEqual(shaped.run, [false, false, false, true]);
  assert.equal(shaped.series.length, ORCA_ERROR_CLASSES.length);
  const tc = shaped.series.find((s) => s.cls === 'terminal_create');
  assert.ok(tc);
  assert.deepEqual(tc.v, [0, 0, 0, 1]);
  const ar = shaped.series.find((s) => s.cls === 'agent_readiness');
  assert.ok(ar);
  assert.deepEqual(ar.v, [0, 0, 0, 1]);
});

test('shapeAuditOrcaErrors buckets by day when per=day', () => {
  const shaped = shapeAuditOrcaErrors(samplePayload(), NOW, { per: 'day' });
  assert.deepEqual(shaped.weeks, ['2026-11-17', '2026-11-27', '2026-12-04', '2026-12-07']);
  assert.deepEqual(shaped.run, [false, false, false, true]);
  const tc = shaped.series.find((s) => s.cls === 'terminal_create');
  assert.deepEqual(tc?.v, [0, 0, 0, 1]);
});
