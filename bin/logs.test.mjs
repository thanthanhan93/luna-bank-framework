import test from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkbank, put } from './testkit.mjs';

// One fixture bank per file: logs.mjs pins BANK from MEMORY_BANK at first import.
const bank = mkbank();
process.env.MEMORY_BANK = bank;
const { STUB_PREFIX, STUB_PREFIX_RE, isStub, stubId, stubName, sessionOf, settledLogCount, stubTranscript } = await import('./logs.mjs');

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

test('stubTranscript reads the transcript: field of a stub', () => {
  assert.equal(stubTranscript('transcript: /tmp/a.jsonl\n'), '/tmp/a.jsonl');
  assert.equal(stubTranscript('transcript: ~/x/y.jsonl'), join(homedir(), '/x/y.jsonl'));
  assert.equal(stubTranscript('transcript: ?'), null);
  assert.equal(stubTranscript('transcript: opencode session export ses_1'), null);
  assert.equal(stubTranscript('no field'), null);
});

test('settledLogCount: uncurated non-stub logs that are not fresh', () => {
  for (let i = 0; i < 3; i++) put(bank, `work/p/log/2026-01-0${i + 1}-1000-old${i}.md`, `---\nsession: s${i}\nclosed: 2026-01-0${i + 1}T10:00:00Z\n---\nDone:\nx${i}\n`);
  put(bank, 'work/p/log/2026-01-09-1000-fresh.md', '---\nsession: f\n---\nDone:\nfresh\n', 0);
  put(bank, 'work/p/log/2026-01-08-1000-cur.md', '---\nsession: c\ncurated: run1\n---\nDone:\ncur\n');
  put(bank, 'work/p/log/2026-01-07-1000-stub-abcd1234.md', '# Log stub\n\nsession: z\n');
  assert.equal(settledLogCount('p'), 3);
  assert.equal(settledLogCount('missing'), 0);
});
