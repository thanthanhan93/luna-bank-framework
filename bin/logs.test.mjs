import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp, put } from './testkit.mjs';
import { STUB_PREFIX, STUB_PREFIX_RE, isStub, stubId, stubName, sessionOf } from './logs.mjs';

test('stub/log name format and sessionOf (one owner: logs.mjs)', () => {
  assert.equal(STUB_PREFIX, String.raw`\d{4}-\d\d-\d\d-\d{4}-stub-`);
  assert.equal(isStub('2026-10-18-0615-stub-abcdef12.md'), true);
  // PR #166: a log with `-stub-` in its slug is not a stub
  assert.equal(isStub('2026-10-18-0615-opencode-log-stub-export.md'), false);
  assert.equal(isStub('x-stub-1.md'), false); // no date prefix
  assert.equal(STUB_PREFIX_RE.test('2026-10-18-0615-stub-x.md'), true);
  assert.equal(STUB_PREFIX_RE.test('2026-10-18-0615-opencode-log-stub-export.md'), false);
  assert.equal(stubId('2026-10-18-0615-stub-abcdef12.md'), 'abcdef12');
  assert.equal(stubId('2026-10-18-0615-a.md'), '');
  assert.equal(stubName(new Date(2026, 9, 18, 6, 15), 'abcdef12'), '2026-10-18-0615-stub-abcdef12.md');
  assert.equal(stubId(stubName(new Date(), 'zz999999')), 'zz999999');
  assert.equal(sessionOf('# Log stub\n\nsession: sess-abcd-1234\ntranscript: /tmp/x.jsonl\n'), 'sess-abcd-1234');
  assert.equal(sessionOf('no field here\n'), '');
});

test('logs(): stubs counts only non-noise stubs', () => {
  const b = tmp(), L = n => `work/p/log/2026-10-20-09${n}-stub-abcd12${n}.md`;
  put(b, L('00'), '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: a\n');
  put(b, L('01'), '# Log stub (SessionEnd): session left no log\n\nsession: b\nuser turns: 3\ntool uses: 2\n');
  put(b, L('02'), '# Log stub (SessionEnd): session left no log\n\nsession: c\nsignals:\n- tool errors: 1\n');
  put(b, L('03'), '---\ncurated: r1\n---\n# Log stub (SessionEnd): session left no log\n\nsession: d\nuser turns: 3\ntool uses: 2\n');
  const mod = fileURLToPath(new URL('./logs.mjs', import.meta.url));
  const r = spawnSync('node', ['--input-type=module', '-e', `import { logs } from ${JSON.stringify(mod)}; console.log(JSON.stringify(logs('p')))`], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(JSON.parse(r.stdout).stubs, 2);
});
