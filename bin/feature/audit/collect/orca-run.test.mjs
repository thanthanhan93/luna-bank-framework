import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import collector from './orca-run.mjs';

const putLedger = (bank, proj, month, rows) => {
  const dir = join(bank, 'work', proj, 'ledger');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${month}.jsonl`), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
};

const putTranscript = (root, slug, sessionId, records) => {
  const dir = join(root, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${sessionId}.jsonl`), records.map(r => JSON.stringify(r)).join('\n') + '\n');
};

test('collects ended runs (merge and backlog:drop), skips un-ended runs, and dedupes against history', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();

  putLedger(bank, 'alpha', '2026-11', [
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'disp-1', actor: 'term_lead_1', role: 'lead', branch: 'feat-a', item: 'item-a', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T09:30:00.000Z', cli: 'claude', session: 'lead-1', actor: 'term_lead_1', role: 'lead', branch: 'feat-a', item: 'item-a', action: 'commit', detail: 'wip' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'disp-1', actor: 'term_disp', role: 'dispatcher', branch: 'main', item: 'item-a', action: 'merge', detail: 'PR 42 merged 2026-11-10' },
    { t: '2026-11-11T08:00:00.000Z', cli: 'agy', session: 'disp-2', actor: 'term_lead_2', role: 'lead', branch: 'feat-b', item: 'item-b', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-11T09:00:00.000Z', cli: 'agy', session: 'disp-2', actor: 'term_disp', role: 'dispatcher', branch: 'main', item: 'item-b', action: 'backlog:drop', detail: 'superseded' },
    { t: '2026-11-12T08:00:00.000Z', cli: 'claude', session: 'disp-3', actor: 'term_lead_3', role: 'lead', branch: 'feat-c', item: 'item-c', action: 'dispatch', detail: 'lead' },
  ]);

  putTranscript(transcriptRoot, 'proj', 'disp-1', [
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T08:55:00.000Z', sessionId: 'disp-1' },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T09:15:00.000Z', sessionId: 'disp-1' },
    { type: 'user', origin: { kind: 'task-notification' }, timestamp: '2026-11-10T09:20:00.000Z', sessionId: 'disp-1' },
  ]);
  putTranscript(transcriptRoot, 'proj', 'lead-1', [
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T09:45:00.000Z', sessionId: 'lead-1' },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T10:05:00.000Z', sessionId: 'lead-1' },
  ]);

  const rows = await collector.collect({
    bank,
    now: Date.parse('2026-11-13T00:00:00.000Z'),
    history: [],
    commitCount: pr => (pr === 42 ? 3 : null),
    transcriptRoot,
  });

  assert.equal(rows.length, 2);
  const byItem = Object.fromEntries(rows.map(r => [r.item, r]));

  assert.deepEqual(byItem['item-a'], {
    kind: 'orca-run',
    week: '2026-W46',
    project: 'alpha',
    item: 'item-a',
    lead: 'term_lead_1',
    cli: 'claude',
    handoffAt: '2026-11-10T09:00:00.000Z',
    endedAt: '2026-11-10T10:00:00.000Z',
    end: 'merge',
    pr: 42,
    commits: 3,
    sessions: ['disp-1', 'lead-1'],
    ownerTurns: 2,
  });

  assert.deepEqual(byItem['item-b'], {
    kind: 'orca-run',
    week: '2026-W46',
    project: 'alpha',
    item: 'item-b',
    lead: 'term_lead_2',
    cli: 'agy',
    handoffAt: '2026-11-11T08:00:00.000Z',
    endedAt: '2026-11-11T09:00:00.000Z',
    end: 'drop',
    pr: null,
    commits: null,
    sessions: ['disp-2'],
    ownerTurns: null,
  });

  const history = rows.map(r => ({ ...r, key: `${r.project}|${r.item}|${r.handoffAt}` }));
  const rerun = await collector.collect({
    bank,
    now: Date.parse('2026-11-13T00:00:00.000Z'),
    history,
    commitCount: () => 99,
    transcriptRoot,
  });
  assert.deepEqual(rerun, []);
});
