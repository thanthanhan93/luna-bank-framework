import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveCurate } from './live-curate.mjs';

test('shapeLiveCurate shapes in-flight run, funnel percentages, batch slow/running flags, and last runs', () => {
  const shaped = shapeLiveCurate({
    win: '7d',
    apiData: {
      win: '7d',
      now: Date.parse('2026-12-08T12:00:00.000Z'),
      inFlight: {
        run: '20261208-115400-alpha',
        project: 'alpha',
        step: 'draft',
        stepKey: 'draft',
        elapsedMs: 374_000,
        costUsd: 0.42,
        costUnknown: 0,
        startedAt: Date.parse('2026-12-08T11:54:00.000Z'),
        manual: false,
      },
      lastRun: null,
      summary: {
        runs: 10,
        prevRuns: 8,
        failed: 1,
        prevFailed: 2,
        spendUsd: 3.4,
        prevSpendUsd: 4.1,
        accepted: 20,
        acceptedPerRun: 2,
        prevAcceptedPerRun: 1.5,
      },
      funnel: { run: '20261208-115400-alpha', claims: 100, grouped: 50, drafts: 20, applied: 10, committed: 10 },
      batches: [
        { attempt: 1, durationMs: 52_000, ok: true, running: false },
        { attempt: 2, durationMs: 95_000, ok: true, running: false },
        { attempt: 3, durationMs: 30_000, ok: true, running: true },
      ],
      runs: [
        { run: 'r1', project: 'alpha', state: 'ready', ok: true, step: 'verify', failClass: '', durationMs: 240_000, costUsd: 0.3, applied: 2, at: 1 },
        { run: 'r2', project: 'alpha', state: 'failed', ok: false, step: 'verify', failClass: 'content', durationMs: 420_000, costUsd: 0.4, applied: 0, at: 2 },
      ],
    },
  });

  assert.equal(shaped.kpis[0].v, 'step 3 of 5');
  assert.equal(shaped.currentRun.stepIndex, 2);
  assert.equal(shaped.currentRun.elapsedText, '6m 14s');
  assert.equal(shaped.funnel.steps.length, 5);
  assert.equal(shaped.funnel.steps[1].pctPrev, 50);
  assert.equal(shaped.batches[1].slow, true);
  assert.equal(shaped.batches[2].running, true);
  assert.equal(shaped.lastRuns[1].failed, true);
  assert.match(shaped.say, /3 of 5/);
});

test('shapeLiveCurate shows idle state and last run summary when no run is in flight', () => {
  const shaped = shapeLiveCurate({
    win: 'today',
    apiData: {
      win: 'today',
      now: Date.parse('2026-12-08T12:00:00.000Z'),
      inFlight: null,
      lastRun: { run: 'r1', project: 'alpha', state: 'ready', step: 'verify', class: '', durationMs: 180_000, costUsd: 0.25, at: 1 },
      summary: { runs: 1, prevRuns: null, failed: 0, prevFailed: null, spendUsd: 0.25, prevSpendUsd: null, accepted: 2, acceptedPerRun: 2, prevAcceptedPerRun: null },
      funnel: { run: 'r1', claims: 0, grouped: 0, drafts: 0, applied: 0, committed: 0 },
      batches: [],
      runs: [],
    },
  });

  assert.equal(shaped.kpis[0].v, 'idle');
  assert.equal(shaped.currentRun.inFlight, null);
  assert.equal(shaped.currentRun.lastRun?.run, 'r1');
  assert.match(shaped.say, /Idle/);
});
