import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { utimesSync } from 'node:fs';
import { tmp, mkput, mkbank } from '../testkit.mjs';
import { today } from '../infra/time.mjs';
import * as K from './audit-knowledge-measures.mjs';

const put = mkput(0);
const DAY = 864e5, NOW = Date.now();
const ago = d => today(new Date(NOW - d * DAY));
const iso = d => new Date(NOW - d * DAY).toISOString();
const note = (created, summary, extra = '') => `---\nsource: src/a.ts\ncreated: ${created}\n${summary === null ? '' : `summary: ${summary}\n`}${extra}---\nbody\n`;
const by = (rows, suffix) => rows.find(r => r.suffix === suffix);

function fixtureBank() {
  const bank = mkbank();
  put(bank, 'knowledge/alpha/new.md', note(ago(2), 'short'));
  put(bank, 'knowledge/alpha/old.md', note(ago(40), 'x'.repeat(81)));
  put(bank, 'knowledge/alpha/nosum.md', note(ago(3), null));
  put(bank, 'knowledge/alpha/dead.md', note(ago(60), 'gone', `invalid_at: ${ago(1)}\n`));
  put(bank, 'knowledge/beta/b.md', note(ago(1), 'fine'));
  return bank;
}

test('knowledge notes: created and invalidated in the last week and summary defects, split by scope', () => {
  const ctx = { bank: fixtureBank(), now: NOW };
  const created = K.createdPerWeek(ctx), inval = K.invalidatedPerWeek(ctx), defects = K.summaryDefects(ctx);
  assert.deepEqual([by(created, 'alpha').value, by(created, 'alpha').n, by(created, 'beta').value], [2, 4, 1]);
  assert.deepEqual([by(inval, 'alpha').value, by(inval, 'beta').value], [1, 0]);
  assert.deepEqual([by(defects, 'alpha').value, by(defects, 'alpha').n, by(defects, 'beta').value], [2 / 3, 3, 0]);
});

const line = o => JSON.stringify(o);
const use = (id, name, input, ts) => line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, text) => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });

function claudeRoot(bank) {
  const root = tmp(), cwd = tmp();
  const head = line({ type: 'user', sessionId: 's1', cwd, timestamp: iso(1), message: { role: 'user', content: 'go' } });
  put(root, 'projects/-p/s1.jsonl', [
    head,
    use('a', 'Bash', { command: 'node bin/bank.mjs search foo' }, iso(1)), result('a', 'knowledge/alpha/new.md\tfts\t...'),
    use('b', 'Bash', { command: 'node bin/bank.mjs search bar' }, iso(1)), result('b', '# no matches'),
    use('c', 'Bash', { command: 'echo "bank.mjs search quoted"' }, iso(1)), result('c', 'x'),
    use('d', 'Read', { file_path: join(bank, 'knowledge/alpha/new.md') }, iso(1)),
    use('e', 'Read', { file_path: '/elsewhere/knowledge/alpha/old.md' }, iso(1)),
  ].join('\n') + '\n');
  return join(root, 'projects');
}

test('transcript measures: Claude Code search calls, zero-hit share, note reads and unread notes; opencode and pi named missing', () => {
  const bank = fixtureBank();
  const ctx = { bank, now: NOW, knowledge: { claudeRoot: claudeRoot(bank), opencodeDb: join(tmp(), 'none.db') } };
  const calls = K.searchCallsPerSession(ctx), zero = K.searchZeroHitShare(ctx), reads = K.readCount(ctx), unread = K.unreadNotes(ctx);
  assert.deepEqual([by(calls, 'claude-code').value, by(calls, 'claude-code').n], [2, 1]);
  assert.equal(by(zero, 'claude-code').value, 0.5);
  assert.equal(by(reads, 'claude-code').value, 1);
  assert.deepEqual([by(unread, 'claude-code').value, by(unread, 'claude-code').n], [3, 4]);
  for (const r of [calls, zero, reads, unread]) {
    assert.deepEqual([by(r, 'opencode').value, by(r, 'opencode').missing], [null, ['source']]);
    assert.deepEqual([by(r, 'pi').value, by(r, 'pi').missing], [null, ['pi']]);
  }
});

test('transcript measures: opencode DB tool calls of session_message feed the same measures', async () => {
  const bank = fixtureBank(), dbFile = join(tmp(), 'opencode.db');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE session_v2 (id text PRIMARY KEY, directory text, parent_id text); CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, time_created integer, data text)');
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?)').run('ses_1', tmp(), null);
  const tool = (name, input, text) => ({ type: 'tool', name, state: { status: 'completed', input, content: [{ type: 'text', text }] } });
  const data = { content: [tool('shell', { command: 'node bin/bank.mjs search zed' }, '# no matches'), tool('read', { path: join(bank, 'knowledge/beta/b.md') }, 'x')] };
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)').run('m1', 'ses_1', 'assistant', NOW - DAY, JSON.stringify(data));
  db.close();
  const ctx = { bank, now: NOW, knowledge: { claudeRoot: join(tmp(), 'absent'), opencodeDb: dbFile } };
  assert.equal(by(K.searchZeroHitShare(ctx), 'opencode').value, 1);
  assert.equal(by(K.readCount(ctx), 'opencode').value, 1);
  assert.equal(by(K.unreadNotes(ctx), 'opencode').value, 3);
  assert.deepEqual(by(K.readCount(ctx), 'claude-code').missing, ['source']);
});

test('unread notes: a transcript older than the window still proves the history reaches back', () => {
  const bank = fixtureBank(), root = tmp();
  const old = new Date(NOW - 400 * DAY);
  put(root, 'projects/-p/old1.jsonl', line({ type: 'user', sessionId: 'old1', cwd: tmp(), timestamp: old.toISOString(), message: { role: 'user', content: 'go' } }) + '\n');
  utimesSync(join(root, 'projects/-p/old1.jsonl'), old, old);
  const ctx = { bank, now: NOW, knowledge: { claudeRoot: join(root, 'projects'), opencodeDb: join(tmp(), 'none.db') } };
  assert.deepEqual(by(K.unreadNotes(ctx), 'claude-code').missing, []);
});
