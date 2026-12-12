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
      { t: '2026-12-08T11:50:00.000Z', cli: 'claude', role: 'reviewer', item: 'lbf-12', action: 'dispatch', detail: 'start sub', meta: { via: 'subagent', child_session: 'sid-sub-1', dispatch_id: null } },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const claudeRoot = join(bank, 'claude-projects');
    mkdirSync(join(claudeRoot, 'proj'), { recursive: true });
    writeFileSync(join(claudeRoot, 'proj', 'sid-child-1.jsonl'), [
      JSON.stringify({ type: 'assistant', sessionId: 'sid-child-1', timestamp: '2026-12-08T10:10:00.000Z', message: { id: 'm1', usage: { input_tokens: 1000, cache_read_input_tokens: 140000, cache_creation_input_tokens: 1000 } } }),
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: 'sid-child-1', timestamp: '2026-12-08T10:12:00.000Z' }),
    ].join('\n') + '\n');
    writeFileSync(join(claudeRoot, 'proj', 'sid-sub-1.jsonl'), JSON.stringify({ type: 'assistant', sessionId: 'sid-sub-1', timestamp: '2026-12-08T11:55:00.000Z', message: { id: 'm2', usage: { input_tokens: 500, cache_read_input_tokens: 60000, cache_creation_input_tokens: 500 } } }) + '\n');

    const out = readLiveWorkers({ bank, win: 'today', now, claudeRoot, opencodeDb: join(bank, 'missing.db'), agyDir: join(bank, 'missing-agy') });
    assert.equal(out.win, 'today');
    assert.ok(out.idleMs > 0);
    assert.equal(out.dispatches.length, 3);
    const doneD = out.dispatches.find((d) => d.dispatchId === 'd-done');
    const silentD = out.dispatches.find((d) => d.dispatchId === 'd-silent');
    assert.equal(doneD?.doneAt, '2026-12-08T10:15:00.000Z');
    assert.equal(doneD?.orcaState, 'succeeded');
    assert.equal(doneD?.childSession, 'sid-child-1');
    assert.equal(silentD?.doneAt, null);
    assert.equal(silentD?.orcaState, 'stopped');
    assert.equal(silentD?.childSession, '');
    const subD = out.dispatches.find((d) => d.dispatchId === '');
    assert.equal(subD?.doneAt, null);
    assert.equal(subD?.childSession, 'sid-sub-1', 'a running subagent dispatch carries its child session from the dispatch row');
    assert.match(silentD?.lastSign || '', /commit: wip commit/);
    assert.deepEqual([...out.contextFill].sort((a, b) => a.session.localeCompare(b.session)), [
      { session: 'sid-child-1', cli: 'claude', tokens: 142000, compactions: 1 },
      { session: 'sid-sub-1', cli: 'claude', tokens: 61000, compactions: 0 },
    ]);

    const skipped = readLiveWorkers({ bank, win: 'today', now, contextFill: false, claudeRoot, opencodeDb: join(bank, 'missing.db'), agyDir: join(bank, 'missing-agy') });
    assert.deepEqual(skipped.contextFill, []);
    assert.equal(skipped.dispatches.length, 3);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveWorkers pairs a subagent unit:done by child session, and reads a subagent transcript kept under its parent session folder', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-workers-sub-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    mkdirSync(join(bank, '.cache'), { recursive: true });
    const now = Date.parse('2026-12-08T12:00:00.000Z');
    /** @param {string} t @param {string} child @param {string} action @param {Record<string, unknown>} [extra] */
    const sub = (t, child, action, extra = {}) => ({ t, cli: 'claude', session: 'sid-parent', role: 'implementer', item: 'lbf-12', action, detail: action, meta: { via: 'subagent', child_session: child, dispatch_id: null, ...extra } });
    const ledgerRows = [
      sub('2026-12-08T11:00:00.000Z', 'aaa111', 'dispatch'),
      sub('2026-12-08T11:00:01.000Z', 'aaa111', 'dispatch'),
      sub('2026-12-08T11:05:00.000Z', 'aaa111', 'unit:done', { status: 'stopped' }),
      sub('2026-12-08T11:30:00.000Z', 'bbb222', 'dispatch'),
      sub('2026-12-08T11:10:00.000Z', 'ccc333', 'dispatch'),
      sub('2026-12-08T11:12:00.000Z', 'ccc333', 'unit:done', { status: 'stopped' }),
      sub('2026-12-08T11:40:00.000Z', 'ccc333', 'dispatch'),
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const claudeRoot = join(bank, 'claude-projects');
    const subDir = join(claudeRoot, 'proj', 'sid-parent', 'subagents');
    mkdirSync(subDir, { recursive: true });
    writeFileSync(join(claudeRoot, 'proj', 'sid-parent.jsonl'), JSON.stringify({ type: 'user', sessionId: 'sid-parent', timestamp: '2026-12-08T10:59:00.000Z' }) + '\n');
    /** @param {number} n */
    const usage = (n) => JSON.stringify({ type: 'assistant', sessionId: 'sid-parent', timestamp: '2026-12-08T11:40:00.000Z', message: { id: `m${n}`, usage: { input_tokens: n, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n';
    writeFileSync(join(subDir, 'agent-bbb222.jsonl'), usage(7000));

    const out = readLiveWorkers({ bank, win: 'today', now, claudeRoot, opencodeDb: join(bank, 'missing.db'), agyDir: join(bank, 'missing-agy') });
    /** @param {string} c */
    const byChild = (c) => out.dispatches.filter((d) => d.childSession === c);
    assert.equal(byChild('aaa111').length, 2);
    assert.ok(byChild('aaa111').every((d) => d.doneAt === '2026-12-08T11:05:00.000Z'), 'both dispatch rows of a stopped subagent finish at its unit:done');
    assert.equal(byChild('bbb222')[0].doneAt, null);
    const resumed = byChild('ccc333');
    assert.equal(resumed.length, 2);
    assert.equal(resumed[0].doneAt, '2026-12-08T11:12:00.000Z');
    assert.equal(resumed[1].doneAt, null, 'a subagent resumed after its unit:done is running again');
    assert.deepEqual(out.contextFill, [{ session: 'bbb222', cli: 'claude', tokens: 7000, compactions: 0 }]);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
