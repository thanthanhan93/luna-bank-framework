import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { readLiveOverview } from './live-overview.mjs';
import { readLiveTasks } from './live-tasks.mjs';
import { readLiveWorkers } from './live-workers.mjs';
import { readActions } from '../../entity/action-ledger.mjs';
import { items, doneItems } from '../../entity/backlog.mjs';
import { today } from '../../infra/time.mjs';
import { shapeLiveTasks } from '../ui/core/live-tasks.mjs';
import { shapeLiveOverview } from '../ui/core/live-overview.mjs';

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

test('readLiveOverview dedupes activity rows per session and local day for multi-day windows, per 15-minute slot for today', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-day-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = Date.parse('2026-12-08T14:00:00.000Z');
    const local = (/** @type {number} */ d, /** @type {number} */ h, /** @type {number} */ m) => new Date(2026, 11, d, h, m).toISOString();
    const ledgerRows = [
      ...[[9, 0], [9, 20], [10, 40], [13, 5]].map(([h, m]) => ({ t: local(7, h, m), cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'x' })),
      { t: local(6, 12, 0), cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'y' },
      { t: local(7, 11, 0), cli: 'claude', role: 'dispatcher', session: 's-1', item: 'lbf-2', action: 'merge', detail: 'PR 902 merged 2026-12-07' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const week = await readLiveOverview({ bank, win: '7d', now, orcaRefresh: false });
    const activity = week.ledgerRows.filter((r) => !r.isMerge).map((r) => r.t);
    assert.deepEqual(activity, [local(6, 12, 0), local(7, 9, 0)]);
    assert.equal(week.ledgerRows.filter((r) => r.isMerge).length, 1);

    const day = await readLiveOverview({ bank, win: 'today', now: new Date(2026, 11, 7, 23, 0).getTime(), orcaRefresh: false });
    assert.deepEqual(day.ledgerRows.filter((r) => !r.isMerge).map((r) => r.t), [
      local(6, 12, 0), local(7, 9, 0), local(7, 9, 20), local(7, 10, 40), local(7, 13, 5),
    ]);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview keeps distinct sessionless roles in the same minute and bucket', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-sessionless-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = new Date(2026, 11, 8, 14, 0).getTime();
    const t1 = new Date(2026, 11, 8, 10, 5, 10).toISOString();
    const t2 = new Date(2026, 11, 8, 10, 5, 40).toISOString();
    const t3 = new Date(2026, 11, 8, 10, 5, 50).toISOString();
    const ledgerRows = [
      { t: t1, cli: 'claude', role: 'lead', session: '', item: 'lbf-1', action: 'commit', detail: 'a' },
      { t: t2, cli: 'claude', role: 'implementer', session: '', item: 'lbf-1', action: 'commit', detail: 'b' },
      { t: t3, cli: 'claude', role: 'lead', session: '', item: 'lbf-1', action: 'commit', detail: 'dup lead' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.deepEqual(out.ledgerRows.map((r) => r.role), ['lead', 'implementer']);

    const shaped = shapeLiveOverview({ overviewData: out, win: 'today', now });
    const claudeLane = shaped.river.lanes.find((l) => l.cli === 'claude');
    assert.equal(claudeLane?.v[10], 2);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview aligns multi-day dedupe buckets with client fixed-step buckets across DST', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-dst-'));
  const prevTz = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = Date.parse('2026-03-11T15:00:00.000Z');
    const rowA = '2026-03-07T03:30:00.000Z';
    const rowB = '2026-03-07T04:30:00.000Z';
    const ledgerRows = [
      { t: rowA, cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'before 23:00 EST' },
      { t: rowB, cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'commit', detail: 'after 23:00 EST' },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-03.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = await readLiveOverview({ bank, win: '2w', now, orcaRefresh: false });
    assert.deepEqual(out.ledgerRows.map((r) => r.t), [rowA, rowB]);

    const shaped = shapeLiveOverview({ overviewData: out, win: '2w', now });
    const claudeLane = shaped.river.lanes.find((l) => l.cli === 'claude');
    assert.equal(claudeLane?.v[8], 1);
    assert.equal(claudeLane?.v[9], 1);
  } finally {
    if (prevTz === undefined) delete process.env.TZ;
    else process.env.TZ = prevTz;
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

test('readLiveOverview trims byItem event meta to verdict without changing shapeLiveTasks output', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-byitem-'));
  try {
    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const now = Date.parse('2026-12-08T14:00:00.000Z');
    const big = { dispatch_id: 'd-1', child_session: 'c-1', target_cli: 'agy', note: 'x'.repeat(200) };
    const ledgerRows = [
      { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'dispatch', detail: 'implementer', meta: big },
      { t: '2026-12-08T10:20:00.000Z', cli: 'claude', role: 'implementer', session: 's-2', item: 'lbf-1', action: 'commit', detail: 'abc' },
      { t: '2026-12-08T10:40:00.000Z', cli: 'agy', role: 'reviewer', session: 's-3', item: 'lbf-1', action: 'review', detail: 'r1', meta: { ...big, verdict: 'CHANGES' } },
      { t: '2026-12-08T11:00:00.000Z', cli: 'agy', role: 'reviewer', session: 's-3', item: 'lbf-1', action: 'review', detail: 'r2', meta: { ...big, verdict: 'APPROVE' } },
      { t: '2026-12-08T11:10:00.000Z', cli: 'claude', role: 'lead', session: 's-1', item: 'lbf-1', action: 'pr:open', detail: 'PR 77', meta: big },
    ];
    writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), ledgerRows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const out = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    const metas = out.byItem['lbf-1'].map((e) => e.meta);
    assert.deepEqual(metas, [undefined, undefined, { verdict: 'CHANGES' }, { verdict: 'APPROVE' }, undefined]);

    const full = readLiveTasks({ bank, win: 'today', now });
    const files = [{ p: 'work/demo/backlog/lbf-1.md', key: 'LBF-1', title: 'one', status: 'review', pr: 77, ci: { state: 'green' } }];
    const shape = (/** @type {any} */ apiData) => shapeLiveTasks({ files: /** @type {any} */ (files), apiData, win: 'today', now });
    assert.deepEqual(shape(out), shape(full));
    assert.deepEqual(shape(out).items[0].reviewVerdicts, ['x', 'ok']);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview shares one ledger read per project and since with an identical payload', async () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-shared-'));
  try {
    for (const p of ['demo', 'other']) {
      const pDir = join(bank, 'work', p);
      mkdirSync(join(pDir, 'ledger'), { recursive: true });
      const rows = [
        { t: '2026-12-08T10:00:00.000Z', cli: 'claude', role: 'lead', session: `${p}-1`, item: `${p}-1`, action: 'dispatch', detail: 'implementer', meta: { dispatch_id: `${p}-d1` } },
        { t: '2026-12-08T10:30:00.000Z', cli: 'claude', role: 'implementer', session: `${p}-2`, item: `${p}-1`, action: 'commit', detail: 'c' },
        { t: '2026-12-08T11:00:00.000Z', cli: 'opencode', role: 'dispatcher', session: `${p}-3`, item: `${p}-2`, action: 'merge', detail: 'PR 9 merged 2026-12-08' },
      ];
      writeFileSync(join(pDir, 'ledger', '2026-12.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    }
    const now = Date.parse('2026-12-08T14:00:00.000Z');
    /** @type {Record<string, number>} */
    const calls = {};
    const reads = {
      readActions: (/** @type {any} */ o) => { const k = `${o.project}|${o.since}`; calls[k] = (calls[k] || 0) + 1; return readActions(o); },
      items,
      doneItems,
    };
    for (const win of ['today', '7d']) {
      for (const k of Object.keys(calls)) delete calls[k];
      const unshared = await readLiveOverview({ bank, win, now, orcaRefresh: false });
      const shared = await readLiveOverview({ bank, win, now, orcaRefresh: false, reads });
      assert.deepEqual(shared, unshared);
      assert.ok(Object.keys(calls).length >= 2);
      assert.deepEqual(Object.values(calls).filter((n) => n !== 1), [], JSON.stringify(calls));
    }
    assert.deepEqual(readLiveTasks({ bank, now, reads }), readLiveTasks({ bank, now }));
    assert.deepEqual(readLiveWorkers({ bank, now, reads }), readLiveWorkers({ bank, now }));
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveOverview serves closed guard signal files from cache on warm re-read', async () => {
  if (process.getuid && process.getuid() === 0) return;
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-overview-sigcache-'));
  const closedDay = today(new Date(Date.now() - 864e5));
  const sigDir = join(bank, '.cache', 'guards', 'demo');
  const closedPath = join(sigDir, `${closedDay}-s1.jsonl`);
  try {
    mkdirSync(sigDir, { recursive: true });
    writeFileSync(
      closedPath,
      JSON.stringify({ ts: `${closedDay}T10:00:00.000Z`, guard: 'g-err', version: '1', kind: 'error', cli: 'claude', detail: 'boom' }) + '\n',
    );
    const now = Date.now();
    const first = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.equal(first.guardSignals.length, 1);
    assert.equal(first.guardSignals[0].guard, 'g-err');

    chmodSync(closedPath, 0o000);
    const second = await readLiveOverview({ bank, win: 'today', now, orcaRefresh: false });
    assert.deepEqual(second.guardSignals, first.guardSignals);
  } finally {
    chmodSync(closedPath, 0o600);
    rmSync(bank, { recursive: true, force: true });
  }
});
