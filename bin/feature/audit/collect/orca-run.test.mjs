import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { ROOT } from '../../../infra/roots.mjs';
import { project as repoProject } from '../../../infra/git.mjs';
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
    frameworkProject: 'alpha',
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
    sessions: ['lead-1'],
    dispatcherSession: 'disp-1',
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
    sessions: [],
    dispatcherSession: 'disp-2',
    ownerTurns: null,
  });

  const history = rows.map(r => ({ ...r, key: `${r.project}|${r.item}|${r.handoffAt}` }));
  const rerun = await collector.collect({
    bank,
    now: Date.parse('2026-11-13T00:00:00.000Z'),
    history,
    commitCount: () => 99,
    frameworkProject: 'alpha',
    transcriptRoot,
  });
  assert.deepEqual(rerun, []);
});

test('excludes dispatcher session from sessions, sets dispatcherSession (or null), and counts ownerTurns across both', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();

  putLedger(bank, 'luna-bank-framework', '2026-11', [
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'disp-shared', actor: 'term_lead_1', role: 'lead', branch: 'feat-1', item: 'item-1', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T09:30:00.000Z', cli: 'claude', session: 'lead-1', actor: 'term_lead_1', role: 'lead', branch: 'feat-1', item: 'item-1', action: 'commit', detail: 'wip' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'disp-shared', actor: 'term_disp', role: 'dispatcher', branch: 'main', item: 'item-1', action: 'merge', detail: 'PR 10 merged 2026-11-10' },
    { t: '2026-11-10T11:00:00.000Z', cli: 'claude', session: 'disp-shared', actor: 'term_lead_2', role: 'lead', branch: 'feat-2', item: 'item-2', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T11:30:00.000Z', cli: 'claude', session: 'lead-2', actor: 'term_lead_2', role: 'lead', branch: 'feat-2', item: 'item-2', action: 'commit', detail: 'wip' },
    { t: '2026-11-10T12:00:00.000Z', cli: 'claude', session: 'disp-shared', actor: 'term_disp', role: 'dispatcher', branch: 'main', item: 'item-2', action: 'merge', detail: 'PR 11 merged 2026-11-10' },
    { t: '2026-11-10T13:00:00.000Z', cli: 'claude', session: '', actor: 'term_lead_3', role: 'lead', branch: 'feat-3', item: 'item-no-sess', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T14:00:00.000Z', cli: 'claude', session: '', actor: 'term_disp', role: 'dispatcher', branch: 'main', item: 'item-no-sess', action: 'backlog:drop', detail: 'dropped' },
  ]);

  putTranscript(transcriptRoot, 'proj', 'disp-shared', [
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T09:10:00.000Z', sessionId: 'disp-shared' },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T11:10:00.000Z', sessionId: 'disp-shared' },
  ]);
  putTranscript(transcriptRoot, 'proj', 'lead-1', [
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-10T09:45:00.000Z', sessionId: 'lead-1' },
  ]);

  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: () => null,
    frameworkProject: 'luna-bank-framework',
    transcriptRoot,
  });

  const byItem = Object.fromEntries(rows.map(r => [r.item, r]));
  assert.deepEqual(byItem['item-1'].sessions, ['lead-1']);
  assert.equal(byItem['item-1'].dispatcherSession, 'disp-shared');
  assert.equal(byItem['item-1'].ownerTurns, 2);

  assert.deepEqual(byItem['item-2'].sessions, ['lead-2']);
  assert.equal(byItem['item-2'].dispatcherSession, 'disp-shared');
  assert.equal(byItem['item-2'].ownerTurns, 1);

  assert.deepEqual(byItem['item-no-sess'].sessions, []);
  assert.equal(byItem['item-no-sess'].dispatcherSession, null);
});

test('passes ROOT as cwd to commitCount and returns commits null when project differs from framework project', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();
  const fw = repoProject(ROOT);
  assert.ok(fw, 'framework project name should resolve');

  putLedger(bank, fw, '2026-11', [
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'd1', actor: 'term_1', role: 'lead', branch: 'b1', item: 'fw-item', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'd1', actor: 'term_d', role: 'dispatcher', branch: 'main', item: 'fw-item', action: 'merge', detail: 'PR 42 merged 2026-11-10' },
  ]);
  putLedger(bank, 'other-project', '2026-11', [
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'd2', actor: 'term_2', role: 'lead', branch: 'b2', item: 'other-item', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'd2', actor: 'term_d', role: 'dispatcher', branch: 'main', item: 'other-item', action: 'merge', detail: 'PR 42 merged 2026-11-10' },
  ]);

  const calls = [];
  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: (pr, cwd) => { calls.push({ pr, cwd }); return 7; },
    transcriptRoot,
  });

  const byItem = Object.fromEntries(rows.map(r => [r.item, r]));
  assert.deepEqual(calls, [{ pr: 42, cwd: ROOT }]);
  assert.equal(byItem['fw-item'].commits, 7);
  assert.equal(byItem['other-item'].commits, null);
});

test('skips runs whose handoff or end timestamp does not parse', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();

  putLedger(bank, 'alpha', '2026-11', [
    { t: 'not-a-date', cli: 'claude', session: 'd1', actor: 't1', role: 'lead', branch: 'b1', item: 'bad-handoff', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'd1', actor: 'td', role: 'dispatcher', branch: 'main', item: 'bad-handoff', action: 'merge', detail: 'PR 1 merged 2026-11-10' },
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'd2', actor: 't2', role: 'lead', branch: 'b2', item: 'bad-end', action: 'dispatch', detail: 'lead' },
    { t: 'not-a-date', cli: 'claude', session: 'd2', actor: 'td', role: 'dispatcher', branch: 'main', item: 'bad-end', action: 'backlog:drop', detail: 'drop' },
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'd3', actor: 't3', role: 'lead', branch: 'b3', item: 'good-run', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'd3', actor: 'td', role: 'dispatcher', branch: 'main', item: 'good-run', action: 'backlog:drop', detail: 'drop' },
  ]);

  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: () => null,
    frameworkProject: 'alpha',
    transcriptRoot,
  });

  assert.deepEqual(rows.map(r => r.item), ['good-run']);
  assert.equal(rows[0].week, '2026-W46');
});

test('excludes sessions from unregistered roles such as restarted dispatcher merge events with role ?', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();

  putLedger(bank, 'alpha', '2026-11', [
    { t: '2026-11-10T09:00:00.000Z', cli: 'claude', session: 'disp-1', actor: 'term_lead', role: 'lead', branch: 'feat-r', item: 'item-restart', action: 'dispatch', detail: 'lead' },
    { t: '2026-11-10T09:15:00.000Z', cli: 'claude', session: 'lead-1', actor: 'term_lead', role: 'lead', branch: 'feat-r', item: 'item-restart', action: 'commit', detail: 'wip' },
    { t: '2026-11-10T09:30:00.000Z', cli: 'claude', session: 'worker-1', actor: 'term_worker', role: 'implementer', branch: 'feat-r', item: 'item-restart', action: 'commit', detail: 'impl' },
    { t: '2026-11-10T09:45:00.000Z', cli: 'claude', session: 'unreg-empty', actor: '?', role: '', branch: 'main', item: 'item-restart', action: 'backlog:status', detail: 'check' },
    { t: '2026-11-10T10:00:00.000Z', cli: 'claude', session: 'disp-restarted', actor: '?', role: '?', branch: 'main', item: 'item-restart', action: 'merge', detail: 'PR 50 merged 2026-11-10' },
  ]);

  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: () => null,
    frameworkProject: 'alpha',
    transcriptRoot,
  });

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].sessions, ['lead-1', 'worker-1']);
  assert.equal(rows[0].dispatcherSession, 'disp-1');
});
