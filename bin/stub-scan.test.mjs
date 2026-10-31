import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { scanSession } from './stub.mjs';

const ts = n => new Date(Date.UTC(2026, 9, 31, 10, 0, n)).toISOString();
const user = (text, _l) => ({ type: 'user', timestamp: ts(_l), message: { content: text }, _l });
const tool = (name, file_path, _l, extra = {}) => ({ type: 'assistant', timestamp: ts(_l), message: { content: [{ type: 'tool_use', id: `id${_l}${name}${file_path}`, name, input: { file_path } }] }, _l, ...extra });

test('scanSession collects files modified/read with turn index and line', () => {
  const records = [
    user('first request', 1),
    tool('Read', '/r1', 2),
    tool('Write', '/w1', 3),
    user('second request', 4),
    tool('Edit', '/w2', 5),
    tool('Write', '/sw', 1, { _sub: true }),
    tool('Read', '/r1', 6),
  ];
  const S = scanSession({ records }, 'p', tmpdir());
  assert.deepEqual(S.files.modified, [
    { path: '/w1', t: 1, L: 3, sub: false, msgId: undefined },
    { path: '/w2', t: 2, L: 5, sub: false, msgId: undefined },
    { path: '/sw', t: null, L: null, sub: true, msgId: undefined },
  ]);
  assert.deepEqual(S.files.read, ['/r1']);
});

const asst = (id, items, _l, extra = {}) => ({ type: 'assistant', timestamp: ts(_l), message: { id, content: items }, _l, ...extra });
const text = t => ({ type: 'text', text: t });
const use = (name, file_path, id) => ({ type: 'tool_use', id, name, input: { file_path } });

test('intent: first text line of the same message.id', () => {
  const records = [
    user('go', 1),
    asst('m1', [text('Fix the parser first\nmore')], 2),
    asst('m1', [use('Write', '/w1', 'u1')], 3),
  ];
  const S = scanSession({ records }, 'p', tmpdir());
  assert.equal(S.files.modified[0].intent, 'Fix the parser first');
});

test('intent: falls back to preceding text in the same user turn, none after a new turn', () => {
  const records = [
    user('go', 1),
    asst('m0', [text('plan: add tests')], 2),
    asst('m2', [use('Write', '/w1', 'u1')], 3),
    user('next', 4),
    asst('m3', [use('Write', '/w2', 'u2')], 5),
  ];
  const S = scanSession({ records }, 'p', tmpdir());
  assert.equal(S.files.modified[0].intent, 'plan: add tests');
  assert.equal(S.files.modified[1].intent, undefined);
});

test('intent: absent without message.id and for subagent writes', () => {
  const records = [
    user('go', 1),
    { type: 'assistant', timestamp: ts(2), message: { content: [text('some text'), use('Write', '/w1', 'u1')] }, _l: 2 },
    asst('m1', [text('sub text'), use('Write', '/sw', 'u2')], 3, { _sub: true }),
  ];
  const S = scanSession({ records }, 'p', tmpdir());
  assert.equal(S.files.modified[0].intent, undefined);
  assert.equal(S.files.modified[1].intent, undefined);
});
