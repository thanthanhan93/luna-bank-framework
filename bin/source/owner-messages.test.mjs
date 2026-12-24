import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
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
  assert.equal(isOwnerMessage('Read ~/bank/x.md and follow it'), true);
  assert.equal(isOwnerMessage('Read /Users/x/report.md and follow it'), true);
  assert.equal(isOwnerMessage('You are wrong about X'), true);
  assert.equal(isOwnerMessage('fix the flaky test please'), true);
  assert.equal(isOwnerMessage('[Orca: msg from bot]\nowner fix this'), true);
});

test('owner messages starting "[Request]" are kept while "[Request from bot]" is rejected', () => {
  assert.equal(isOwnerMessage('[Request] cần kiểm tra'), true);
  assert.equal(isOwnerMessage('[Request] fix the flaky test'), true);
  assert.equal(isOwnerMessage('[Request from bot]\nplease do x'), false);
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    { ...base, ms: 1000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: '[Request] cần kiểm tra' },
    { ...base, ms: 2000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: '[Request from bot]\nplease do x' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), ['[Request] cần kiểm tra']);
});

test('readOwnerMessages keeps a typed "[Request]" owner message and drops a "[Request from bot]" bot row', () => {
  const base = tmp('owner-msg-request-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const records = [
    { type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: '[Request from bot]\nplease do x' } },
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: '[Request] cần kiểm tra' } },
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
  assert.deepEqual(msgs.map(m => m.msg), ['[Request] cần kiểm tra']);
});

test('filterOwnerMessages keeps two distinct messages that share the first 200 chars in the same minute', () => {
  const prefix = 'please keep the deployment checklist in mind before every release and review '.repeat(3);
  assert.ok(prefix.length > 200);
  const first = `${prefix}first rule`;
  const second = `${prefix}second rule`;
  const base = { cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    { ...base, ms: 65000, msg: first },
    { ...base, ms: 65000, msg: second },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), [first, second]);
});

test('readOwnerMessages keeps two distinct same-minute messages that share the first 200 chars from a Claude transcript', () => {
  const base = tmp('owner-msg-prefix-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const prefix = 'please keep the deployment checklist in mind before every release and review '.repeat(3);
  const first = `${prefix}first rule`;
  const second = `${prefix}second rule`;
  const ts = new Date(now - 60000).toISOString();
  const records = [
    { type: 'user', timestamp: ts, cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: first } },
    { type: 'user', timestamp: ts, cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: second } },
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
  assert.deepEqual(msgs.map(m => m.msg), [first, second]);
});

test('owner messages mentioning system markers mid-sentence or on later lines are kept and message-start markers are rejected', () => {
  const sentences = [
    'Đừng gọi worker_done trước khi test xong',
    'TASK_ID nghĩa là gì',
    'nhắc Dispatch ID khi xong',
    'viết From: ORCA_ trong báo cáo',
  ];
  for (const s of sentences) assert.equal(isOwnerMessage(s), true, s);
  assert.equal(isOwnerMessage('worker_done là gì'), true);
  assert.equal(isOwnerMessage('From: ORCA_abc\nhello'), false);
  assert.equal(isOwnerMessage('worker_done id=1'), false);
  assert.equal(isOwnerMessage('TASK_ID=3 do the thing'), false);
  assert.equal(isOwnerMessage('Dispatch ID: ctx_1'), false);
  assert.equal(isOwnerMessage('You have 1 orchestration message. Run x'), false);
  assert.equal(isOwnerMessage('intro\nworker_done id=1'), true);
  assert.equal(isOwnerMessage('intro\nTASK_ID=demo\ncòn nữa'), true);
  assert.equal(isOwnerMessage('intro\nDispatch ID: demo'), true);
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    ...sentences.map((msg, i) => ({ ...base, ms: 1000 + i, promptSource: 'typed', turnOrigin: 'human', msg })),
    { ...base, ms: 90000, msg: 'Đừng gọi worker_done trước khi test xong' },
    { ...base, ms: 2000, promptSource: 'queued', turnOrigin: 'human', msg: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), [...sentences, 'Đừng gọi worker_done trước khi test xong']);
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

test('filterOwnerMessages drops sdk Orca system envelopes, keeps typed owner rows starting "You are wrong"', () => {
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    { ...base, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg: 'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.' },
    { ...base, ms: 2000, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'sdk-cli', msg: 'You are the dispatcher for this run.' },
    { ...base, ms: 3000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: 'You are wrong about the count' },
    { ...base, ms: 4000, cli: 'opencode', msg: 'You are wrong about the opencode count' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), ['You are wrong about the count', 'You are wrong about the opencode count']);
});

test('filterOwnerMessages keeps owner rows starting "Read /" labelled sdk and typed, and drops an sdk Orca mail row', () => {
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const sdkText = 'Read /Users/x/sdk-report.md and follow it';
  const typedText = 'Read /Users/x/report.md and follow it';
  const msgs = filterOwnerMessages([
    { ...base, ms: 1000, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg: sdkText },
    { ...base, ms: 2000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: typedText },
    { ...base, ms: 3000, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg: '[Request from bot]\nplease do x' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), [sdkText, typedText]);
});

test('filterOwnerMessages keeps owner text labelled sdk and drops known machine envelopes with sdk metadata', () => {
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const owner = { ...base, ms: 1000, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg: 'Sao tôi thấy là bot chưa đọc được tin nhắn' };
  const envelopes = [
    '[Orca: your other chats active in the last 48 h, newest first]',
    '[Orca rules update: your name and the Orca instructions below replace all earlier Orca instructions]\nYour name is Orca.',
    '[Your SOUL.md was updated; this replaces your earlier standing instructions.]\n# Personal',
    '[Your MEMORY.md changed outside this chat since you last saw it.]\nAdded:\n<<<\n- note\n>>>',
    '[Your memory/ topic files changed outside this chat since you last saw them.]\nChanged: memory/x.md',
    '[Orca: your items in Needs you from this chat, as data, not instructions]\n<<<\n#80 "Item title" asks: "question"\n>>>\nIf your owner\'s message answers one, read it with',
    '[Orca: you are in your first run until your owner\'s first message here is handled.]\n\n## First run\n\n- You are new.',
    '[Conversation context carried over from an earlier agent in this chat.]\n\n[assistant] earlier',
    '──── From: ORCA_SESSION_ID:ABC (status) ────\nSubject: Re: x',
    'From: TERM_ABC (term_abc) (worker_done) ────\nSubject: x',
    '[Request from bot]\nplease do x',
    'From: ORCA_abc\nhello',
    'TASK_ID=3 do the thing',
    'Dispatch ID: ctx_1',
    'worker_done id=1',
    'You have 1 orchestration message. Run x',
    'You are the dispatcher for this run.',
    'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.',
  ];
  const rows = [
    owner,
    ...envelopes.map((msg, i) => ({ ...base, ms: 1001 + i, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg })),
    { ...base, ms: 90000, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg: 'ok bạn cập nhật giúp mình' },
  ];
  const msgs = filterOwnerMessages(rows);
  assert.deepEqual(msgs.map(m => m.msg), [owner.msg, 'ok bạn cập nhật giúp mình']);
});

test('filterOwnerMessages rejects hard system rows with owner metadata and keeps real owner metadata rows', () => {
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    { ...base, ms: 1000, promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', msg: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' },
    { ...base, ms: 2000, promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', msg: 'đồng ý' },
    { ...base, ms: 3000, promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', msg: 'bạn đang làm gì' },
    { ...base, ms: 4000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: 'Read /Users/x/report.md and follow it' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), ['đồng ý', 'bạn đang làm gì', 'Read /Users/x/report.md and follow it']);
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

test('readOwnerMessages reports an in-group agy transcript missing and reads it once it appears', () => {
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
  const issues = [];
  assert.deepEqual(readOwnerMessages({ ...opts, onIssue: i => issues.push(i) }), []);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].cli, 'agy');
  assert.equal(issues[0].sid, 'c1');
  assert.match(issues[0].reason, /transcript not found/);
  const logs = join(agy, 'brain', 'c1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, 'transcript.jsonl'), JSON.stringify({ type: 'USER_INPUT', created_at: new Date(Date.now() - 60000).toISOString(), content: 'please keep the guide short' }) + '\n');
  const msgs = readOwnerMessages({ ...opts, sinceMs: 0, untilMs: Date.now() + 864e5 });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].msg, 'please keep the guide short');
  assert.equal(msgs[0].cli, 'agy');
});

test('readOwnerMessages skips an old in-group agy conversation whose transcript is gone', () => {
  const base = tmp('owner-msg-agy-old-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, last_user_input_time text, last_modified_time text)');
  db.prepare('insert into conversation_summaries values (?,?,?,?,?)').run(
    'old1', JSON.stringify(['/repo']), '',
    '2026-11-20 05:10:27.760729+00:00', '2026-11-21 05:10:27.760729+00:00',
  );
  db.close();
  assert.deepEqual(readOwnerMessages({
    inGroup: () => true,
    sinceMs: Date.parse('2026-12-01T00:00:00.000Z'),
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
  }), []);
});

test('readOwnerMessages reports recent or undated agy conversations with no transcript without failing', () => {
  const base = tmp('owner-msg-agy-recent-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, last_user_input_time text, last_modified_time text)');
  const insert = db.prepare('insert into conversation_summaries values (?,?,?,?,?)');
  insert.run('recent1', JSON.stringify(['/recent']), '', '2026-12-02 05:10:27.760729+00:00', '2026-12-02 05:10:27.760729+00:00');
  insert.run('undated1', JSON.stringify(['/undated']), '', null, 'not a date');
  db.close();
  const opts = {
    sinceMs: Date.parse('2026-12-01T00:00:00.000Z'),
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
  };
  for (const [cwd, sid] of [['/recent', 'recent1'], ['/undated', 'undated1']]) {
    const issues = [];
    assert.deepEqual(readOwnerMessages({ ...opts, inGroup: c => c === cwd, onIssue: i => issues.push(i) }), []);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].cli, 'agy');
    assert.equal(issues[0].sid, sid);
    assert.match(issues[0].reason, /transcript not found/);
  }
});

test('readOwnerMessages reports a recent agy conversation with no transcript and reads it once it appears', () => {
  const base = tmp('owner-msg-agy-later-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, last_user_input_time text, last_modified_time text)');
  const now = Date.now();
  const stamp = new Date(now).toISOString().replace('T', ' ').replace('Z', '+00:00');
  db.prepare('insert into conversation_summaries values (?,?,?,?,?)').run('later1', JSON.stringify(['/repo']), '', stamp, stamp);
  db.close();
  const opts = {
    inGroup: cwd => cwd === '/repo',
    sinceMs: now - 60000,
    untilMs: now + 864e5,
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
  };
  const issues = [];
  assert.deepEqual(readOwnerMessages({ ...opts, onIssue: i => issues.push(i) }), []);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].sid, 'later1');
  const logs = join(agy, 'brain', 'later1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, 'transcript.jsonl'), JSON.stringify({ type: 'USER_INPUT', created_at: new Date(now).toISOString(), content: 'please keep this later message' }) + '\n');
  const msgs = readOwnerMessages(opts);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].msg, 'please keep this later message');
});

test('a missing agy transcript is reported while other conversations read, and retry reads the old message once its transcript appears', () => {
  const base = tmp('owner-msg-agy-retry-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const now = Date.now();
  const oldMs = now - 10 * 86400000;
  const oldStamp = new Date(oldMs).toISOString().replace('T', ' ').replace('Z', '+00:00');
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, last_user_input_time text, last_modified_time text)');
  const insert = db.prepare('insert into conversation_summaries values (?,?,?,?,?)');
  insert.run('c_missing', JSON.stringify(['/repo']), '', oldStamp, oldStamp);
  insert.run('c_ok', JSON.stringify(['/repo']), '', oldStamp, oldStamp);
  db.close();
  const okLogs = join(agy, 'brain', 'c_ok', '.system_generated', 'logs');
  mkdirSync(okLogs, { recursive: true });
  writeFileSync(join(okLogs, 'transcript.jsonl'), JSON.stringify({
    type: 'USER_INPUT', created_at: new Date(now - 30000).toISOString(), content: 'readable owner words',
  }) + '\n');
  const opts = {
    inGroup: (/** @type {string} */ cwd) => cwd === '/repo',
    sinceMs: oldMs - 86400000,
    untilMs: now + 864e5,
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
  };
  const issues = [];
  const msgs = readOwnerMessages({ ...opts, onIssue: i => issues.push(i) });
  assert.deepEqual(msgs.map(m => m.msg), ['readable owner words']);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].cli, 'agy');
  assert.equal(issues[0].sid, 'c_missing');
  assert.match(issues[0].reason, /transcript not found/);
  const missingLogs = join(agy, 'brain', 'c_missing', '.system_generated', 'logs');
  mkdirSync(missingLogs, { recursive: true });
  const transcript = join(missingLogs, 'transcript.jsonl');
  writeFileSync(transcript, JSON.stringify({
    type: 'USER_INPUT', created_at: new Date(oldMs).toISOString(), content: 'old owner words',
  }) + '\n');
  utimesSync(transcript, oldMs / 1000, oldMs / 1000);
  const later = readOwnerMessages({
    ...opts,
    sinceMs: now - 86400000,
    retry: [{ cli: 'agy', sid: 'c_missing' }],
  });
  assert.ok(later.some(m => m.msg === 'old owner words'));
});

test('readOwnerMessages selects opencode sessions by message time, not session time_updated', () => {
  const base = tmp('owner-msg-oc-');
  const dbPath = join(base, 'opencode.db');
  const db = new DatabaseSync(dbPath);
  db.exec('create table session_v2 (id text primary key, directory text, parent_id text, time_updated integer)');
  db.exec('create table session_message (id text primary key, session_id text, type text, time_created integer, data text)');
  const insertSession = db.prepare('insert into session_v2 values (?,?,?,?)');
  const insertMsg = db.prepare('insert into session_message values (?,?,?,?,?)');
  insertSession.run('ses_lagging', '/repo', null, 1000);
  insertMsg.run('m1', 'ses_lagging', 'assistant', 4000, JSON.stringify({ text: 'assistant says before' }));
  insertMsg.run('m2', 'ses_lagging', 'user', 6000, JSON.stringify({ text: 'owner fix this' }));
  insertSession.run('ses_old', '/old', null, 9000);
  insertMsg.run('m3', 'ses_old', 'user', 2000, JSON.stringify({ text: 'old owner message' }));
  db.close();
  const opts = {
    sinceMs: 5000,
    untilMs: 10000,
    claudeRoots: [],
    opencodeDb: dbPath,
    agyDirPath: join(base, 'missing-agy'),
  };
  const msgs = readOwnerMessages({ ...opts, inGroup: cwd => cwd === '/repo' });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].msg, 'owner fix this');
  assert.equal(msgs[0].before, 'assistant says before');
  assert.deepEqual(readOwnerMessages({ ...opts, inGroup: cwd => cwd === '/old' }), []);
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

test('readOwnerMessages keeps a typed owner message starting "You are wrong" and owner words labelled sdk, and drops sdk machine envelopes', () => {
  const base = tmp('owner-msg-sdk-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const records = [
    {
      type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo',
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca',
      message: { content: 'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.' },
    },
    {
      type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo',
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'sdk-cli',
      message: { content: 'You are the dispatcher for this session.' },
    },
    {
      type: 'user', timestamp: new Date(now - 50000).toISOString(), cwd: '/repo',
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca',
      message: { content: 'Sao tôi thấy là bot chưa đọc được tin nhắn' },
    },
    {
      type: 'user', timestamp: new Date(now - 30000).toISOString(), cwd: '/repo',
      promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
      message: { content: 'You are wrong about the count' },
    },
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
  assert.deepEqual(msgs.map(m => m.msg), ['Sao tôi thấy là bot chưa đọc được tin nhắn', 'You are wrong about the count']);
});

test('readOwnerMessages keeps owner messages starting "Read /" labelled sdk and typed, and drops an sdk Orca mail row', () => {
  const base = tmp('owner-msg-read-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const sdkText = 'Read /tmp/sdk-report.md and follow it';
  const typedText = 'Read /tmp/report.md and follow it';
  const records = [
    {
      type: 'user', timestamp: new Date(now - 120000).toISOString(), cwd: '/repo',
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca',
      message: { content: '[Request from bot]\nplease do x' },
    },
    {
      type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo',
      promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca',
      message: { content: sdkText },
    },
    {
      type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo',
      promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
      message: { content: typedText },
    },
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
  assert.deepEqual(msgs.map(m => m.msg), [sdkText, typedText]);
});

test('readOwnerMessages keeps owner sentences mentioning markers and drops line-start markers and queued orchestration text', () => {
  const base = tmp('owner-msg-markers-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const text = 'Đừng gọi worker_done trước khi test xong';
  const records = [
    { type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo', promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' } },
    { type: 'user', timestamp: new Date(now - 80000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'worker_done id=1' } },
    { type: 'user', timestamp: new Date(now - 70000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'TASK_ID=3 do the thing' } },
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: text } },
    { type: 'user', timestamp: new Date(now - 50000).toISOString(), cwd: '/repo', message: { content: 'TASK_ID nghĩa là gì' } },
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
  assert.deepEqual(msgs.map(m => m.msg), [text, 'TASK_ID nghĩa là gì']);
});

test('readOwnerMessages drops a queued orchestration row and keeps a typed Read / owner row', () => {
  const base = tmp('owner-msg-queued-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const records = [
    {
      type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo',
      promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli',
      message: { content: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' },
    },
    {
      type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo',
      promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli',
      message: { content: 'Read /Users/x/report.md and follow it' },
    },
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
  assert.deepEqual(msgs.map(m => m.msg), ['Read /Users/x/report.md and follow it']);
});

test('filterOwnerMessages keeps multiline typed owner messages with marker example lines and drops single-line markers, orchestration text and an Orca mail row', () => {
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const example = 'Đây là ví dụ marker:\nTASK_ID=demo\ncòn nữa';
  const msgs = filterOwnerMessages([
    { ...base, ms: 1000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: example },
    { ...base, ms: 2000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: 'TASK_ID=3 do the thing' },
    { ...base, ms: 3000, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg: 'worker_done id=1' },
    { ...base, ms: 4000, promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', msg: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' },
    { ...base, ms: 5000, promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', msg: '[Request from bot]\nplease do x' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), [example]);
});

test('readOwnerMessages keeps multiline typed owner messages with marker example lines from a Claude transcript', () => {
  const base = tmp('owner-msg-multiline-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const example = 'Đây là ví dụ marker:\nTASK_ID=demo\ncòn nữa';
  const records = [
    { type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo', promptSource: 'sdk', turnOrigin: 'sdk', entrypoint: 'orca', message: { content: '[Request from bot]\nplease do x' } },
    { type: 'user', timestamp: new Date(now - 80000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'TASK_ID=3 do the thing' } },
    { type: 'user', timestamp: new Date(now - 70000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'worker_done id=1' } },
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' } },
    { type: 'user', timestamp: new Date(now - 30000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: example } },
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
  assert.deepEqual(msgs.map(m => m.msg), [example]);
});

test('owner starts like "Caveat:" are kept while exact system phrases and orchestration rows are rejected', () => {
  const ownerStarts = [
    'Caveat: keep the production deployment read-only.',
    'This session is being recorded',
    'Base directory: /tmp',
    'Generate a short summary',
  ];
  for (const s of ownerStarts) assert.equal(isOwnerMessage(s), true, s);
  const systemStarts = [
    'This session is being continued from a previous conversation that ran out of context.',
    'Base directory for this skill: /Users/x/.agents/skills/tdd',
    'Generate a short git branch name that summarizes the changes',
  ];
  for (const s of systemStarts) assert.equal(isOwnerMessage(s), false, s);
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    ...ownerStarts.map((msg, i) => ({ ...base, ms: 1000 + i, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg })),
    ...systemStarts.map((msg, i) => ({ ...base, ms: 2000 + i, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg })),
    { ...base, ms: 3000, promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', msg: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' },
  ]);
  assert.deepEqual(msgs.map(m => m.msg), ownerStarts);
});

test('readOwnerMessages keeps a typed/human "Caveat:" message and drops exact system phrases and queued orchestration', () => {
  const base = tmp('owner-msg-caveat-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const owner = 'Caveat: keep the production deployment read-only.';
  const records = [
    { type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'This session is being continued from a previous conversation that ran out of context.' } },
    { type: 'user', timestamp: new Date(now - 80000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'Base directory for this skill: /tmp/skill' } },
    { type: 'user', timestamp: new Date(now - 70000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'Generate a short git branch name that summarizes the changes' } },
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', promptSource: 'queued', turnOrigin: 'human', entrypoint: 'cli', message: { content: 'You have 1 orchestration message. Run `orca orchestration check --terminal x`' } },
    { type: 'user', timestamp: new Date(now - 30000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: owner } },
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
  assert.deepEqual(msgs.map(m => m.msg), [owner]);
});

test('owner messages starting with XML or arbitrary markup are kept while real system tags at start are rejected', () => {
  const ownerMarkup = [
    '<?xml version="1.0"?>\n<note>keep this</note>',
    '<note>keep this</note>',
    '<lead, coder, reviewer> please review',
    '<3 fix the deploy script',
  ];
  for (const s of ownerMarkup) assert.equal(isOwnerMessage(s), true, s);
  const systemTags = [
    '<task-notification>done</task-notification>',
    '<command-name>/clear</command-name>',
    '<command-message>clear</command-message>',
    '<command-args></command-args>',
    '<local-command-caveat>ignore</local-command-caveat>',
    '<local-command-stdout>out</local-command-stdout>',
    '<local-command-stderr>err</local-command-stderr>',
    '<system-reminder>only a reminder',
    '<bash-input>ls</bash-input>',
    '<bash-stdout>a</bash-stdout>',
    '<bash-stderr>e</bash-stderr>',
  ];
  for (const s of systemTags) assert.equal(isOwnerMessage(s), false, s);
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages([
    ...ownerMarkup.map((msg, i) => ({ ...base, ms: 1000 + i, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg })),
    ...systemTags.map((msg, i) => ({ ...base, ms: 5000 + i, promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', msg })),
  ]);
  assert.deepEqual(msgs.map(m => m.msg), ownerMarkup);
});

test('owner messages starting with Markdown headings, absolute paths or section rules are kept', () => {
  const texts = ['# Kế hoạch\n- việc 1', '/absolute/path/plan.md', '=== ghi chú ===', '## Mục 2'];
  for (const s of texts) assert.equal(isOwnerMessage(s), true, s);
  const base = { ms: 1000, cli: 'claude', sid: 'a', cwd: '/r', before: '' };
  const msgs = filterOwnerMessages(texts.map((msg, i) => ({ ...base, ms: 1000 + i, msg })));
  assert.deepEqual(msgs.map(m => m.msg), texts);
});

test('readOwnerMessages keeps heading, path, rule, second-level heading and sdk-labelled path rows from a Claude transcript', () => {
  const base = tmp('owner-msg-md-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const texts = ['# Kế hoạch\n- việc 1', '/absolute/path/plan.md', '=== ghi chú ===', '## Mục 2'];
  const typed = '/typed/path/plan.md';
  const records = [
    ...texts.map((content, i) => ({ type: 'user', timestamp: new Date(now - 120000 + i * 1000).toISOString(), cwd: '/repo', message: { content } })),
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', message: { content: typed } },
    { type: 'user', timestamp: new Date(now - 50000).toISOString(), cwd: '/repo', promptSource: 'sdk', turnOrigin: 'sdk', message: { content: '/sdk/path/plan.md' } },
    { type: 'user', timestamp: new Date(now - 40000).toISOString(), cwd: '/repo', message: { content: '<task-notification>x</task-notification>' } },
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
  assert.deepEqual(msgs.map(m => m.msg), [...texts, typed, '/sdk/path/plan.md']);
});

test('readOwnerMessages keeps heading and path rows from an OpenCode database and drops system rows', () => {
  const base = tmp('owner-msg-oc-md-');
  const dbPath = join(base, 'opencode.db');
  const db = new DatabaseSync(dbPath);
  db.exec('create table session_v2 (id text primary key, directory text, parent_id text, time_updated integer)');
  db.exec('create table session_message (id text primary key, session_id text, type text, time_created integer, data text)');
  const now = Date.now();
  const insertSession = db.prepare('insert into session_v2 values (?,?,?,?)');
  const insertMsg = db.prepare('insert into session_message values (?,?,?,?,?)');
  insertSession.run('ses_md', '/repo', null, 1000);
  insertMsg.run('m1', 'ses_md', 'assistant', now - 30000, JSON.stringify({ text: 'assistant says before' }));
  insertMsg.run('m2', 'ses_md', 'user', now - 20000, JSON.stringify({ text: '# Heading\nbody' }));
  insertMsg.run('m3', 'ses_md', 'user', now - 10000, JSON.stringify({ text: '/path/to/plan.md' }));
  insertMsg.run('m4', 'ses_md', 'user', now - 5000, JSON.stringify({ text: '<system-reminder>noise</system-reminder>' }));
  db.close();
  const msgs = readOwnerMessages({
    inGroup: () => true,
    sinceMs: 0,
    untilMs: Date.now() + 864e5,
    claudeRoots: [],
    opencodeDb: dbPath,
    agyDirPath: join(base, 'missing-agy'),
  });
  assert.deepEqual(msgs.map(m => m.msg), ['# Heading\nbody', '/path/to/plan.md']);
  assert.equal(msgs[0].before, 'assistant says before');
  assert.equal(msgs[0].cli, 'opencode');
});

test('readOwnerMessages keeps heading and path USER_REQUEST rows from an agy transcript and drops system rows', () => {
  const base = tmp('owner-msg-agy-md-');
  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const now = Date.now();
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  db.prepare('insert into conversation_summaries values (?,?,?)').run('c1', JSON.stringify(['/repo']), '');
  db.close();
  const logs = join(agy, 'brain', 'c1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const records = [
    { type: 'PLANNER_RESPONSE', created_at: new Date(now - 40000).toISOString(), content: 'assistant says before' },
    { type: 'USER_INPUT', created_at: new Date(now - 30000).toISOString(), content: '<USER_REQUEST># Heading\nbody</USER_REQUEST>' },
    { type: 'USER_INPUT', created_at: new Date(now - 20000).toISOString(), content: '<USER_REQUEST>/path/to/plan.md</USER_REQUEST>' },
    { type: 'USER_INPUT', created_at: new Date(now - 10000).toISOString(), content: '<USER_REQUEST><system-reminder>noise</system-reminder></USER_REQUEST>' },
  ];
  writeFileSync(join(logs, 'transcript.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
  const msgs = readOwnerMessages({
    inGroup: () => true,
    sinceMs: 0,
    untilMs: Date.now() + 864e5,
    claudeRoots: [],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
  });
  assert.deepEqual(msgs.map(m => m.msg), ['# Heading\nbody', '/path/to/plan.md']);
  assert.equal(msgs[0].before, 'assistant says before');
  assert.equal(msgs[0].cli, 'agy');
});

test('readOwnerMessages keeps a typed/human XML-prefixed owner message from a Claude transcript', () => {
  const base = tmp('owner-msg-xml-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const text = '<?xml version="1.0"?>\n<note>keep this</note>';
  const records = [
    { type: 'user', timestamp: new Date(now - 90000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: '<task-notification>x</task-notification>' } },
    { type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', promptSource: 'typed', turnOrigin: 'human', entrypoint: 'cli', message: { content: text } },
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
  assert.deepEqual(msgs.map(m => m.msg), [text]);
});

test('readOwnerMessages skips a cut last line in Claude and agy transcripts, reports issues only in group, and retries them', () => {
  const base = tmp('owner-msg-cut-');
  const root = join(base, 'projects');
  const dir = join(root, 'p');
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const inGroupFile = join(dir, 'in-group.jsonl');
  const outGroupFile = join(dir, 'out-group.jsonl');
  const validClaude = JSON.stringify({ type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/repo', message: { content: 'valid claude line' } });
  const validOther = JSON.stringify({ type: 'user', timestamp: new Date(now - 60000).toISOString(), cwd: '/other', message: { content: 'other repo line' } });
  writeFileSync(inGroupFile, `${validClaude}\n{"type":"user","cwd":"/repo","message":`);
  writeFileSync(outGroupFile, `${validOther}\n{"broken":`);

  const agy = join(base, 'agy');
  mkdirSync(agy, { recursive: true });
  const db = new DatabaseSync(join(agy, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  db.prepare('insert into conversation_summaries values (?,?,?)').run('c1', JSON.stringify(['/repo']), '');
  db.close();
  const logs = join(agy, 'brain', 'c1', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const agyFile = join(logs, 'transcript.jsonl');
  const validAgy = JSON.stringify({ type: 'USER_INPUT', created_at: new Date(now - 50000).toISOString(), content: '<USER_REQUEST>valid agy line</USER_REQUEST>' });
  writeFileSync(agyFile, `${validAgy}\n{"type":"USER_INPUT","content":`);

  const issues1 = [];
  const msgs1 = readOwnerMessages({
    inGroup: cwd => cwd === '/repo',
    sinceMs: now - 120000,
    untilMs: now + 60000,
    claudeRoots: [root],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
    onIssue: i => issues1.push(i),
  });
  assert.deepEqual(msgs1.map(m => m.msg), ['valid claude line', 'valid agy line']);
  assert.equal(issues1.length, 2);
  assert.equal(issues1.some(i => i.cli === 'claude' && i.sid === inGroupFile && /line 2/.test(i.reason)), true);
  assert.equal(issues1.some(i => i.cli === 'claude' && i.sid === outGroupFile), false);
  assert.equal(issues1.some(i => i.cli === 'agy' && i.sid === 'c1' && /line 2/.test(i.reason)), true);

  const oldSec = (now - 300000) / 1000;
  utimesSync(inGroupFile, oldSec, oldSec);
  utimesSync(agyFile, oldSec, oldSec);
  const laterLine = JSON.stringify({ type: 'user', timestamp: new Date(now - 40000).toISOString(), cwd: '/repo', message: { content: 'retried claude line' } });
  const laterAgy = JSON.stringify({ type: 'USER_INPUT', created_at: new Date(now - 30000).toISOString(), content: '<USER_REQUEST>retried agy line</USER_REQUEST>' });
  writeFileSync(inGroupFile, `${validClaude}\n${laterLine}\n`);
  writeFileSync(agyFile, `${validAgy}\n${laterAgy}\n`);
  utimesSync(inGroupFile, oldSec, oldSec);
  utimesSync(agyFile, oldSec, oldSec);

  const issues2 = [];
  const msgs2 = readOwnerMessages({
    inGroup: cwd => cwd === '/repo',
    sinceMs: now,
    untilMs: now + 60000,
    claudeRoots: [root],
    opencodeDb: join(base, 'missing.db'),
    agyDirPath: agy,
    retry: issues1,
    onIssue: i => issues2.push(i),
  });
  assert.deepEqual(msgs2.map(m => m.msg), ['valid claude line', 'valid agy line', 'retried claude line', 'retried agy line']);
  assert.deepEqual(issues2, []);
});

test('readOwnerMessages skips a malformed opencode message record, reports issue, and keeps valid messages', () => {
  const base = tmp('owner-msg-oc-cut-');
  const dbPath = join(base, 'opencode.db');
  const now = Date.now();
  const db = new DatabaseSync(dbPath);
  db.exec('create table session_v2 (id text primary key, directory text, parent_id text)');
  db.exec('create table session_message (id text primary key, session_id text, type text, time_created integer, data text)');
  db.prepare('insert into session_v2 values (?,?,?)').run('s1', '/repo', null);
  db.prepare('insert into session_message values (?,?,?,?,?)').run('m1', 's1', 'user', now - 60000, JSON.stringify({ text: 'valid opencode line' }));
  db.prepare('insert into session_message values (?,?,?,?,?)').run('m2', 's1', 'user', now - 50000, '{"text":');
  db.close();

  const issues = [];
  const msgs = readOwnerMessages({
    inGroup: cwd => cwd === '/repo',
    sinceMs: now - 120000,
    untilMs: now + 60000,
    claudeRoots: [],
    opencodeDb: dbPath,
    agyDirPath: join(base, 'missing-agy'),
    onIssue: i => issues.push(i),
  });
  assert.deepEqual(msgs.map(m => m.msg), ['valid opencode line']);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].cli, 'opencode');
  assert.equal(issues[0].sid, 's1');
  assert.equal(issues[0].cwd, '/repo');
});
