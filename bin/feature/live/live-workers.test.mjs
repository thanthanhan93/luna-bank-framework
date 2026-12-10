import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLiveWorkers } from './live-workers.mjs';

test('readLiveWorkers collects dispatches, pairs unit:done by dispatch_id, attaches lastSign and orcaState from error cache', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-workers-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    mkdirSync(join(bank, '.cache'), { recursive: true });
    writeFileSync(join(bank, '.cache', 'orca-dispatch-errors.json'), JSON.stringify({
      'd-silent': { state: 'stopped', stage: 'process_stopped', lastError: '' },
      'd-done': { state: 'succeeded', stage: '', lastError: '' },
    }));
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    const ledgerRows = [
      { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'implementer', item: 'lbf-10', action: 'dispatch', detail: 'start impl', meta: { via: 'orca', dispatch_id: 'd-done', target_cli: 'claude' } },
      { t: '2026-12-08T10:15:00.000Z', cli: 'claude', role: 'implementer', item: 'lbf-10', action: 'unit:done', detail: 'ok', meta: { dispatch_id: 'd-done', child_session: 'sid-child-1' } },
      { t: '2026-12-08T11:00:00.000Z', cli: 'agy', role: 'implementer', item: 'lbf-11', action: 'dispatch', detail: 'start agy', meta: { via: 'orca', dispatch_id: 'd-silent', target_cli: 'agy' } },
      { t: '2026-12-08T11:05:00.000Z', cli: 'agy', role: 'implementer', item: 'lbf-11', action: 'commit', detail: 'wip commit' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const claudeRoot = join(bank, 'claude-projects');
    mkdirSync(join(claudeRoot, 'proj'), { recursive: true });
    writeFileSync(join(claudeRoot, 'proj', 'sid-child-1.jsonl'), [
      JSON.stringify({ type: 'assistant', sessionId: 'sid-child-1', timestamp: '2026-12-08T10:10:00.000Z', message: { id: 'm1', usage: { input_tokens: 1000, cache_read_input_tokens: 140000, cache_creation_input_tokens: 1000 } } }),
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: 'sid-child-1', timestamp: '2026-12-08T10:12:00.000Z' }),
    ].join('\n') + '\n');

    const out = readLiveWorkers({ bank, win: 'today', now, claudeRoot, opencodeDb: join(bank, 'missing.db'), agyDir: join(bank, 'missing-agy') });
    assert.equal(out.win, 'today');
    assert.ok(out.idleMs > 0);
    assert.equal(out.dispatches.length, 2);
    const doneD = out.dispatches.find((d) => d.dispatchId === 'd-done');
    const silentD = out.dispatches.find((d) => d.dispatchId === 'd-silent');
    assert.equal(doneD?.doneAt, '2026-12-08T10:15:00.000Z');
    assert.equal(doneD?.orcaState, 'succeeded');
    assert.equal(doneD?.childSession, 'sid-child-1');
    assert.equal(silentD?.doneAt, null);
    assert.equal(silentD?.orcaState, 'stopped');
    assert.equal(silentD?.childSession, '');
    assert.match(silentD?.lastSign || '', /commit: wip commit/);
    assert.deepEqual(out.contextFill, [{ session: 'sid-child-1', cli: 'claude', tokens: 142000, compactions: 1 }]);

    const skipped = readLiveWorkers({ bank, win: 'today', now, contextFill: false, claudeRoot, opencodeDb: join(bank, 'missing.db'), agyDir: join(bank, 'missing-agy') });
    assert.deepEqual(skipped.contextFill, []);
    assert.equal(skipped.dispatches.length, 2);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
