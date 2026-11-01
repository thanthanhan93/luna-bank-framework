import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitHash, parse } from '../infra/frontmatter.mjs';
import { LOG_NAME_HEAD, LOG_NAME_HEAD_RE, logSlug, logDate, sessionOf, cwdOf, setClosedFrontmatter, closedMs, startedMs, OUTCOME_RE, curatedTokens, isCuratedText, stampCurated } from './log.mjs';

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

test('OUTCOME_RE: plain, dash-prefixed and arrow forms', () => {
  for (const l of ['a.md -> x', '- a.md -> x', 'a.md → x']) assert.equal(l.match(OUTCOME_RE)?.[2], 'x', l);
  assert.equal('a.md x'.match(OUTCOME_RE), null);
});

test('curatedTokens: split the curated: value, tolerate missing frontmatter', () => {
  assert.deepEqual(curatedTokens({ curated: 'run1 0123456789ab' }), ['run1', '0123456789ab']);
  assert.deepEqual(curatedTokens({ curated: 'run1' }), ['run1']);
  assert.deepEqual(curatedTokens({}), []);
  assert.deepEqual(curatedTokens(null), []);
});

test('isCuratedText: run id needs no hash (stub) or a hash of the current body (log)', () => {
  const body = 'Done:\n- x\n', h = unitHash(body).slice(0, 12);
  assert.equal(isCuratedText(`---\ncurated: r1\n---\n${body}`), true); // stub / legacy: no hash
  assert.equal(isCuratedText(`---\ncurated: r1 ${h}\n---\n${body}`), true);
  assert.equal(isCuratedText(`---\ncurated: r1 ${h}\n---\n${body}edit\n`), false); // body edited after stamp
  assert.equal(isCuratedText(`---\ncurated: r1 ${h}\nclosed: 2026-10-24T10:00:00.000Z\n---\n${body}`), true); // frontmatter edits keep it
  assert.equal(isCuratedText(`---\nclosed: x\n---\n${body}`), false);
  assert.equal(isCuratedText(`---\ncurated:\n---\n${body}`), false);
  assert.equal(isCuratedText(body), false);
});

test('stampCurated: hash form for logs, plain run id for stubs; idempotent and verifiable', () => {
  const log = '---\nsession: s1\n---\nbody\n';
  const a = stampCurated(log, 'r1');
  assert.match(a, /^curated: r1 [0-9a-f]{12}$/m);
  assert.ok(isCuratedText(a));
  assert.ok(!isCuratedText(a + 'edit'));
  assert.equal(stampCurated(a, 'r1'), a);
  const s = stampCurated(log, 'r1', false);
  assert.match(s, /^curated: r1$/m);
  assert.ok(isCuratedText(s));
  assert.equal(stampCurated('body\n', 'r2', false), '---\ncurated: r2\n---\nbody\n');
});

test('startedMs: reads started: frontmatter', () => {
  assert.equal(startedMs('---\nstarted: 2026-01-02T03:04:05.000Z\n---\nb\n'), Date.parse('2026-01-02T03:04:05.000Z'));
  assert.equal(startedMs('body only\n'), 0);
  assert.equal(startedMs('---\nstarted: nope\n---\nb\n'), 0);
});
