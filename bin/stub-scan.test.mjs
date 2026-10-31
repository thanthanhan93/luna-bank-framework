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
