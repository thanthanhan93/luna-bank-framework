import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync, utimesSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmp } from '../testkit.mjs';
import { applies, read, recentTranscripts, idOf, claudeTranscriptIndex } from './claude.mjs';

const jl = (...o) => o.map(x => JSON.stringify(x)).join('\n') + '\n';
const uRec = (text, extra = {}) => ({ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: text }, ...extra });
const aRec = (text, extra = {}) => ({ type: 'assistant', timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'text', text }] }, ...extra });

test('claude source: transcript jsonl -> records with _l, subagent transcripts appended with _sub', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('hi'), aRec('doing')));
  let r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.deepEqual(r.records.map(o => [o.type, o._l]), [['user', 1], ['assistant', 2]]);
  assert.deepEqual(r.records[0].message, { content: 'hi' });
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
  let r = read({ transcript_path: join(d, 'gone.jsonl') }, 'abcdef12-3456');
  assert.deepEqual(r.records, []);
  const tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('<command-name>/curate</command-name><command-args>now</command-args>')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].type, 'user');
  assert.equal(r.records[0].message.content, '/curate now');
  writeFileSync(tr, jl(uRec('<command-name>/clear</command-name>')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].type, 'user');
  assert.match(r.records[0].message.content, /^<command-name>/);
  writeFileSync(tr, jl(uRec([{ type: 'text', text: '<command-name>/curate</command-name><command-args>now</command-args>' }])));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].type, 'user');
  assert.equal(r.records[0].message.content[0].text, '/curate now');
  writeFileSync(tr, jl(uRec([{ type: 'text', text: '<command-name>/clear</command-name>' }])));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].message.content[0].text, '<command-name>/clear</command-name>');
  const checkApplies = /** @type {(h: Record<string, unknown>, sid?: string) => boolean} */ (applies);
  assert.equal(checkApplies({ transcript_path: '/x' }, 'uuid'), true);
  assert.equal(checkApplies({}, 'ses_x'), false);
  writeFileSync(tr, jl(uRec('hi')));
  r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.deepEqual(r, { records: r.records, id8: 'abcdef12', pointer: tr, signalEveryRun: false, gitBranch: '' });
  assert.equal(r.records.length, 1);
});

test('claude source: read() is exact, non-user records keep markup untouched', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('<system-reminder>ctx</system-reminder>'), aRec('<command-name>/x</command-name>')));
  const r = read({ transcript_path: tr }, 'sid-1234');
  assert.equal(r.records.length, 2);
  assert.equal(r.records[0].message.content, '<system-reminder>ctx</system-reminder>');
});

test('claude source: /clear markup, local-command caveat and stdout records get _noise; real turns and non-control commands do not', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(
    uRec('<local-command-caveat>Caveat: local commands</local-command-caveat>', { isMeta: true }),
    uRec('<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>'),
    uRec('<local-command-stdout></local-command-stdout>'),
    uRec([{ type: 'text', text: '<command-name>/clear</command-name>' }]),
    uRec('hello there'),
    uRec('<command-name>/foo</command-name><command-args>bar</command-args>'),
  ));
  const r = read({ transcript_path: tr }, 'abcdef12-3456');
  assert.deepEqual(r.records.map(o => !!o._noise), [true, true, true, true, false, false]);
});

test('claude source: gitBranch = last non-HEAD value among main lines, else empty', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('go', { gitBranch: 'feat-a' }), aRec('plan', { gitBranch: 'feat-a' }), uRec('end', { gitBranch: 'HEAD' })));
  assert.equal(read({ transcript_path: tr }, 'sid-1234').gitBranch, 'feat-a');
  writeFileSync(tr, jl(uRec('go', { gitBranch: 'HEAD' }), aRec('plan')));
  assert.equal(read({ transcript_path: tr }, 'sid-1234').gitBranch, '');
  writeFileSync(tr, jl(uRec('go')));
  assert.equal(read({ transcript_path: tr }, 'sid-1234').gitBranch, '');
});

test('claude source: recentTranscripts() returns recent top-level transcripts newest first', () => {
  const root = tmp(), put = (rel, body, ageMs) => {
    const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body);
    const t = (Date.now() - ageMs) / 1000; utimesSync(f, t, t); return [f, statSync(f).mtimeMs];
  };
  const [aPath, aM] = put('projA/aaaa1111-0000.jsonl', jl({ type: 'user', sessionId: 'aaaa1111-0000', cwd: '/w/a', timestamp: '2026-01-01T00:00:00Z' }, uRec('x', { timestamp: '2026-01-01T00:10:00Z' }), { type: 'cost-state' }), 3 * 3600e3);
  put('projA/old.jsonl', jl(uRec('x')), 30 * 864e5);
  const [bPath, bM] = put('projB/bbbb2222.jsonl', jl({ type: 'cost-state' }), 3600e3);
  put('projA/aaaa1111-0000/subagents/agent-x.jsonl', jl(uRec('sub')), 3600e3);
  const got = recentTranscripts(Date.now() - 864e5, root);
  assert.deepEqual(got, [
    { session_id: 'bbbb2222', transcript_path: bPath, cwd: '', mtimeMs: bM, lastRecordTs: 0 },
    { session_id: 'aaaa1111-0000', transcript_path: aPath, cwd: '/w/a', mtimeMs: aM, lastRecordTs: Date.parse('2026-01-01T00:10:00Z') },
  ]);
  assert.deepEqual(recentTranscripts(0, '/nonexistent'), []);
  assert.equal(idOf('aaaabbbb-1111'), 'aaaabbbb');
});

test('claude source: recentTranscripts() reads a transcript\'s head and tail once per file state', () => {
  const root = tmp(), f = join(root, 'projM', 'memo0001.jsonl');
  mkdirSync(dirname(f), { recursive: true });
  const stamp = new Date('2026-12-07T08:00:00Z');
  const head = { type: 'user', sessionId: 'memo0001', cwd: '/w/memo', timestamp: '2026-01-01T00:00:00Z' };
  writeFileSync(f, jl(head, uRec('x', { timestamp: '2026-01-01T00:10:00Z' })));
  utimesSync(f, stamp, stamp);
  const lastTs = () => recentTranscripts(0, root)[0].lastRecordTs;
  assert.equal(lastTs(), Date.parse('2026-01-01T00:10:00Z'));

  writeFileSync(f, jl(head, uRec('x', { timestamp: '2026-01-01T00:20:00Z' })));
  utimesSync(f, stamp, stamp);
  assert.equal(lastTs(), Date.parse('2026-01-01T00:10:00Z'), 'same size and mtime is served from the cache');

  appendFileSync(f, jl(uRec('y', { timestamp: '2026-01-01T00:30:00Z' })));
  assert.equal(lastTs(), Date.parse('2026-01-01T00:30:00Z'));
  assert.equal(recentTranscripts(0, root)[0].cwd, '/w/memo');
});

test('claude source: claudeTranscriptIndex() maps a subagent id to its transcript and keeps the parent session id on the parent transcript', () => {
  const root = tmp(), put = (rel, body) => {
    const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); return f;
  };
  const parent = put('projA/sess-parent.jsonl', jl({ type: 'user', sessionId: 'sess-parent', timestamp: '2026-01-01T00:00:00Z' }));
  const subOne = put('projA/sess-parent/subagents/agent-a1b2c3.jsonl', jl({ type: 'user', sessionId: 'sess-parent', agentId: 'a1b2c3', timestamp: '2026-01-01T00:01:00Z' }));
  put('projB/sess-other.jsonl', jl({ type: 'user', sessionId: 'sess-other', timestamp: '2026-01-01T00:00:00Z' }));
  const subTwo = put('projB/sess-other/subagents/agent-d4e5f6.jsonl', jl({ type: 'user', sessionId: 'sess-other', agentId: 'd4e5f6', timestamp: '2026-01-01T00:02:00Z' }));
  put('projA/sess-parent/subagents/notes.txt', 'x');
  const index = claudeTranscriptIndex(root);
  assert.equal(index.get('sess-parent'), parent);
  assert.equal(index.get('a1b2c3'), subOne);
  assert.equal(index.get('d4e5f6'), subTwo);
  assert.equal(index.has('agent-a1b2c3'), false);
});
