import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { readLiveOverview } from './live-overview.mjs';

test('readLiveOverview returns slim payload without merges, fire signals, or full dispatch fields', async () => {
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
      [
        JSON.stringify({ ts: '2026-12-08T10:00:00.000Z', guard: 'g1', version: '1', kind: 'error', cli: 'claude', detail: 'boom' }),
        JSON.stringify({ ts: '2026-12-08T10:01:00.000Z', guard: 'g2', version: '1', kind: 'fire', cli: 'claude', effect: 'block', detail: 'blocked' }),
      ].join('\n') + '\n',
    );
    writeFileSync(
      join(bank, '.cache', 'curate', 'runs.jsonl'),
      JSON.stringify({ run: 'r-1', project: 'demo', state: 'ready', costUsd: 0.42, durationMs: 12000, at: now - 60_000 }) + '\n',
    );

    const out = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.equal(out.win, 'today');
    assert.equal('merges' in out, false);
    assert.equal(out.ledgerRows.length, 2);
    assert.deepEqual(out.ledgerRows[0], {
      t: '2026-12-08T10:00:00.000Z',
      project: 'demo',
      cli: 'claude',
      session: 's-1',
      role: 'lead',
    });
    assert.deepEqual(out.ledgerRows[1], {
      t: '2026-12-08T11:00:00.000Z',
      project: 'demo',
      cli: 'opencode',
      session: 's-2',
      role: 'dispatcher',
      action: 'merge',
      item: 'lbf-2',
      detail: 'PR 901 merged 2026-12-08',
      isMerge: true,
    });
    assert.deepEqual(out.dispatches, [{
      t: '2026-12-08T10:00:00.000Z',
      project: 'demo',
      cli: 'claude',
      session: 's-1',
      dispatchId: 'd-1',
      role: 'lead',
    }]);
    assert.equal(out.guardSignals.length, 1);
    assert.equal(out.guardSignals[0].guard, 'g1');
    assert.equal(out.guardSignals[0].kind, 'error');
    assert.equal(out.curateRuns.length, 1);
    assert.equal(out.curateRuns[0].costUsd, 0.42);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview drops old activity rows outside window while keeping old merge rows', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-win-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = Date.parse('2026-12-08T14:00:00.000Z');
    const ledgerRows = [
      { t: '2026-11-20T10:00:00.000Z', cli: 'claude', role: 'lead', session: 's-old', item: 'lbf-1', action: 'commit', detail: 'old activity' },
      { t: '2026-11-20T11:00:00.000Z', cli: 'opencode', role: 'dispatcher', session: 's-old-m', item: 'lbf-2', action: 'merge', detail: 'PR 800 merged 2026-11-20' },
      { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'lead', session: 's-new', item: 'lbf-3', action: 'commit', detail: 'recent activity' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-11.jsonl'), ledgerRows.slice(0, 2).map((r) => JSON.stringify(r)).join('\n') + '\n');
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), JSON.stringify(ledgerRows[2]) + '\n');

    const out = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.equal(out.ledgerRows.length, 2);
    assert.equal(out.ledgerRows[0].isMerge, true);
    assert.equal(out.ledgerRows[0].item, 'lbf-2');
    assert.equal(out.ledgerRows[1].session, 's-new');
    assert.equal('action' in out.ledgerRows[1], false);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview dedupes activity rows per session and 15-minute slot while keeping distinct sessions and slots', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-dedup-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = Date.parse('2026-12-08T14:00:00.000Z');
    const ledgerRows = [
      { t: '2026-12-08T10:01:00.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'a' },
      { t: '2026-12-08T10:05:00.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'b' },
      { t: '2026-12-08T10:14:59.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'c' },
      { t: '2026-12-08T10:07:00.000Z', cli: 'claude', role: 'lead', session: 's-2', item: 'lbf-1', action: 'commit', detail: 'd' },
      { t: '2026-12-08T10:15:00.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'e' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.deepEqual(out.ledgerRows.map((r) => `${r.session}@${r.t}`), [
      's-1@2026-12-08T10:01:00.000Z',
      's-2@2026-12-08T10:07:00.000Z',
      's-1@2026-12-08T10:15:00.000Z',
    ]);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview omits done dispatches and makes no orca call when orcaRefresh is false', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-disp-'));
  const binDir = join(bank, 'fake-bin');
  const marker = join(bank, 'orca-called');
  const prevPath = process.env.PATH;
  try {
    mkdirSync(binDir, { recursive: true });
    const fakeOrca = join(binDir, 'orca');
    writeFileSync(fakeOrca, `#!/bin/sh\necho called > "${marker}"\necho '{"result":null}'\n`);
    chmodSync(fakeOrca, 0o755);
    process.env.PATH = `${binDir}${delimiter}${prevPath || ''}`;

    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = Date.parse('2026-12-08T14:00:00.000Z');
    const ledgerRows = [
      { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'implementer', session: 's-1', item: 'lbf-1', action: 'dispatch', detail: 'done worker', meta: { dispatch_id: 'ctx_done1', target_cli: 'claude' } },
      { t: '2026-12-08T10:10:00.000Z', cli: 'claude', role: 'implementer', session: 's-1', item: 'lbf-1', action: 'unit:done', detail: 'ok', meta: { dispatch_id: 'ctx_done1' } },
      { t: '2026-12-08T11:00:00.000Z', cli: 'agy', role: 'reviewer', session: 's-2', item: 'lbf-2', action: 'dispatch', detail: 'open worker', meta: { dispatch_id: 'ctx_open1', target_cli: 'agy' } },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.deepEqual(out.dispatches, [{
      t: '2026-12-08T11:00:00.000Z',
      project: 'demo',
      cli: 'agy',
      session: 's-2',
      dispatchId: 'ctx_open1',
      role: 'reviewer',
    }]);
    assert.equal(existsSync(marker), false);
  } finally {
    process.env.PATH = prevPath;
    rmSync(bank, { recursive: true, force: true });
  }
});
