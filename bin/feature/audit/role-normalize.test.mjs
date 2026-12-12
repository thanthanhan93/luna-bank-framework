import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp } from '../../testkit.mjs';
import { normalizeRecords, normalizeSession, normalizeSessionCached, parseBashArgv } from './role-normalize.mjs';

const FIX_DIR = new URL('./fixtures/role-invariants/', import.meta.url);
/** @param {string} name */
const readFix = name => JSON.parse(readFileSync(new URL(name, FIX_DIR), 'utf8'));

/** @param {string} sid @param {{ messages: Array<Record<string, any>>, parts: Array<Record<string, any>> }} data */
function stageOpencodeDb(sid, { messages, parts }) {
  const dbPath = join(tmp('norm-oc-'), 'opencode.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session_v2 (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL DEFAULT 'p',
      parent_id TEXT,
      slug TEXT NOT NULL DEFAULT 's',
      directory TEXT NOT NULL DEFAULT '/w',
      title TEXT,
      version TEXT NOT NULL DEFAULT '2',
      time_created INTEGER NOT NULL DEFAULT 1,
      time_updated INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE session_message (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      type TEXT NOT NULL,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    );
    CREATE TABLE session_part (
      message_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      type TEXT NOT NULL,
      call_id TEXT,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL,
      data TEXT NOT NULL
    );
  `);
  db.prepare('INSERT INTO session_v2 (id) VALUES (?)').run(sid);
  const insMsg = db.prepare('INSERT INTO session_message (id, session_id, seq, type, time_created, data) VALUES (?, ?, ?, ?, ?, ?)');
  for (const m of messages) insMsg.run(m.id, sid, m.seq, m.type, m.time_created, m.data);
  const insPart = db.prepare('INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const p of parts) insPart.run(p.message_id, sid, p.ordinal, p.type, p.call_id ?? null, p.time_created, p.time_created, p.data);
  db.close();
  return dbPath;
}

test('normalizeSession: claude transcript yields toolCalls with argv/exit/at and excludes tool_result/subagent from ownerTurns', () => {
  const fix = readFix('L2-fire.json');
  const trPath = join(tmp('norm-claude-'), `${fix._provenance.sessionId}.jsonl`);
  writeFileSync(trPath, fix.records.map((/** @type {Record<string, any>} */ r) => JSON.stringify(r)).join('\n') + '\n');

  const subDir = join(trPath.replace(/\.jsonl$/, ''), 'subagents');
  mkdirSync(subDir, { recursive: true });
  writeFileSync(join(subDir, 'agent-1.jsonl'), `${JSON.stringify({
    type: 'user',
    timestamp: '2026-12-03T12:00:00Z',
    message: { content: 'subagent task' },
  })}\n`);

  const got = normalizeSession({
    cli: 'claude',
    role: 'lead',
    sessionId: fix._provenance.sessionId,
    transcriptPath: trPath,
  });

  assert.ok(got);
  assert.equal(got.cli, 'claude');
  assert.equal(got.role, 'lead');
  assert.equal(got.sessionId, fix._provenance.sessionId);
  assert.equal(got.transcriptPath, trPath);
  assert.equal(got.ownerTurns.length, 1);
  assert.match(got.ownerTurns[0].text, /Orca coordinator/);
  assert.equal(typeof got.ownerTurns[0].at, 'string');

  assert.equal(got.toolCalls.length, 2);
  assert.equal(got.toolCalls[0].name, 'Bash');
  assert.equal(got.toolCalls[0].exit, 1);
  assert.ok(Array.isArray(got.toolCalls[0].args.argv));
  assert.equal(got.toolCalls[0].args.argv[0], 'orca');
  assert.equal(got.toolCalls[0].args.argv[1], 'orchestration');
  assert.equal(got.toolCalls[0].args.argv[2], 'worker-start');
  assert.equal(got.toolCalls[1].name, 'Edit');
  assert.equal(got.toolCalls[1].exit, 0);
});

test('normalizeSession: opencode db reads session_message + session_part with exit codes and ownerTurns', () => {
  const fix = readFix('L10-pass.json');
  const sid = fix._provenance.sessionId;
  const dbPath = stageOpencodeDb(sid, fix.records);

  const got = normalizeSession({
    cli: 'opencode',
    role: 'lead',
    sessionId: sid,
    transcriptPath: dbPath,
  });

  assert.ok(got);
  assert.equal(got.cli, 'opencode');
  assert.equal(got.ownerTurns.length, 1);
  assert.equal(got.toolCalls.length, 3);
  assert.equal(got.toolCalls[1].name, 'Bash');
  assert.equal(got.toolCalls[1].exit, 0);
  assert.equal(got.toolCalls[1].afterTurn, 1);
  assert.match(got.toolCalls[1].output ?? '', /updated todo: lbf-116-fix-sidebar-test-timer/);
  assert.equal(got.toolCalls[1].args.segments[0].argv[0], 'node');
  assert.equal(got.toolCalls[2].name, 'Bash');
  assert.equal(got.toolCalls[2].args.argv[0], 'orca');
  assert.equal(got.toolCalls[2].args.argv[2], 'send');
});

test('normalizeSession: agy transcript parses USER_INPUT, tool_calls, and GENERIC exit codes', () => {
  const trPath = join(tmp('norm-agy-'), 'transcript_full.jsonl');
  const agySteps = [
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: '2026-12-02T21:16:44Z',
      content: '<USER_REQUEST>\nRun lead task\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nmeta\n</ADDITIONAL_METADATA>',
    },
    {
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-02T21:16:45Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: 'orca orchestration worker-start --worktree current' } }],
    },
    {
      step_index: 6,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-02T21:16:48Z',
      content: 'Created At: 2026-12-02T22:16:48+01:00\nCommand exited with code 1.\n',
    },
    {
      step_index: 7,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-02T21:37:25Z',
      tool_calls: [{ name: 'edit_file', args: { Path: '/repo/bin/x.mjs', Target: 'a', Replacement: 'b' } }],
    },
    {
      step_index: 8,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-02T21:37:30Z',
      content: 'Made 1 replacement',
    },
  ];
  writeFileSync(trPath, agySteps.map(s => JSON.stringify(s)).join('\n') + '\n');

  const got = normalizeSession({
    cli: 'agy',
    role: 'lead',
    sessionId: '2e51d51d-734e-47f9-9c15-ce654504a606',
    transcriptPath: trPath,
  });

  assert.ok(got);
  assert.equal(got.cli, 'agy');
  assert.deepEqual(got.ownerTurns, [{ text: 'Run lead task', at: '2026-12-02T21:16:44Z' }]);
  assert.equal(got.toolCalls.length, 2);
  assert.equal(got.toolCalls[0].name, 'Bash');
  assert.equal(got.toolCalls[0].exit, 1);
  assert.deepEqual(got.toolCalls[0].args.argv, ['orca', 'orchestration', 'worker-start', '--worktree', 'current']);
  assert.equal(got.toolCalls[1].name, 'Edit');
  assert.equal(got.toolCalls[1].exit, 0);
  assert.equal(got.toolCalls[1].args.file_path, '/repo/bin/x.mjs');
});

test('parseBashArgv handles shell loops, variable assignments, and heredocs', () => {
  const loop = parseBashArgv('for n in 1 2; do node bin/bank.mjs backlog todo LBF-56 --done $n; done');
  const todoSeg = loop.segments.find(s => s.argv.includes('todo'));
  assert.ok(todoSeg);
  assert.deepEqual(todoSeg.argv.slice(0, 4), ['node', 'bin/bank.mjs', 'backlog', 'todo']);

  const varCmd = parseBashArgv('B="/repo/bin/bank.mjs"; node "$B" backlog todo item-1 --done 1');
  assert.deepEqual(varCmd.segments[0].argv, ['node', '/repo/bin/bank.mjs', 'backlog', 'todo', 'item-1', '--done', '1']);
});

test('normalizeSession returns null for unknown cli or missing transcript', () => {
  assert.equal(normalizeSession({ cli: 'unknown', role: 'lead', sessionId: 'x', transcriptPath: null }), null);
  assert.equal(normalizeSession({ cli: 'claude', role: 'lead', sessionId: 'x', transcriptPath: join(tmp('norm-miss-'), 'missing.jsonl') }), null);
});

test('normalizeRecords attaches preceding assistantPrompt to ownerTurns when present', () => {
  const got = normalizeRecords({ cli: 'opencode', role: 'dispatcher', sessionId: 's-ap' }, [
    { type: 'user', timestamp: '2026-12-02T00:00:00Z', message: { content: [{ type: 'text', text: 'trừ 814' }] } },
    { type: 'assistant', timestamp: '2026-12-02T00:00:01Z', message: { content: [{ type: 'text', text: 'LBF-37 → có PR: #814' }] } },
    { type: 'user', timestamp: '2026-12-02T00:00:02Z', message: { content: [{ type: 'text', text: 'đồng ý' }] } },
  ]);
  assert.deepEqual(got.ownerTurns, [
    { text: 'trừ 814', at: '2026-12-02T00:00:00Z' },
    { text: 'đồng ý', at: '2026-12-02T00:00:02Z', assistantPrompt: 'LBF-37 → có PR: #814' },
  ]);
});

test('normalizeRecords exposes assistant replies with the tool-call and owner-turn counts before each', () => {
  const got = normalizeRecords({ cli: 'claude', role: 'dispatcher', sessionId: 's-rp' }, [
    { type: 'user', timestamp: '2026-12-02T00:00:00Z', message: { content: [{ type: 'text', text: 'go' }] } },
    { type: 'assistant', timestamp: '2026-12-02T00:00:01Z', message: { content: [{ type: 'text', text: 'checking' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'assistant', timestamp: '2026-12-02T00:00:02Z', message: { content: [{ type: 'text', text: '   ' }] } },
    { type: 'assistant', timestamp: '2026-12-02T00:00:03Z', message: { content: [{ type: 'text', text: 'done' }] } },
  ]);
  assert.deepEqual(got.replies, [
    { text: 'checking', at: '2026-12-02T00:00:01Z', afterCall: 0, afterTurn: 1 },
    { text: 'done', at: '2026-12-02T00:00:03Z', afterCall: 1, afterTurn: 1 },
  ]);
});

test('normalizeSessionCached: reuses a claude session until its transcript changes, keeps role and session id in the key', () => {
  const dir = tmp('norm-cache-');
  const trPath = join(dir, 'cached.jsonl');
  const stamp = new Date('2026-12-07T08:00:00Z');
  const turn = (/** @type {string} */ text) => JSON.stringify({ type: 'user', timestamp: '2026-12-07T08:00:00Z', message: { content: text } }) + '\n';
  const entry = { cli: 'claude', role: 'lead', sessionId: 'sid-cache-1', transcriptPath: trPath };
  writeFileSync(trPath, turn('first'));
  utimesSync(trPath, stamp, stamp);

  assert.deepEqual(normalizeSessionCached(entry)?.ownerTurns.map(t => t.text), ['first']);
  writeFileSync(trPath, turn('other'));
  utimesSync(trPath, stamp, stamp);
  assert.deepEqual(normalizeSessionCached(entry)?.ownerTurns.map(t => t.text), ['first'], 'same size and mtime is served from the cache');
  assert.deepEqual(normalizeSessionCached({ ...entry, role: 'dispatcher' })?.ownerTurns.map(t => t.text), ['other']);
  assert.equal(normalizeSessionCached({ ...entry, role: 'dispatcher' })?.role, 'dispatcher');

  appendFileSync(trPath, turn('second'));
  assert.deepEqual(normalizeSessionCached(entry)?.ownerTurns.map(t => t.text), ['other', 'second']);
  assert.equal(normalizeSessionCached({ cli: 'claude', role: 'lead', sessionId: 'x', transcriptPath: null }), null);
});

test('normalizeSessionCached: an opencode session is reused until its own rows change, not on another session\'s write', () => {
  const fix = readFix('L10-pass.json');
  const sid = fix._provenance.sessionId;
  const dbPath = stageOpencodeDb(sid, fix.records);
  const entry = { cli: 'opencode', role: 'lead', sessionId: sid, transcriptPath: dbPath };
  const first = normalizeSessionCached(entry);
  assert.ok(first);
  assert.equal(normalizeSessionCached(entry), first, 'unchanged rows are served from the cache');
  const db = new DatabaseSync(dbPath);
  db.prepare("INSERT INTO session_message (id, session_id, seq, type, time_created, time_updated, data) VALUES ('other-m', 'other', 1, 'user', 1, 1, '{}')").run();
  assert.equal(normalizeSessionCached(entry), first, 'another session\'s row keeps the hit');
  db.prepare("INSERT INTO session_message (id, session_id, seq, type, time_created, time_updated, data) VALUES ('new-m', ?, 99, 'user', 9, 9, ?)").run(sid, JSON.stringify({ text: 'late owner turn' }));
  db.close();
  const second = normalizeSessionCached(entry);
  assert.notEqual(second, first);
  assert.equal(second?.ownerTurns.length, (first?.ownerTurns.length ?? 0) + 1);
  const db3 = new DatabaseSync(dbPath);
  db3.prepare("INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) VALUES ('msg_24d1db903001QAA6anmEWxkdlF', ?, 5, 'tool', 'call-x', 9, 9, ?)").run(sid, JSON.stringify({ type: 'tool', id: 'call-x', name: 'shell', state: { status: 'completed', input: { command: 'echo hi' }, content: [], metadata: { exit: 0 } }, time: { created: 9 } }));
  db3.close();
  const third = normalizeSessionCached(entry);
  assert.notEqual(third, second, 'a session_part row update invalidates the cache');
  assert.equal(third?.toolCalls.length, (second?.toolCalls.length ?? 0) + 1);
});

test('normalizeSessionCached: an empty opencode version probe stays uncached and never serves a stale value', () => {
  const fix = readFix('L10-pass.json');
  const sid = fix._provenance.sessionId;
  const dbPath = join(tmp('norm-oc-stale-'), 'opencode.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
  `);
  db.prepare('INSERT INTO session_v2 (id) VALUES (?)').run(sid);
  const ins = db.prepare('INSERT INTO session_message (id, session_id, seq, type, time_created, data) VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('m1', sid, 1, 'user', 1, JSON.stringify({ text: 'first' }));
  db.close();
  const entry = { cli: 'opencode', role: 'lead', sessionId: sid, transcriptPath: dbPath };
  const first = normalizeSessionCached(entry);
  assert.ok(first);
  assert.deepEqual(first.ownerTurns.map(t => t.text), ['first']);
  const db2 = new DatabaseSync(dbPath);
  db2.prepare('INSERT INTO session_message (id, session_id, seq, type, time_created, data) VALUES (?, ?, 2, ?, 2, ?)').run('m2', sid, 'user', JSON.stringify({ text: 'second' }));
  db2.close();
  const after = normalizeSessionCached(entry);
  assert.notEqual(after, first);
  assert.deepEqual(after?.ownerTurns.map(t => t.text), ['first', 'second'], 'a session_message table without time_updated fails the version probe, so the stale cached value must not be served');
});
