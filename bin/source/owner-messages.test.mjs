import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../testkit.mjs';
import { ownWords, isOwnerMessage, filterOwnerMessages, readOwnerMessages } from './owner-messages.mjs';

test('ownWords strips Orca notes and keeps the owner words after them', () => {
  assert.equal(ownWords('[Orca: handoff from x]\nplease fix Y'), 'please fix Y');
  assert.equal(ownWords('[Orca: msg from bot] do Z'), 'do Z');
  assert.equal(ownWords('[Orca: only a note]'), '');
  assert.equal(ownWords('prefix [Orca: note] suffix'), 'prefix  suffix');
  assert.equal(ownWords('keep this <system-reminder>noise</system-reminder> out'), 'keep this  out');
  assert.equal(ownWords('Original human instruction (from x):\nthe real request'), 'the real request');
});

test('bot mail and templates are not owner messages', () => {
  assert.equal(isOwnerMessage('[Orca: note only]'), false);
  assert.equal(isOwnerMessage('[Request from bot]\nplease do x'), false);
  assert.equal(isOwnerMessage('From: ORCA_abc\nhello'), false);
  assert.equal(isOwnerMessage('worker_done id=1'), false);
  assert.equal(isOwnerMessage('TASK_ID=3 do the thing'), false);
  assert.equal(isOwnerMessage('You have 1 orchestration message'), false);
  assert.equal(isOwnerMessage('Read ~/bank/x.md and follow it'), false);
  assert.equal(isOwnerMessage('fix the flaky test please'), true);
  assert.equal(isOwnerMessage('[Orca: msg from bot]\nowner fix this'), true);
});

test('same long opening across three sessions is dropped as template; two are kept', () => {
  const opener = 'Please always check the deployment pipeline status before you open any pull request for our team';
  assert.ok(opener.length >= 80);
  const row = (sid, ms, msg) => ({ ms, cli: 'claude', sid, cwd: '/r', before: '', msg });
  const three = filterOwnerMessages([
    row('a', 1000, `${opener} one`),
    row('b', 2000, `${opener} two`),
    row('c', 3000, `${opener} three`),
  ]);
  assert.equal(three.length, 0);
  const two = filterOwnerMessages([
    row('a', 1000, `${opener} one`),
    row('b', 2000, `${opener} two`),
  ]);
  assert.equal(two.length, 2);
  assert.deepEqual(two.map(m => m.n), [1, 2]);
  assert.equal(two[0].msg, `${opener} one`);
  const short = filterOwnerMessages([row('a', 1000, 'do X'), row('b', 1000, 'do X')]);
  assert.equal(short.length, 1);
  assert.equal(short[0].msg, 'do X');
});

test('filterOwnerMessages keeps owner words past 900 characters', () => {
  const head = 'please keep the deployment checklist in mind. '.repeat(25);
  const tail = 'never push without asking me first';
  const text = `${head}${tail}`;
  assert.ok(text.indexOf(tail) > 900);
  const msgs = filterOwnerMessages([{ ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '', msg: text }]);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].msg, text);
  assert.ok(msgs[0].msg.endsWith(tail));
});

test('readOwnerMessages throws when the opencode database cannot be read', () => {
  const base = tmp('owner-msg-bad-');
  const db = join(base, 'opencode.db');
  writeFileSync(db, 'not a database\n');
  assert.throws(() => readOwnerMessages({
    inGroup: () => true,
    claudeRoots: [],
    opencodeDb: db,
    agyDirPath: join(base, 'agy'),
  }), /owner messages: .*opencode\.db/);
});

test('readOwnerMessages throws when the opencode database directory is unreadable', t => {
  const base = tmp('owner-msg-dir-');
  const dir = join(base, 'opencode');
  mkdirSync(dir, { recursive: true });
  const db = join(dir, 'opencode.db');
  writeFileSync(db, 'not a database\n');
  chmodSync(dir, 0o000);
  try {
    try { readdirSync(dir); t.skip('directory mode does not deny read'); return; }
    catch {}
    assert.throws(() => readOwnerMessages({
      inGroup: () => true,
      claudeRoots: [],
      opencodeDb: db,
      agyDirPath: join(base, 'agy'),
    }), /owner messages: .*opencode\.db/);
  } finally {
    chmodSync(dir, 0o755);
  }
});

test('readOwnerMessages treats a missing opencode database as no rows', () => {
  const base = tmp('owner-msg-missing-');
  assert.deepEqual(readOwnerMessages({
    inGroup: () => true,
    claudeRoots: [],
    opencodeDb: join(base, 'missing', 'opencode.db'),
    agyDirPath: join(base, 'agy'),
  }), []);
});

test('readOwnerMessages throws when the agy directory is unreadable', t => {
  const base = tmp('owner-msg-agy-dir-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  db.close();
  chmodSync(agy, 0o000);
  try {
    try { readdirSync(agy); t.skip('directory mode does not deny read'); return; }
    catch {}
    assert.throws(() => readOwnerMessages({
      inGroup: () => true,
      claudeRoots: [],
      opencodeDb: join(base, 'missing.db'),
      agyDirPath: agy,
    }), /owner messages: .*conversation_summaries\.db/);
  } finally {
    chmodSync(agy, 0o755);
  }
});

test('readOwnerMessages throws when an agy transcript logs directory is unreadable', t => {
  const base = tmp('owner-msg-agy-logs-');
  const agy = join(base, 'agy');
  mkdirSync(join(agy, 'brain'), { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  db.prepare('insert into conversation_summaries values (?,?,?)').run('c1', JSON.stringify(['/repo']), '');
  db.close();
  const logs = join(agy, 'brain', 'c1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, 'transcript.jsonl'), '');
  chmodSync(logs, 0o000);
  try {
    try { statSync(join(logs, 'transcript.jsonl')); t.skip('directory mode does not deny read'); return; }
    catch {}
    assert.throws(() => readOwnerMessages({
      inGroup: () => true,
      claudeRoots: [],
      opencodeDb: join(base, 'missing.db'),
      agyDirPath: agy,
    }), /owner messages: .*conversation_summaries\.db/);
  } finally {
    chmodSync(logs, 0o755);
  }
});

test('readOwnerMessages treats a missing agy directory as no rows', () => {
  const base = tmp('owner-msg-agy-missing-');
  assert.deepEqual(readOwnerMessages({
    inGroup: () => true,
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: join(base, 'missing-agy'),
  }), []);
});

test('readOwnerMessages skips missing orca profile projects dirs, reads readable profiles, and throws on an unreadable profile', t => {
  const base = tmp('owner-msg-orca-');
  const home = join(base, 'home');
  const profiles = join(home, 'Library', 'Application Support', 'orca', 'claude-profiles');
  const now = Date.now();
  /** @param {string} msg */
  const line = msg => JSON.stringify({ type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', message: { content: msg } }) + '\n';
  const ok = join(profiles, 'p1', 'home', 'projects', 'r');
  mkdirSync(ok, { recursive: true });
  writeFileSync(join(ok, 's.jsonl'), line('owner words from readable profile'));
  mkdirSync(join(profiles, 'no-projects', 'home'), { recursive: true });
  const opts = {
    inGroup: () => true,
    sinceMs: 0,
    untilMs: Date.now() + 864e5,
    opencodeDb: join(base, 'none.db'),
    agyDirPath: join(base, 'agy'),
    home,
  };
  const prevClaude = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(base, 'no-claude');
  try {
    assert.deepEqual(readOwnerMessages(opts).map(m => m.msg), ['owner words from readable profile']);
    const lockedRoot = join(profiles, 'p2', 'home', 'projects', 'r');
    mkdirSync(lockedRoot, { recursive: true });
    writeFileSync(join(lockedRoot, 's.jsonl'), line('owner words from locked profile'));
    const lockedProfile = join(profiles, 'p2');
    chmodSync(lockedProfile, 0o000);
    try {
      try { statSync(join(lockedRoot, 's.jsonl')); t.skip('directory mode does not deny read'); return; }
      catch {}
      assert.throws(() => readOwnerMessages(opts), /owner messages/);
    } finally {
      chmodSync(lockedProfile, 0o755);
    }
  } finally {
    if (prevClaude === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = prevClaude;
  }
});

test('readOwnerMessages throws when an in-group agy transcript is missing and reads it once it appears', () => {
  const base = tmp('owner-msg-agy-transcript-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  db.prepare('insert into conversation_summaries values (?,?,?)').run('c1', JSON.stringify(['/repo']), '');
  db.prepare('insert into conversation_summaries values (?,?,?)').run('c2', JSON.stringify(['/other']), '');
  db.close();
  const opts = {
    inGroup: (/** @type {string} */ cwd) => cwd === '/repo',
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
  };
  assert.throws(() => readOwnerMessages(opts), /owner messages/);
  const logs = join(agy, 'brain', 'c1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, 'transcript.jsonl'), JSON.stringify({ type: 'USER_INPUT', created_at: new Date(Date.now() - 60000).toISOString(), content: 'please keep the guide short' }) + '\n');
  const msgs = readOwnerMessages({ ...opts, sinceMs: 0, untilMs: Date.now() + 864e5 });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].msg, 'please keep the guide short');
  assert.equal(msgs[0].cli, 'agy');
});

test('readOwnerMessages reads owner words from a Claude transcript', () => {
  const base = tmp('owner-msg-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const records = [
    { type: 'assistant', timestamp: new Date(now - 120000).toISOString(), cwd: '/repo', message: { content: 'assistant says hi' } },
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', message: { content: '[Orca: msg from bot]\nowner fix this' } },
  ];
  writeFileSync(join(dir, 's.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
  const msgs = readOwnerMessages({
    inGroup: () => true,
    sinceMs: 0,
    untilMs: Date.now() + 864e5,
    claudeRoots: [root],
    opencodeDb: join(base, 'none.db'),
    agyDirPath: join(base, 'agy'),
  });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].msg, 'owner fix this');
  assert.equal(msgs[0].before, 'assistant says hi');
  assert.equal(msgs[0].cli, 'claude');
});
