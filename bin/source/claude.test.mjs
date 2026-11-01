import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, utimesSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmp } from '../testkit.mjs';
import { applies, read, list, idOf, SWEEP_EVENT } from './claude.mjs';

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

test('claude source: read() is exact, non-user records keep markup untouched', () => {
  const d = tmp(), tr = join(d, 't.jsonl');
  writeFileSync(tr, jl(uRec('<system-reminder>ctx</system-reminder>'), aRec('<command-name>/x</command-name>')));
  const r = read({ transcript_path: tr }, 'sid-1234');
  assert.equal(r.records.length, 2); // writer's `<` guard owns non-command markup; assistant records unparsed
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

test('claude source: list() returns recent top-level transcripts newest first', () => {
  const root = tmp(), put = (rel, body, ageMs) => {
    const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body);
    const t = (Date.now() - ageMs) / 1000; utimesSync(f, t, t); return [f, statSync(f).mtimeMs];
  };
  const [aPath, aM] = put('projA/aaaa1111-0000.jsonl', jl({ type: 'user', sessionId: 'aaaa1111-0000', cwd: '/w/a', timestamp: '2026-01-01T00:00:00Z' }, uRec('x', { timestamp: '2026-01-01T00:10:00Z' }), { type: 'cost-state' }), 3 * 3600e3);
  put('projA/old.jsonl', jl(uRec('x')), 30 * 864e5);
  const [bPath, bM] = put('projB/bbbb2222.jsonl', jl({ type: 'cost-state' }), 3600e3);
  put('projA/aaaa1111-0000/subagents/agent-x.jsonl', jl(uRec('sub')), 3600e3);
  const got = list(Date.now() - 864e5, root);
  assert.deepEqual(got, [
    { session_id: 'bbbb2222', transcript_path: bPath, cwd: '', mtimeMs: bM, lastRecordTs: 0 },
    { session_id: 'aaaa1111-0000', transcript_path: aPath, cwd: '/w/a', mtimeMs: aM, lastRecordTs: Date.parse('2026-01-01T00:10:00Z') },
  ]);
  assert.deepEqual(list(0, '/nonexistent'), []);
  assert.equal(idOf('aaaabbbb-1111'), 'aaaabbbb');
  assert.equal(SWEEP_EVENT, 'sweep');
});
