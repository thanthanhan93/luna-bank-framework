import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLiveOverview } from './live-overview.mjs';

test('readLiveOverview aggregates ledger rows, merges, dispatches, guard signals, and curate runs', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    mkdirSync(join(bank, '.cache', 'guards', 'demo'), { recursive: true });
    mkdirSync(join(bank, '.cache', 'curate'), { recursive: true });

    const now = Date.parse('2026-12-08T14:00:00.000Z');
    const ledgerRows = [
      { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'dispatch', detail: 'implementer', meta: { dispatch_id: 'd-1', target_cli: 'claude' } },
      { t: '2026-12-08T11:00:00.000Z', cli: 'opencode', role: 'dispatcher', session: 's-2', item: 'lbf-2', action: 'merge', detail: 'PR 901 merged 2026-12-08' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    writeFileSync(
      join(bank, '.cache', 'guards', 'demo', '2026-12-08-s1.jsonl'),
      JSON.stringify({ guard: 'g1', version: '1', kind: 'error', cli: 'claude', detail: 'boom' }) + '\n',
    );
    writeFileSync(
      join(bank, '.cache', 'curate', 'runs.jsonl'),
      JSON.stringify({ run: 'r-1', project: 'demo', state: 'ready', costUsd: 0.42, durationMs: 12000, at: now - 60_000 }) + '\n',
    );

    const out = await readLiveOverview({ bank, win: 'today', now });
    assert.equal(out.win, 'today');
    assert.equal(out.ledgerRows.length, 2);
    assert.equal(out.ledgerRows[1].isMerge, true);
    assert.equal(out.merges.length, 1);
    assert.equal(out.merges[0].pr, 901);
    assert.equal(out.dispatches.length, 1);
    assert.equal(out.guardSignals.length, 1);
    assert.equal(out.guardSignals[0].guard, 'g1');
    assert.equal(out.curateRuns.length, 1);
    assert.equal(out.curateRuns[0].costUsd, 0.42);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
