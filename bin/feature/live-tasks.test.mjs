import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLiveTasks } from './live-tasks.mjs';

test('readLiveTasks collects ledger events for live items and PR merges via parsePrMerge', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-tasks-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'backlog', 'done'), { recursive: true });
    mkdirSync(join(pDir, 'ledger'), { recursive: true });

    writeFileSync(join(pDir, 'backlog', 'lbf-10-live.md'), '---\nid: lbf-10-live\nkey: LBF-10\ntitle: Live task\nstatus: running\n---\n');
    writeFileSync(join(pDir, 'backlog', 'done', 'lbf-9-done-2026-12-08.md'), '---\nid: lbf-9-done\nkey: LBF-9\ntitle: Done task\nstatus: done\npr: 901\n---\n');

    const now = new Date('2026-12-08T12:00:00.000Z');
    const ym = '2026-12';
    const ledgerRows = [
      { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'lead', item: 'lbf-10-live', action: 'dispatch', detail: 'implementer' },
      { t: '2026-12-08T10:05:00.000Z', cli: 'claude', role: 'implementer', item: 'lbf-10-live', action: 'commit', detail: 'abc1234' },
      { t: '2026-12-08T10:20:00.000Z', cli: 'agy', role: 'reviewer', item: 'lbf-10-live', action: 'review', detail: 'verdict=CHANGES', meta: { verdict: 'CHANGES' } },
      { t: '2026-12-08T11:00:00.000Z', cli: 'opencode', role: 'dispatcher', item: '', action: 'merge', detail: '91e2725b Merge pull request #999 from main' },
      { t: '2026-12-08T11:01:00.000Z', cli: 'opencode', role: 'dispatcher', item: 'lbf-9-done', action: 'merge', detail: 'PR 901 merged 2026-12-08' },
    ];
    writeFileSync(join(pDir, 'ledger', `${ym}.jsonl`), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = readLiveTasks({ bank, win: 'today', now: now.getTime() });
    assert.equal(out.win, 'today');
    assert.equal(out.byItem['lbf-10-live']?.length, 3);
    assert.equal(out.byItem['lbf-10-live'][2].meta?.verdict, 'CHANGES');
    assert.equal(out.merges.length, 1);
    assert.equal(out.merges[0].pr, 901);
    assert.equal(out.merges[0].item, 'lbf-9-done');
    assert.equal(out.merges[0].title, 'PR 901 merged 2026-12-08');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
