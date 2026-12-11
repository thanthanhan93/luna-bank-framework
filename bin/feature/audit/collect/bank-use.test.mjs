import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmp, mkput, mkbank } from '../../../testkit.mjs';
import { today } from '../../../infra/time.mjs';
import { isoWeek, dayOf } from '../../../entity/period.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import { DatabaseSync } from 'node:sqlite';
import collector from './bank-use.mjs';

const put = mkput(0), DAY = 864e5, NOW = new Date(today() + 'T12:00:00').getTime();
/** @param {number} d */
const iso = d => new Date(NOW - d * DAY).toISOString();
/** @param {unknown} o */
const line = o => JSON.stringify(o);
/**
 * @param {string} id
 * @param {string} name
 * @param {Record<string, unknown>} input
 * @param {string} ts
 */
const use = (id, name, input, ts) => line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
/**
 * @param {string} id
 * @param {string} text
 */
const result = (id, text) => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });

/**
 * @param {string} bank
 * @param {number} days
 */
function transcripts(bank, days) {
  const root = tmp(), cwd = tmp();
  put(root, 'projects/-p/s1.jsonl', [
    line({ type: 'user', sessionId: 's1', cwd, timestamp: iso(days), message: { role: 'user', content: 'go' } }),
    use('a', 'Bash', { command: 'node bin/bank.mjs search foo' }, iso(days)), result('a', 'knowledge/alpha/new.md\tfts'),
    use('b', 'Bash', { command: 'node bin/bank.mjs search bar' }, iso(days)), result('b', '# no matches'),
    use('c', 'Bash', { command: 'node bin/bank.mjs search pending' }, iso(days)),
    use('d', 'Read', { file_path: join(bank, 'knowledge/alpha/new.md') }, iso(days)),
    use('e', 'Read', { file_path: '/elsewhere/knowledge/alpha/old.md' }, iso(days)),
  ].join('\n') + '\n');
  return join(root, 'projects');
}
/**
 * @param {string} bank
 * @param {string} root
 * @param {Array<{ kind: string, key: string }>} [history]
 */
const ctx = (bank, root, history = []) => ({ bank, now: NOW, history, root, opencodeDb: join(tmp(), 'none.db') });

test('bank-use: one row per session of an ended week with search counts and bank-relative reads', async () => {
  const bank = mkbank(), rows = await collector.collect(ctx(bank, transcripts(bank, 10)));
  assert.equal(rows.length, 1);
  const { week, ...rest } = rows[0];
  /** @type {Record<string, unknown>} */
  const f = rest;
  delete f.kind;
  assert.equal(week, isoWeek(new Date(iso(10))));
  assert.equal(f.day, dayOf(Date.parse(iso(10))), 'the day of the last message');
  assert.deepEqual([f.platform, f.session, f.searches, f.reads], ['claude-code', 's1', { calls: 3, known: 2, zero: 1 }, ['knowledge/alpha/new.md']]);
  assert.deepEqual(checkRow('bank-use', f), []);
});

test('bank-use: a session in the current week and a session already in the history give no row', async () => {
  const bank = mkbank(), root = transcripts(bank, 0);
  assert.deepEqual(await collector.collect(ctx(bank, root)), []);
  const old = transcripts(bank, 10);
  assert.deepEqual(await collector.collect(ctx(bank, old, [{ kind: 'bank-use', key: 'claude-code|s1' }])), []);
});

/**
 * @param {string} id
 * @param {string} command
 * @param {string} status
 * @param {string} [text]
 */
const shell = (id, command, status, text) => ({ type: 'tool', name: 'shell', state: { status, input: { command }, content: text === undefined ? [] : [{ text }] }, id });
/** @param {string} path */
const readTool = path => ({ type: 'tool', name: 'read', state: { status: 'completed', input: { path }, content: [] } });
/**
 * @param {Array<[string, string, string | null]>} sessions
 * @param {Array<[string, number, unknown[]]>} messages
 */
function ocDb(sessions, messages) {
  const file = join(tmp(), 'opencode.db'), db = new DatabaseSync(file);
  db.exec('CREATE TABLE session_v2 (id text PRIMARY KEY, directory text, parent_id text); CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, time_created integer, data text)');
  for (const s of sessions) db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?)').run(...s);
  messages.forEach(([sid, t, content], i) => db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)').run(`m${i}`, sid, 'assistant', NOW - t * DAY, JSON.stringify({ content })));
  db.close();
  return file;
}
/**
 * @param {string} bank
 * @param {string} opencodeDb
 * @param {Array<{ kind: string, key: string }>} [history]
 */
const ocCtx = (bank, opencodeDb, history = []) => ({ bank, now: NOW, history, root: join(tmp(), 'none'), opencodeDb });

test('bank-use opencode: null-result search counts in calls not known; week is the last message; child folds into parent', async () => {
  const bank = mkbank(), dir = tmp();
  const db = ocDb([['p', dir, null], ['c', dir, 'p']], [
    ['p', 20, [shell('a', 'node bin/bank.mjs search foo', 'completed', 'x\tfts')]],
    ['p', 10, [shell('b', 'node bin/bank.mjs search bar', 'running'), readTool(join(bank, 'knowledge/alpha/new.md'))]],
    ['c', 9, [shell('c', 'node bin/bank.mjs search baz', 'completed', '# no matches')]],
  ]);
  const rows = await collector.collect(ocCtx(bank, db));
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].platform, rows[0].session, rows[0].searches, rows[0].reads], ['opencode', 'p', { calls: 3, known: 2, zero: 1 }, ['knowledge/alpha/new.md']]);
  assert.equal(rows[0].week, isoWeek(new Date(iso(9))));
  assert.equal(rows[0].day, dayOf(Date.parse(iso(9))));
});

test('bank-use opencode: written and current-week sessions give no row', async () => {
  const bank = mkbank(), dir = tmp();
  const db = ocDb([['p', dir, null], ['q', dir, null]], [['p', 10, [shell('a', 'bank search x', 'completed', 'y')]], ['q', 0, [shell('b', 'bank search x', 'completed', 'y')]]]);
  assert.deepEqual(await collector.collect(ocCtx(bank, db, [{ kind: 'bank-use', key: 'opencode|p' }])), []);
});

test('bank-use opencode: messages of a child in a temp directory are dropped, the parent outside temp stays', async () => {
  const bank = '/nonexistent-bank', outside = '/nonexistent-outside', inTmp = tmp();
  const db = ocDb([['p', outside, null], ['c', inTmp, 'p']], [
    ['p', 10, [shell('a', 'bank search one', 'completed', 'y')]],
    ['c', 9, [shell('b', 'bank search two', 'completed', 'y')]],
  ]);
  const rows = await collector.collect(ocCtx(bank, db));
  assert.deepEqual(rows.map(r => r.searches.calls), [1]);
});
