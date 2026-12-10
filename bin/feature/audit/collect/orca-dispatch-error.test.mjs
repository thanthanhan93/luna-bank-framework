import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import { cacheRoot } from '../../../entity/cache.mjs';
import collector, { classifyOrcaError } from './orca-dispatch-error.mjs';

/** @param {Record<string, unknown>} r */
const stripCommon = r => {
  const f = { ...r };
  delete f.kind;
  delete f.week;
  return f;
};

/** @param {string} bank @param {string} proj @param {Array<Record<string, unknown>>} rows */
function writeLedger(bank, proj, rows) {
  const dir = join(bank, 'work', proj, 'ledger');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '2026-12.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
}

test('classifyOrcaError classifies all stages, abandoned, other, and exclusions', () => {
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'terminal_create', lastError: 'boom' }), 'terminal_create');
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'agent_readiness', lastError: 'timeout' }), 'agent_readiness');
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'process_exited', lastError: 'exit 1' }), 'process_exited');
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'terminal_missing', lastError: 'gone' }), 'terminal_missing');
  assert.equal(classifyOrcaError({ state: 'abandoned', stage: 'running', lastError: 'abandoned' }), 'abandoned');
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'unknown_stage', lastError: 'weird' }), 'other');
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'process_stopped', lastError: 'stopped' }), null);
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'process_exited', lastError: 'Operator Close requested' }), null);
  assert.equal(classifyOrcaError({ state: 'abandoned', stage: 'running', lastError: 'operator close' }), null);
  assert.equal(classifyOrcaError({ state: 'failed', stage: 'process_exited', lastError: 'Terminal closed by operator request' }), null);
  assert.equal(classifyOrcaError({ state: 'stopped', stage: 'terminal_missing', lastError: 'The assigned worker terminal is no longer available' }), 'terminal_missing');
});

test('orca-dispatch-error collector emits failed/abandoned rows, caches terminal results, and skips null/succeeded/excluded', async () => {
  const bank = tmp('orca-err-');
  writeLedger(bank, 'proj-a', [
    { t: '2026-12-01T10:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-1', action: 'dispatch', detail: 'start', meta: { dispatch_id: 'ctx_fail1' } },
    { t: '2026-12-01T11:00:00.000Z', cli: 'agy', role: 'reviewer', item: '', action: 'dispatch', detail: 'worker dispatch=ctx_aband1 ok' },
    { t: '2026-12-01T12:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-2', action: 'dispatch', detail: 'ok', meta: { dispatch_id: 'ctx_ok1' } },
    { t: '2026-12-01T13:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-3', action: 'dispatch', detail: 'stop', meta: { dispatch_id: 'ctx_opclose' } },
    { t: '2026-12-01T14:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-4', action: 'dispatch', detail: 'null', meta: { dispatch_id: 'ctx_null1' } },
    { t: '2026-12-01T15:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-5', action: 'merge', detail: 'PR 1', meta: { dispatch_id: 'ctx_ignored' } },
  ]);

  /** @type {Record<string, unknown>} */
  const fixtures = {
    ctx_fail1: { dispatchId: 'ctx_fail1', state: 'failed', stage: 'terminal_create', lastError: 'never started' },
    ctx_aband1: { dispatchId: 'ctx_aband1', state: 'abandoned', stage: 'running', lastError: 'timed out' },
    ctx_ok1: { dispatchId: 'ctx_ok1', state: 'succeeded', stage: 'completed', lastError: null },
    ctx_opclose: { dispatchId: 'ctx_opclose', state: 'failed', stage: 'process_exited', lastError: 'Operator close' },
    ctx_null1: null,
  };
  /** @type {string[]} */
  const calls = [];
  const show = async (/** @type {string} */ id) => {
    calls.push(id);
    return fixtures[id] ?? null;
  };

  const rows1 = await collector.collect({ bank, show });
  assert.deepEqual(calls.sort(), ['ctx_aband1', 'ctx_fail1', 'ctx_null1', 'ctx_ok1', 'ctx_opclose']);
  assert.equal(rows1.length, 2);
  for (const r of rows1) assert.deepEqual(checkRow('orca-dispatch-error', stripCommon(r)), []);
  assert.deepEqual(rows1.find(r => r.dispatch === 'ctx_fail1'), {
    kind: 'orca-dispatch-error',
    week: '2026-W49',
    dispatch: 'ctx_fail1',
    project: 'proj-a',
    item: 'LBF-1',
    cli: 'claude',
    role: 'implementer',
    state: 'failed',
    stage: 'terminal_create',
    class: 'terminal_create',
    error: 'never started',
    ts: '2026-12-01T10:00:00.000Z',
  });
  assert.deepEqual(rows1.find(r => r.dispatch === 'ctx_aband1'), {
    kind: 'orca-dispatch-error',
    week: '2026-W49',
    dispatch: 'ctx_aband1',
    project: 'proj-a',
    item: null,
    cli: 'agy',
    role: 'reviewer',
    state: 'abandoned',
    stage: 'running',
    class: 'abandoned',
    error: 'timed out',
    ts: '2026-12-01T11:00:00.000Z',
  });

  const cacheFile = join(cacheRoot(bank), 'orca-dispatch-errors.json');
  assert.ok(existsSync(cacheFile));
  const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
  assert.ok('ctx_ok1' in cached, 'succeeded dispatch is cached');
  assert.ok(!('ctx_null1' in cached), 'null show result is not cached');

  calls.length = 0;
  const rows2 = await collector.collect({ bank, show });
  assert.deepEqual(calls, ['ctx_null1'], 'second collect only re-queries uncached/null ids');
  assert.equal(rows2.length, 2);
});

test('orca-dispatch-error collector with cacheOnly: true never calls show and returns cached errors only', async () => {
  const bank = tmp('orca-err-cacheonly-');
  writeLedger(bank, 'proj-a', [
    { t: '2026-12-01T10:00:00.000Z', cli: 'claude', role: 'implementer', item: 'LBF-1', action: 'dispatch', detail: 'cached', meta: { dispatch_id: 'ctx_cached1' } },
    { t: '2026-12-01T11:00:00.000Z', cli: 'agy', role: 'reviewer', item: 'LBF-2', action: 'dispatch', detail: 'uncached', meta: { dispatch_id: 'ctx_uncached1' } },
  ]);
  mkdirSync(cacheRoot(bank), { recursive: true });
  writeFileSync(join(cacheRoot(bank), 'orca-dispatch-errors.json'), JSON.stringify({
    ctx_cached1: { state: 'failed', stage: 'terminal_create', lastError: 'boom' },
  }));

  /** @type {string[]} */
  const calls = [];
  const show = async (/** @type {string} */ id) => {
    calls.push(id);
    return { state: 'failed', stage: 'process_exited', lastError: 'should not be called' };
  };

  const rows = await collector.collect({ bank, show, cacheOnly: true });
  assert.deepEqual(calls, []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dispatch, 'ctx_cached1');
});
