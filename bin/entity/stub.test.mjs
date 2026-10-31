import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUB_MARK, STUB_PREFIX, STUB_PREFIX_RE, stubName, stubId, isStub, extractSignals, stubSection, stubNoise, USER_MAX, ASSISTANT_MAX, stubSec, stubBody, stubText, stubCounts } from './stub.mjs';

test('stub name: STUB_MARK / STUB_PREFIX / stubName / stubId / isStub round trip', () => {
  assert.equal(STUB_MARK, '-stub-');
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
  assert.equal(stubName(new Date(2026, 0, 2, 3, 4), 'zz999999'), '2026-01-02-0304-stub-zz999999.md'); // zero padded
  assert.equal(stubId(stubName(new Date(), 'zz999999')), 'zz999999');
  assert.equal(isStub(stubName(new Date(), 'zz999999')), true);
});

test('extractSignals: items under `signals:` joined by "; ", stops at a blank line after items or a non-item line', () => {
  assert.equal(extractSignals('x\nsignals:\n- tool errors: 2\n  - boom\n- second\n\nCurator: read'), 'tool errors: 2; boom; second');
  assert.equal(extractSignals('signals:\n\n- late item\nnext: y'), 'late item');
  assert.equal(extractSignals('signals:\nCurator: none'), '');
  assert.equal(extractSignals('user:\n- L1: hi\n'), '');
});

test('stubSection: `- ` lines right after the named header, [] when absent', () => {
  const t = 'user turns: 2\nuser:\n- L1: hi\n- L3 mid: ok\ndenied:\n- Bash: rm\nbank writes:\n';
  assert.deepEqual(stubSection(t, 'user'), ['- L1: hi', '- L3 mid: ok']);
  assert.deepEqual(stubSection(t, 'denied'), ['- Bash: rm']);
  assert.deepEqual(stubSection(t, 'bank writes'), []);
  assert.deepEqual(stubSection(t, 'assistant final'), []);
});

test('stubNoise: nothing to curate = no signals and (covered by a log, or one turn, no tools, no bank writes)', () => {
  const head = '# Log stub (SessionEnd): session left no log\n\nsession: s\n';
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 0\nuser:\n- L1: hi\n'), true);
  assert.equal(stubNoise(head + 'user turns: 2\ntool uses: 0\n'), false);
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 3\n'), false);
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 0\nbank writes:\n- knowledge/p/x.md\n'), false);
  assert.equal(stubNoise(head + 'user turns: 1\ntool uses: 0\nsignals:\n- tool errors: 1\n'), false);
  assert.equal(stubNoise('# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nuser turns: 5\n'), true);
  assert.equal(stubNoise('# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsignals:\n- x\n'), false);
  assert.equal(stubNoise(head + 'user:\n- L1: hi\n'), false); // old format without counters is a unit
});

test('stubSec / stubBody / stubText / stubCounts: golden stub text', () => {
  assert.equal([USER_MAX, ASSISTANT_MAX].join(), '8,10');
  assert.equal(stubSec('user', []), '');
  assert.equal(stubSec('user', ['- L1: hi', '- L2 mid: x']), 'user:\n- L1: hi\n- L2 mid: x\n');
  const S = { turns: 2, toolUses: 1, userLines: ['- L1: hi'], denied: [], bankWrites: ['knowledge/p/x.md'], asstLines: ['- L9: done'] };
  const body = stubBody(S);
  assert.equal(body, 'user turns: 2\ntool uses: 1\nuser:\n- L1: hi\nbank writes:\n- knowledge/p/x.md\nassistant final:\n- L9: done\n');
  const sig = '\nsignals:\n- tool errors: 1\n  - boom\n';
  assert.equal(stubText({ event: 'SessionEnd', wrote: false, sid: 'sess-1', transcript: '/t.jsonl', cwd: '/w', branch: 'main', body, sig }),
    '# Log stub (SessionEnd): session left no log\n\nsession: sess-1\ntranscript: /t.jsonl\ncwd: /w\nbranch: main\n' + body + sig + '\nCurator: triage from user/assistant/denied/bank writes; open the transcript at the L<n> pointers only if bank writes or a decision show without a log.\n');
  assert.match(stubText({ event: 'PreCompact', wrote: true, sid: 's', transcript: 't', cwd: 'c', branch: 'b', body, sig: '' }), /^# Log stub \(PreCompact\): session wrote a log; transcript for signals only\n[\s\S]*\nCurator: the log covers this session; read only the signals\. \/curate marks this stub `curated:`; nothing deletes it\.\n$/);
  assert.equal(stubCounts(body), 'user turns: 2|tool uses: 1');
  assert.equal(stubCounts('x'), 'undefined|undefined');
});
