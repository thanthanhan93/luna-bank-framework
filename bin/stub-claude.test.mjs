import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './testkit.mjs';
import * as claude from './stub-claude.mjs';
const { applies, read } = claude;

const jl = (...o) => o.map(x => JSON.stringify(x)).join('\n') + '\n';
const uRec = (text, extra = {}) => ({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: text }, ...extra });
const aRec = (text, extra = {}) => ({ type: 'assistant', timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'text', text }] }, ...extra });

test('claude source: transcript jsonl -> records with _l, subagent transcripts appended with _sub', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('hi'), aRec('doing')));
  // (a) two-line JSONL -> two records with _l 1, 2
  let r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.deepEqual(r.records.map(o => [o.type, o._l]), [['user', 1], ['assistant', 2]]);
  assert.deepEqual(r.records[0].message, { content: 'hi' });
  // (b) subagent file under <stem>/subagents/ -> its records appended with _sub: true
  const subDir = join(d, 't', 'subagents');
  mkdirSync(subDir, { recursive: true });
  writeFileSync(join(subDir, 'agent-1.jsonl'), jl(uRec('sub work')));
  writeFileSync(tr, jl(uRec('hi')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.deepEqual(r.records.map(o => [o.type, o._l, !!o._sub]), [['user', 1, false], ['user', 1, true]]);
  assert.deepEqual(r.records[1].message, { content: 'sub work' });
});

test('claude source: missing transcript file -> records [] no throw; command markup parsed; applies truth table', () => {
  const d = tmp();
  // (c) transcript_path pointing at a missing file -> records: [], no throw
  let r = read({ transcript_path: join(d, 'gone.jsonl') }, 'abcdef12-3456');
  assert.deepEqual(r.records, []);
  // (d) command message -> user record with plain `name args` text
  const tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('<command-name>/curate</command-name><command-args>now</command-args>')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].type, 'user');
  assert.equal(r.records[0].message.content, '/curate now');
  // (e) control command -> record kept with its original markup: the writer's `<` guard makes it never-a-turn,
  // while S.user still becomes true (old scan semantics: control commands continued but the session had user activity)
  writeFileSync(tr, jl(uRec('<command-name>/clear</command-name>')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].type, 'user');
  assert.match(r.records[0].message.content, /^<command-name>/);
  // (e2) command markup inside array content -> plain `name args` text
  writeFileSync(tr, jl(uRec([{ type: 'text', text: '<command-name>/curate</command-name><command-args>now</command-args>' }])));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].type, 'user');
  assert.equal(r.records[0].message.content[0].text, '/curate now');
  // (e3) control command in array content -> record kept with original markup (same ruling as (e))
  writeFileSync(tr, jl(uRec([{ type: 'text', text: '<command-name>/clear</command-name>' }])));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].message.content[0].text, '<command-name>/clear</command-name>');
  // (f) applies truth table; read() fields exact
  assert.equal(applies({ transcript_path: '/x' }, 'uuid'), true);
  assert.equal(applies({}, 'ses_x'), false);
  writeFileSync(tr, jl(uRec('hi')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.deepEqual(r, { records: r.records, id8: 'abcdef12', pointer: tr, signalEveryRun: false, gitBranch: '' });
  assert.equal(r.records.length, 1);
});

test('claude source: message.id survives parseCommand; gitBranch = last non-HEAD value', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  const tool = { type: 'tool_use', id: 'tu1', name: 'Write', input: { file_path: '/x/a.md' } };
  writeFileSync(tr, jl(
    aRec('plan', { gitBranch: 'feat-a', message: { id: 'msg_1', content: [{ type: 'text', text: 'plan' }] } }),
    uRec('<command-name>/curate</command-name><command-args>now</command-args>', { gitBranch: 'feat-a' }),
    aRec('x', { gitBranch: 'feat-a', message: { id: 'msg_1', content: [tool] } }),
    uRec('last', { gitBranch: 'HEAD' }),
  ));
  let r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.ok(r.records.filter(o => o.type === 'assistant').every(o => o.message.id === 'msg_1'));
  assert.equal(r.gitBranch, 'feat-a');
  // only HEAD, or no key -> ''
  writeFileSync(tr, jl(uRec('a', { gitBranch: 'HEAD' }), aRec('b')));
  assert.equal(read({ transcript_path: tr }, 'abcdef12-3456').gitBranch, '');
  writeFileSync(tr, jl(uRec('a'), aRec('b')));
  assert.equal(read({ transcript_path: tr }, 'abcdef12-3456').gitBranch, '');
  // subagent lines do not count
  const subDir = join(d, 't', 'subagents');
  mkdirSync(subDir, { recursive: true });
  writeFileSync(join(subDir, 'agent-1.jsonl'), jl(uRec('s', { gitBranch: 'sub-branch' })));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.gitBranch, '');
});

test('claude source: read() is exact, non-user records keep markup untouched', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('<system-reminder>ctx</system-reminder>'), aRec('<command-name>/x</command-name>')));
  const r = read({ transcript_path: tr }, 'sid-1234');
  assert.equal(r.records.length, 2); // writer's `<` guard owns non-command markup; assistant records unparsed
  assert.equal(r.records[0].message.content, '<system-reminder>ctx</system-reminder>');
});

test('claude source: list() returns recent top-level transcripts newest first', () => {
  const root = tmp();
  mkdirSync(join(root, 'projA', 'aaaa1111-0000', 'subagents'), { recursive: true });
  mkdirSync(join(root, 'projB'), { recursive: true });
  const a = join(root, 'projA', 'aaaa1111-0000.jsonl'), old = join(root, 'projA', 'old.jsonl'), b = join(root, 'projB', 'bbbb2222.jsonl');
  writeFileSync(a, jl({ sessionId: 'aaaa1111-0000', cwd: '/w/a', type: 'user', timestamp: '2026-01-01T00:00:00Z' }, { type: 'assistant', timestamp: '2026-01-01T00:10:00Z' }, { type: 'cost-state' }));
  writeFileSync(old, jl({ sessionId: 'old', cwd: '/w/old' }));
  writeFileSync(b, jl({ type: 'user' }));
  writeFileSync(join(root, 'projA', 'aaaa1111-0000', 'subagents', 'agent-x.jsonl'), jl({ sessionId: 'agent-x', cwd: '/w/a' }));
  const since = 1_700_000_000_000, mA = since + 1000, mB = since + 5000;
  utimesSync(a, mA / 1000, mA / 1000);
  utimesSync(b, mB / 1000, mB / 1000);
  utimesSync(old, (since - 1000) / 1000, (since - 1000) / 1000);
  assert.deepEqual(claude.list(since, root), [
    { session_id: 'bbbb2222', transcript_path: b, cwd: '', mtimeMs: mB, lastRecordTs: 0 },
    { session_id: 'aaaa1111-0000', transcript_path: a, cwd: '/w/a', mtimeMs: mA, lastRecordTs: Date.parse('2026-01-01T00:10:00Z') },
  ]);
  assert.deepEqual(claude.list(0, '/nonexistent'), []);
  assert.equal(claude.idOf('aaaabbbb-1111'), 'aaaabbbb');
  assert.equal(claude.SWEEP_EVENT, 'sweep');
});
