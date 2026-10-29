import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './testkit.mjs';
import { applies, read } from './stub-opencode.mjs';

// fake `opencode` binary on PATH (pattern of bin/stub.test.mjs:275-277): cats a fixture file
const fakeOpencode = () => {
  const fakeBin = tmp(), fixPath = join(fakeBin, 'fix.json');
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });
  return { fixPath, withPath: (fn, path = `${fakeBin}:${process.env.PATH}`) => {
    const old = process.env.PATH;
    process.env.PATH = path;
    try { return fn(); } finally { process.env.PATH = old; }
  } };
};

test('opencode source: export -> normalized records with _l; read() fields exact', () => {
  const oc = fakeOpencode();
  writeFileSync(oc.fixPath, JSON.stringify({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'log it' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 't1', name: 'shell', state: { status: 'completed', input: { command: 'ls' } }, time: { completed: 1200 } }] },
  ] }));
  const r = oc.withPath(() => read({}, 'ses_aaaaaaaa11111111'));
  // (a) user text + shell tool -> user record _l:1, assistant tool_use (shell->Bash) _l:2, then its tool_result
  assert.deepEqual(r.records.map(o => [o.type, o._l]), [['user', 1], ['assistant', 2], ['assistant', 3]]);
  assert.deepEqual(r.records[0].message, { content: [{ type: 'text', text: 'log it' }] });
  assert.deepEqual(r.records[1].message.content[0], { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } });
  assert.equal(r.records[0].timestamp, '1970-01-01T00:00:01.000Z');
  // fields exact
  assert.equal(r.id8, '11111111');
  assert.equal(r.pointer, 'opencode session export ses_aaaaaaaa11111111');
  assert.equal(r.signalEveryRun, true);
});

test('opencode source: missing binary or failed export -> records null; zero messages -> [] not null', () => {
  const oc = fakeOpencode();
  // (b) binary missing from PATH -> records: null
  let r = oc.withPath(() => read({}, 'ses_aaaaaaaa22222222'), '/nonexistent');
  assert.equal(r.records, null);
  assert.equal(r.signalEveryRun, true);
  // (c) fake exits 1 -> records: null
  const failBin = tmp();
  writeFileSync(join(failBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  r = oc.withPath(() => read({}, 'ses_aaaaaaaa33333333'), `${failBin}:${process.env.PATH}`);
  assert.equal(r.records, null);
  // (d) export with zero messages -> records: [] (not null)
  writeFileSync(oc.fixPath, JSON.stringify({ messages: [] }));
  r = oc.withPath(() => read({}, 'ses_aaaaaaaa44444444'));
  assert.deepEqual(r.records, []);
});

test('opencode source: applies truth table; boundary sid 8 chars after ses_', () => {
  // (e) applies truth table
  assert.equal(applies({}, 'ses_abc'), true);
  assert.equal(applies({ transcript_path: '/x' }, 'ses_abc'), false);
  assert.equal(applies({}, 'uuid'), false);
  // boundary: sid = 'ses_1234' -> id8 = 'ses_1234' (slice(-8)); export fails (no binary) -> records null
  const r = read({}, 'ses_1234');
  assert.equal(r.id8, 'ses_1234');
  assert.equal(r.pointer, 'opencode session export ses_1234');
  assert.equal(r.signalEveryRun, true);
  assert.equal(r.records, null);
});
