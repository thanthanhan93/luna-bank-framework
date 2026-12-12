import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { ROOT } from '../../../infra/roots.mjs';
import { project as repoProject } from '../../../infra/git.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import collector from './orca-run.mjs';

/**
 * @param {string} bank
 * @param {string} proj
 * @param {string} month
 * @param {Array<Record<string, unknown>>} rows
 */
const putLedger = (bank, proj, month, rows) => {
  const dir = join(bank, 'work', proj, 'ledger');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${month}.jsonl`), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
};

/**
 * @param {string} root
 * @param {string} slug
 * @param {string} sessionId
 * @param {Array<Record<string, unknown>>} records
 */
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

  /** @type {Array<{ pr: number, cwd: string }>} */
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

test('collects direct-dispatched worker runs, ignores post-merge origin/main hooks, and ends runs on backlog:done', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();

  putLedger(bank, 'alpha', '2026-11', [
    { t: '2026-11-27T04:39:05.000Z', cli: 'opencode', session: 'disp-1', actor: 'term_impl_1', role: 'implementer', branch: 'main', item: 'direct-pr', action: 'dispatch', detail: 'implementer' },
    { t: '2026-11-27T04:42:55.000Z', cli: 'agy', session: 'agy-1', actor: 'term_impl_1', role: 'implementer', branch: 'direct-pr', item: 'direct-pr', action: 'commit', detail: '9021edde fix' },
    { t: '2026-11-27T04:43:37.000Z', cli: 'opencode', session: 'disp-1', actor: 'term_rev_1', role: 'reviewer', branch: 'main', item: 'direct-pr', action: 'dispatch', detail: 'reviewer' },
    { t: '2026-11-27T04:47:42.000Z', cli: 'opencode', session: 'disp-1', actor: 'term_disp', role: '?', branch: 'direct-pr', item: 'direct-pr', action: 'merge', detail: '5ab1c6b0 merge origin/main' },
    { t: '2026-11-27T04:51:18.000Z', cli: 'opencode', session: 'disp-1', actor: 'term_disp', role: '?', branch: 'direct-pr', item: 'direct-pr', action: 'merge', detail: 'PR 661 merged 2026-11-27' },

    { t: '2026-11-27T05:00:00.000Z', cli: 'opencode', session: 'disp-1', actor: 'term_impl_2', role: 'implementer', branch: 'main', item: 'still-open', action: 'dispatch', detail: 'implementer' },
    { t: '2026-11-27T05:05:00.000Z', cli: 'opencode', session: 'disp-1', actor: 'term_disp', role: '?', branch: 'still-open', item: 'still-open', action: 'merge', detail: '7ed797e1 merge origin/main' },

    { t: '2026-11-26T09:20:00.000Z', cli: 'claude', session: 'disp-2', actor: 'term_impl_3', role: 'implementer', branch: 'feat-d', item: 'closed-done', action: 'dispatch', detail: 'implementer' },
    { t: '2026-11-26T10:00:00.000Z', cli: 'opencode', session: 'disp-3', actor: 'term_disp', role: '?', branch: 'main', item: 'closed-done', action: 'backlog:done', detail: 'closed by hand' },
  ]);

  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: pr => (pr === 661 ? 2 : null),
    frameworkProject: 'alpha',
    transcriptRoot,
  });

  const byItem = Object.fromEntries(rows.map(r => [r.item, r]));
  assert.deepEqual(Object.keys(byItem).sort(), ['closed-done', 'direct-pr']);
  assert.equal(byItem['direct-pr'].end, 'merge');
  assert.equal(byItem['direct-pr'].pr, 661);
  assert.equal(byItem['direct-pr'].commits, 2);
  assert.equal(byItem['direct-pr'].endedAt, '2026-11-27T04:51:18.000Z');
  assert.deepEqual(byItem['direct-pr'].sessions, ['agy-1']);
  assert.equal(byItem['direct-pr'].dispatcherSession, 'disp-1');

  assert.equal(byItem['closed-done'].end, 'done');
  assert.equal(byItem['closed-done'].pr, null);
  assert.equal(byItem['closed-done'].commits, null);
});

test('counts opencode and agy human ownerTurns while excluding Orca automated prompts', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();
  const agyRoot = tmp();
  const { DatabaseSync } = await import('node:sqlite');
  const opencodeDb = join(tmp(), 'opencode.db');

  const db = new DatabaseSync(opencodeDb);
  db.exec('CREATE TABLE session_v2 (id text PRIMARY KEY)');
  db.exec('CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, data text)');
  db.prepare('INSERT INTO session_v2 (id) VALUES (?)').run('ses_disp_1');
  const ins = db.prepare('INSERT INTO session_message (id, session_id, type, seq, time_created, data) VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('m1', 'ses_disp_1', 'user', 1, Date.parse('2026-11-27T04:30:00.000Z'), JSON.stringify({ text: 'before run' }));
  ins.run('m2', 'ses_disp_1', 'user', 2, Date.parse('2026-11-27T04:43:00.000Z'), JSON.stringify({ text: '\nYou have 1 orchestration message. Run `orca orchestration check --terminal term_d`.\n' }));
  ins.run('m3', 'ses_disp_1', 'user', 3, Date.parse('2026-11-27T04:51:00.000Z'), JSON.stringify({ text: 'merge' }));
  db.close();

  const agyLogDir = join(agyRoot, 'brain', 'agy-worker-1', '.system_generated', 'logs');
  mkdirSync(agyLogDir, { recursive: true });
  writeFileSync(join(agyLogDir, 'transcript.jsonl'), [
    { type: 'USER_INPUT', created_at: '2026-11-27T04:39:10.000Z', content: '<USER_REQUEST>\nYou are working inside Orca, a multi-agent IDE. You are a dispatched worker.\nTask' },
    { type: 'USER_INPUT', created_at: '2026-11-27T04:40:00.000Z', content: '<USER_REQUEST>\nYou have 1 orchestration message. Run `orca orchestration check --terminal term_w`.' },
    { type: 'USER_INPUT', created_at: '2026-11-27T04:41:00.000Z', content: '<USER_REQUEST>\ncheck edge case please' },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');

  putLedger(bank, 'alpha', '2026-11', [
    { t: '2026-11-27T04:39:05.000Z', cli: 'opencode', session: 'ses_disp_1', actor: 'term_w', role: 'implementer', branch: 'main', item: 'oc-agy', action: 'dispatch', detail: 'implementer' },
    { t: '2026-11-27T04:42:55.000Z', cli: 'agy', session: 'agy-worker-1', actor: 'term_w', role: 'implementer', branch: 'oc-agy', item: 'oc-agy', action: 'commit', detail: 'abc fix' },
    { t: '2026-11-27T04:51:18.000Z', cli: 'opencode', session: 'ses_disp_1', actor: 'term_d', role: '?', branch: 'oc-agy', item: 'oc-agy', action: 'merge', detail: 'PR 661 merged 2026-11-27' },
  ]);

  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: () => 1,
    frameworkProject: 'alpha',
    transcriptRoot,
    opencodeDb,
    agyRoot,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].ownerTurns, 2);
});

test('excludes Orca automated prompts with origin.kind=human from Claude ownerTurns', async () => {
  const bank = tmp();
  const transcriptRoot = tmp();

  putLedger(bank, 'alpha', '2026-11', [
    { t: '2026-11-26T09:00:00.000Z', cli: 'claude', session: 'cl-disp', actor: 'term_w', role: 'implementer', branch: 'feat-cl', item: 'cl-auto', action: 'dispatch', detail: 'implementer' },
    { t: '2026-11-26T10:00:00.000Z', cli: 'claude', session: 'cl-disp', actor: 'term_d', role: '?', branch: 'main', item: 'cl-auto', action: 'merge', detail: 'PR 700 merged 2026-11-26' },
  ]);

  putTranscript(transcriptRoot, 'proj', 'cl-disp', [
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-26T09:10:00.000Z', sessionId: 'cl-disp', message: { content: '\nYou have 1 orchestration message. Run `orca orchestration check --terminal term_d`.\n' } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-26T09:20:00.000Z', sessionId: 'cl-disp', message: { content: [{ type: 'text', text: 'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.\nTask' }] } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-26T09:30:00.000Z', sessionId: 'cl-disp', message: { content: 'ship it' } },
  ]);

  const rows = await collector.collect({
    bank,
    history: [],
    commitCount: () => 1,
    frameworkProject: 'alpha',
    transcriptRoot,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].ownerTurns, 1);
});

/** @param {string} t @param {string} item @param {string} action @param {Record<string, unknown>} [extra] */
const ev = (t, item, action, extra = {}) => ({ t, cli: 'claude', session: 'disp', actor: 'term_disp', role: '?', branch: 'main', item, action, detail: '', ...extra });
/** @param {string} t @param {string} item */
const dispatch = (t, item) => ev(t, item, 'dispatch', { role: 'implementer', actor: 'term_impl', detail: 'implementer' });
/** @param {string} t @param {string} item @param {string} session */
const workerCommit = (t, item, session) => ev(t, item, 'commit', { role: 'implementer', session, actor: 'term_impl', detail: 'abc1234 work' });

test('a drop and re-dispatch between first dispatch and merge stay one run from the first dispatch to the merge, with sessions of both dispatches', async () => {
  const bank = tmp();
  putLedger(bank, 'alpha', '2026-11', [
    dispatch('2026-11-23T09:00:00.000Z', 'redispatched'),
    workerCommit('2026-11-23T10:00:00.000Z', 'redispatched', 'w1'),
    ev('2026-11-24T09:00:00.000Z', 'redispatched', 'backlog:drop', { detail: 'parked' }),
    dispatch('2026-11-26T09:00:00.000Z', 'redispatched'),
    workerCommit('2026-11-26T10:00:00.000Z', 'redispatched', 'w2'),
    ev('2026-11-27T09:00:00.000Z', 'redispatched', 'merge', { detail: 'PR 700 merged 2026-11-27' }),
  ]);
  const rows = await collector.collect({ bank, history: [], commitCount: () => null, frameworkProject: 'alpha', transcriptRoot: tmp() });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].end, rows[0].handoffAt, rows[0].endedAt, rows[0].pr], ['merge', '2026-11-23T09:00:00.000Z', '2026-11-27T09:00:00.000Z', 700]);
  assert.deepEqual([...rows[0].sessions].sort(), ['w1', 'w2']);
});

test('an item dropped and never merged afterwards ends at its first drop, even if re-dispatched later', async () => {
  const bank = tmp();
  putLedger(bank, 'alpha', '2026-11', [
    dispatch('2026-11-23T09:00:00.000Z', 'dropped-twice'),
    workerCommit('2026-11-23T10:00:00.000Z', 'dropped-twice', 'w1'),
    ev('2026-11-24T09:00:00.000Z', 'dropped-twice', 'backlog:drop', { detail: 'parked' }),
    dispatch('2026-11-26T09:00:00.000Z', 'dropped-twice'),
    workerCommit('2026-11-26T10:00:00.000Z', 'dropped-twice', 'w2'),
    ev('2026-11-27T09:00:00.000Z', 'dropped-twice', 'backlog:drop', { detail: 'parked again' }),
  ]);
  const rows = await collector.collect({ bank, history: [], commitCount: () => null, frameworkProject: 'alpha', transcriptRoot: tmp() });
  assert.deepEqual(rows.map(r => [r.end, r.endedAt, r.sessions]), [['drop', '2026-11-24T09:00:00.000Z', ['w1']]]);
});

test('a backlog:done before any merge still ends the run at the done', async () => {
  const bank = tmp();
  putLedger(bank, 'alpha', '2026-11', [
    dispatch('2026-11-23T09:00:00.000Z', 'done-first'),
    ev('2026-11-24T09:00:00.000Z', 'done-first', 'backlog:done'),
    ev('2026-11-25T09:00:00.000Z', 'done-first', 'merge', { detail: 'PR 701 merged 2026-11-25' }),
  ]);
  const rows = await collector.collect({ bank, history: [], commitCount: () => null, frameworkProject: 'alpha', transcriptRoot: tmp() });
  assert.deepEqual(rows.map(r => [r.end, r.endedAt]), [['done', '2026-11-24T09:00:00.000Z']]);
});

test('a stored drop row is replaced by the merge row of the same run once the merge lands, and a merge row is not rewritten', async () => {
  const bank = tmp();
  const opts = () => ({ bank, history: readHistory(bank), commitCount: () => null, frameworkProject: 'alpha', transcriptRoot: tmp() });
  const first = [
    dispatch('2026-11-23T09:00:00.000Z', 'late-merge'),
    ev('2026-11-24T09:00:00.000Z', 'late-merge', 'backlog:drop', { detail: 'parked' }),
  ];
  putLedger(bank, 'alpha', '2026-11', first);
  appendRows(bank, await collector.collect(opts()));
  assert.deepEqual(readHistory(bank).filter(r => r.kind === 'orca-run').map(r => r.end), ['drop']);

  putLedger(bank, 'alpha', '2026-11', [
    ...first,
    dispatch('2026-11-26T09:00:00.000Z', 'late-merge'),
    ev('2026-11-27T09:00:00.000Z', 'late-merge', 'merge', { detail: 'PR 700 merged 2026-11-27' }),
  ]);
  appendRows(bank, await collector.collect(opts()));
  const merged = readHistory(bank).filter(r => r.kind === 'orca-run');
  assert.deepEqual(merged.map(r => [r.end, r.handoffAt, r.endedAt, r.pr]), [['merge', '2026-11-23T09:00:00.000Z', '2026-11-27T09:00:00.000Z', 700]]);

  assert.deepEqual(await collector.collect(opts()), []);
  assert.deepEqual(readHistory(bank).filter(r => r.kind === 'orca-run'), merged);
});
