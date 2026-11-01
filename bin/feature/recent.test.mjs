import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, g, run, mkrepo } from '../testkit.mjs';


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)

const gb = (bank, ...a) => g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a);
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const mkbank = () => { const b = tmp(); g(b, 'init', '-q'); return b; };
const rt = (bank, repo) => ({ bank, repo, rec: (...a) => run(bank, repo, 'recent', ...a) });

test('recent: window, closed vs mtime, stubs, current project first, read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/log/2026-01-01-0900-in-window.md', `---\nclosed: ${ago(0.5)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-20-0900-old-closed.md', `---\nclosed: ${ago(10)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0900-mtime-log.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-0905-stub-abcd1234.md', '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: abcd1234\n');
  put(bank, 'work/cur/log/2026-10-21-0906-stub-efgh5678.md', '# Log stub (SessionEnd): session left no log\n\nsession: efgh5678\nuser turns: 3\ntool uses: 2\n');
  put(bank, 'work/aaa/log/2026-10-21-0900-other-proj.md', 'x\n');
  gb(bank, 'add', '-A'); const before = g(bank, 'status', '--porcelain');
  const r = run(bank, repo, 'recent');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ {2}\d\d-\d\d \d\d:\d\d in-window {2}\[uncurated\]/m);
  assert.doesNotMatch(r.stdout, /old-closed/);
  assert.match(r.stdout, /^ {2}~\d\d-\d\d \d\d:\d\d mtime-log/m);
  assert.match(r.stdout, /stubs \(pointer\): 1, newest .*stub-efgh5678/);
  assert.doesNotMatch(r.stdout, /stub-abcd1234/);
  assert.ok(r.stdout.indexOf('cur:') < r.stdout.indexOf('aaa:'));
  assert.match(r.stdout, /repo commits \(cur, last 2d\):\n {2}\w+ i/);
  assert.equal(g(bank, 'status', '--porcelain'), before); assert.throws(() => g(bank, 'log', '--oneline'));
  assert.equal(run(bank, repo, 'recent', '--days', '30').stdout.includes('old-closed'), true);
});

test('recent: deleted log in a logs: snapshot commit is not listed (no branch scan); read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const rel = 'work/cur/log/2026-10-21-0900-snap-gone.md';
  put(bank, rel, `---\nclosed: ${ago(0.3)}\n---\nx\n`); put(bank, 'work/cur/log/2026-10-21-0901-stub-ffff0000.md', 's\n');
  gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  unlinkSync(join(bank, rel)); unlinkSync(join(bank, 'work/cur/log/2026-10-21-0901-stub-ffff0000.md'));
  gb(bank, 'commit', '-q', '-am', 'curate: x', '-m', '2026-10-21-0900-snap-gone.md -> knowledge:foo');
  const log0 = g(bank, 'log', '--oneline');
  const r = run(bank, repo, 'recent');
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /snap-gone/); assert.doesNotMatch(r.stdout, /\[snapshot /); assert.doesNotMatch(r.stdout, /stubs \(pointer\)/);
  assert.equal(g(bank, 'log', '--oneline'), log0); assert.equal(g(bank, 'status', '--porcelain'), '');
  const c = run(bank, repo, 'context', 'works').stdout;
  assert.doesNotMatch(c, /snap-gone/); assert.doesNotMatch(c, /^Recent session logs \(/m);
});

test('recent: context line format, stubs only counted, omitted when empty, bad --days', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  assert.doesNotMatch(run(bank, repo, 'context', 'works').stdout, /^Recent session logs \(/m);
  put(bank, 'work/cur/log/2026-10-21-0900-alpha.md', 'x\n'); put(bank, 'work/cur/log/2026-10-21-1000-beta.md', 'x\n');
  put(bank, 'work/zzz/log/2026-10-21-1000-gamma.md', 'x\n'); put(bank, 'work/zzz/log/2026-10-21-1001-stub-aaaa1111.md', 'x\n');
  const c = run(bank, repo, 'context', 'works').stdout;
  assert.match(c, /^Recent session logs \(last 2d, newest first; `bank recent` shows paths and curate state\): cur: (alpha, beta|beta, alpha); zzz: gamma; \+1 stubs \(auto-written placeholders\)$/m);
  assert.doesNotMatch(c, /stub-aaaa1111/);
  for (let i = 0; i < 40; i++) put(bank, `work/cur/log/2026-10-21-1100-${'long'.repeat(8)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'works').stdout.match(/^Recent session logs \(.*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /zzz: gamma/); assert.match(l, /, \+\d+ more; /);
  for (const x of l.match(/(long)+\d*/g) || []) assert.match(x, /^(long){8}\d\d?$/);
  for (const bad of ['0', '-1', 'x', '1.5']) assert.equal(run(bank, repo, 'recent', '--days', bad).status, 2, bad);
  assert.equal(run(bank, repo, 'recent', '--days').status, 2);
});

test('recent: line caps with +N more across projects', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  for (let p = 0; p < 12; p++) for (let i = 0; i < 3; i++) put(bank, `work/p${String(p).padStart(2, '0')}/log/2026-10-21-1100-${'slug'.repeat(6)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'works').stdout.match(/^Recent session logs \(.*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /; \+\d+ more logs$/);
});


test('recent: stub order and window use closed/started, not mtime', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const hrs = h => new Date(Date.now() - h * 3600e3).toISOString();
  const body = '\n# Log stub (SessionEnd): session left no log\n\nuser turns: 3\ntool uses: 2\n';
  put(bank, 'work/cur/log/2026-10-21-0905-stub-aaaaaaaa.md', `---\nclosed: ${hrs(3)}\n---${body}`, 0); // old close, fresh mtime
  put(bank, 'work/cur/log/2026-10-21-0906-stub-bbbbbbbb.md', `---\nclosed: ${hrs(1)}\n---${body}`, 5 * 3600); // recent close, old mtime
  put(bank, 'work/cur/log/2026-10-21-0907-stub-cccccccc.md', `---\nstarted: ${hrs(2)}\n---${body}`, 5 * 3600); // started only
  const r = run(bank, repo, 'recent', '--days', '1');
  assert.match(r.stdout, /stubs \(pointer\): 3, newest .*stub-bbbbbbbb/);
  assert.doesNotMatch(r.stdout, /~\d\d-\d\d/);
  put(bank, 'work/cur/log/2026-10-21-0908-stub-dddddddd.md', `---\nclosed: ${hrs(30)}\n---${body}`, 0); // fresh mtime, closed outside 1 day
  assert.match(run(bank, repo, 'recent', '--days', '1').stdout, /stubs \(pointer\): 3,/);
});
