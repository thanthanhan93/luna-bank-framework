import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../infra/frontmatter.mjs';
import { LOG_NAME_HEAD, LOG_NAME_HEAD_RE, logSlug, logDate, sessionOf, cwdOf, setClosedFrontmatter, closedMs, startedMs } from './log.mjs';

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
  assert.equal(parse(setClosedFrontmatter(t, '2026-10-25T00:00:00.000Z')).fm.closed, '2026-10-25T00:00:00.000Z');
});


test('startedMs: reads started: frontmatter', () => {
  assert.equal(startedMs('---\nstarted: 2026-01-02T03:04:05.000Z\n---\nb\n'), Date.parse('2026-01-02T03:04:05.000Z'));
  assert.equal(startedMs('body only\n'), 0);
  assert.equal(startedMs('---\nstarted: nope\n---\nb\n'), 0);
});
