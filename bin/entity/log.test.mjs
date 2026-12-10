import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { LOG_NAME_HEAD, LOG_NAME_HEAD_RE, LOG_PLATFORMS, logSlug, logDate, archivedLog, logOf, logOpenMs, section, logBacklogId, sessionOf, logPlatform, cwdOf, setClosedFrontmatter, closeLogFile, closedMs, startedMs } from './log.mjs';

test('LOG_NAME_HEAD / logSlug / logDate: <yyyy-mm-dd>-<hhmm>-<slug>.md', () => {
  assert.equal(LOG_NAME_HEAD, String.raw`\d{4}-\d\d-\d\d-\d{4}-`);
  assert.ok(LOG_NAME_HEAD_RE.test('2026-10-18-0615-my-log.md'));
  assert.ok(!LOG_NAME_HEAD_RE.test('x2026-10-18-0615-a.md'));
  assert.ok(!LOG_NAME_HEAD_RE.test('2026-10-18-a.md'));
  assert.equal(logSlug('2026-10-18-0615-my-log.md'), 'my-log');
  assert.equal(logSlug('2026-10-18-0615-stub-abc.md'), 'stub-abc');
  assert.equal(logSlug('plain.md'), 'plain');
  assert.equal(logDate('2026-10-18-0615-my-log.md'), '2026-10-18');
  assert.equal(logDate('notes.md'), '?');
});

test('sessionOf / cwdOf: first `session:` / `cwd:` line, empty when absent', () => {
  assert.equal(sessionOf('# Log stub\n\nsession: sess-abcd-1234\ntranscript: /tmp/x.jsonl\n'), 'sess-abcd-1234');
  assert.equal(sessionOf('no field here\n'), '');
  assert.equal(sessionOf('x session: inline\n'), '');
  assert.equal(cwdOf('session: s\ncwd: /Users/a/repo\n'), '/Users/a/repo');
  assert.equal(cwdOf('cwd:   ~/x y\n'), '~/x');
  assert.equal(cwdOf('no field\n'), '');
});

test('setClosedFrontmatter / closedMs: closed stamp round trip', () => {
  const t = setClosedFrontmatter('body\n', '2026-10-24T10:00:00.000Z', { session: 's1', cwd: '/x' });
  assert.equal(t, '---\nclosed: 2026-10-24T10:00:00.000Z\nsession: s1\ncwd: /x\n---\nbody\n');
  assert.equal(closedMs(t), Date.parse('2026-10-24T10:00:00.000Z'));
  assert.equal(closedMs('body only\n'), 0);
  assert.equal(closedMs('---\nclosed: nope\n---\nb\n'), 0);
  const parsed = parse(setClosedFrontmatter(t, '2026-10-25T00:00:00.000Z'));
  assert.ok(parsed.fm);
  assert.equal(parsed.fm.closed, '2026-10-25T00:00:00.000Z');
});


test('startedMs: reads started: frontmatter', () => {
  assert.equal(startedMs('---\nstarted: 2026-01-02T03:04:05.000Z\n---\nb\n'), Date.parse('2026-01-02T03:04:05.000Z'));
  assert.equal(startedMs('body only\n'), 0);
  assert.equal(startedMs('---\nstarted: nope\n---\nb\n'), 0);
});

test('logPlatform: classifies opencode, claude-code, and keeps historical pi stubs/transcripts unknown', () => {
  assert.equal(logPlatform('session: ses_abc123\n'), 'opencode');
  assert.equal(logPlatform('session: opencode\n'), 'opencode');
  assert.equal(logPlatform('session: opencode-resume\n'), 'opencode');
  assert.equal(logPlatform('session: 0a1b2c3d-1111-2222-3333-444455556666\n'), 'claude-code');
  assert.equal(logPlatform('session: abcdef12\n'), 'claude-code');
  assert.equal(logPlatform('session: custom-slug\n'), 'unknown');
  assert.equal(logPlatform('no session line\n'), 'unknown');
  assert.equal(logPlatform('# Log stub (pi SessionEnd): session left no log\n\nsession: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\ntranscript: /tmp/nope.jsonl\n'), 'unknown');
  assert.equal(logPlatform('---\nclosed: 2026-11-10T10:00:00.000Z\nstarted: 2026-11-10T09:00:00.000Z\n---\n# Log stub (pi SessionEnd): session left no log\n\nsession: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\ntranscript: /tmp/nope.jsonl\n'), 'unknown');
  assert.equal(logPlatform('# Log stub (pi sweep): session left no log\n\nsession: 01a18d72-b8a0-7309-ad2c-bf69a41134f8\n'), 'unknown');
  assert.equal(logPlatform('session: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\ntranscript: ~/.pi/agent/sessions/--x--/s.jsonl\n'), 'unknown');
  assert.equal(logPlatform('session: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\ntranscript: /Users/than.an/.pi/agent/sessions/--x--/s.jsonl\n'), 'unknown');
  assert.equal(logPlatform('---\ntranscript: ~/.pi/agent/sessions/--x--/s.jsonl\n---\nsession: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\n'), 'unknown');
  assert.equal(logPlatform('# Log stub (SessionEnd): session left no log\n\nsession: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\ntranscript: /Users/than.an/.pi/agent/sessions/--x--/s.jsonl\n'), 'unknown');
});

test('logPlatform: quoted pi stub or transcript lines in body never misclassify opencode or claude-code', () => {
  const quoted = '# Log stub (pi SessionEnd): quoted example\ntranscript: /Users/than.an/.pi/agent/sessions/--x--/s.jsonl\n';
  assert.equal(logPlatform(`session: ses_abc123\n\n${quoted}`), 'opencode');
  assert.equal(logPlatform(`# Log stub (pi SessionEnd): quoted\n\nsession: ses_abc123\ntranscript: ~/.pi/agent/sessions/--x--/s.jsonl\n`), 'opencode');
  assert.equal(logPlatform(`---\nsession: 0a1b2c3d-1111-2222-3333-444455556666\n---\nDone:\n${quoted}`), 'claude-code');
  assert.equal(logPlatform(`session: 0a1b2c3d-1111-2222-3333-444455556666\nDone:\n${quoted}`), 'claude-code');
  assert.equal(logPlatform(`session: 0a1b2c3d-1111-2222-3333-444455556666\n\n${quoted}`), 'claude-code');
  assert.equal(logPlatform(`# Log stub (SessionEnd): session left no log\n\nsession: 0a1b2c3d-1111-2222-3333-444455556666\ntranscript: /tmp/claude.jsonl\ncwd: /repo\nbranch: main\nuser turns: 1\ntool uses: 0\nuser:\n- L1: ${quoted}`), 'claude-code');
});

test('archivedLog, logOf, logOpenMs, section, logBacklogId, isPiStub blank lines, and closeLogFile', () => {
  assert.equal(archivedLog('work/p/log/a.md'), 'work/p/log/archive/a.md');
  assert.equal(logOf('id:1:2'), 'id');
  assert.equal(logOpenMs('2026-11-02-0930-a.md'), new Date(2026, 10, 2, 9, 30).getTime());
  assert.equal(logOpenMs('bad.md'), 0);

  const body = 'Done:\n- fixed (backlog my-item)\nOpen:\n- todo (backlog other-item)\n';
  assert.equal(section(body, 'Done'), '- fixed (backlog my-item)');
  assert.equal(logBacklogId(body), 'my-item');
  assert.equal(logBacklogId('Open:\n- x (backlog open-id)\n'), 'open-id');
  assert.equal(logBacklogId('no id'), '');

  assert.equal(logPlatform('\n\n# Log stub (claude)\n\nsession: 12345678\ntranscript: /a/.claude/b\n'), 'claude-code');
  assert.equal(logPlatform('session: 12345678\n'), 'claude-code');
  assert.equal(logPlatform('session: 12345678\ntranscript: /x/.pi/agent/sessions/s.jsonl\n'), 'unknown');

  assert.throws(() => closeLogFile(/** @type {string} */ (/** @type {unknown} */ (null))), /file not found: null/);
  assert.throws(() => closeLogFile('/nonexistent/file.md'), /file not found/);
  const d = tmp();
  const f = join(d, 'l.md');
  writeFileSync(f, '---\nsession: s1\n---\nbody\n');
  closeLogFile(f, '2026-11-02T10:00:00Z');
  assert.match(readFileSync(f, 'utf8'), /closed: 2026-11-02T10:00:00Z/);
  rmSync(d, { recursive: true });
});

test('section: only lines after the exact head line; LOG_PLATFORMS pinned', () => {
  assert.equal(section('intro\nDone:\nline1\nline2\n', 'Done'), 'line1\nline2\n');
  assert.deepEqual(LOG_PLATFORMS, ['claude-code', 'opencode', 'agy', 'unknown']);
  assert.equal(logPlatform('---\nsession: abcdefab-cdef-abcd-efab-cdefabcdefab\n---\n\n\n'), 'claude-code');
});

test('logPlatform: blank tail after a non-pi stub head reads as claude-code, not a pi stub', () => {
  assert.equal(logPlatform('---\nsession: abcdefab-cdef-abcd-efab-cdefabcdefab\n---\n\n# Log stub (claude-code)\n\n\n'), 'claude-code');
});

test('logPlatform: a UUID stub whose transcript is an antigravity-cli path is agy, not claude-code', () => {
  const sid = '93403c2a-47c9-4152-adea-999b604db379';
  const agy = `---\nclosed: 2026-12-04T23:01:44.000Z\n---\n# Log stub (agy sweep): session left no log\n\nsession: ${sid}\ntranscript: /Users/x/.gemini/antigravity-cli/brain/${sid}/.system_generated/logs/transcript.jsonl\ncwd: /w\n`;
  assert.equal(logPlatform(agy), 'agy');
  assert.equal(logPlatform(`session: ${sid}\ntranscript: /Users/x/.claude/projects/p/${sid}.jsonl\n`), 'claude-code');
  assert.equal(logPlatform(`session: ${sid}\nDone:\ntranscript: /x/antigravity-cli/brain/y\n`), 'claude-code');
});
