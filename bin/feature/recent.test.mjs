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

test('recent: window, open vs closed, newest open time first, stubs and commits not listed, read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const closed = new Date(Date.now() - 0.5 * 864e5).toISOString();
  put(bank, 'work/cur/log/2026-01-01-0900-in-window.md', `---\nclosed: ${closed}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-01-01-1000-newer-open.md', 'x\n');
  put(bank, 'work/cur/log/2026-01-01-0800-curated-no-close.md', '---\ncurated: r1\n---\nx\n');
  put(bank, 'work/cur/log/2026-10-20-0900-old-closed.md', `---\nclosed: ${ago(10)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0905-stub-abcd1234.md', '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: abcd1234\n');
  put(bank, 'work/aaa/log/2026-10-21-0900-other-proj.md', 'x\n');
  gb(bank, 'add', '-A'); const before = g(bank, 'status', '--porcelain');
  const r = run(bank, repo, 'recent');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ {2}01-01 09:00 -> (\d\d-\d\d )?\d\d:\d\d closed {2}in-window$/m);
  assert.match(r.stdout, /^ {2}01-01 10:00 -> open \d+[mhd]\w* {2}newer-open$/m);
  assert.match(r.stdout, /^ {2}01-01 08:00 -> curated, no close time {2}curated-no-close$/m);
  assert.ok(r.stdout.indexOf('newer-open') < r.stdout.indexOf('in-window'));
  assert.doesNotMatch(r.stdout, /old-closed|stub|repo commits|curated:|\[uncurated\]/);
  assert.ok(r.stdout.indexOf('cur:') < r.stdout.indexOf('aaa:'));
  assert.equal(g(bank, 'status', '--porcelain'), before); assert.throws(() => g(bank, 'log', '--oneline'));
  assert.equal(run(bank, repo, 'recent', '--days', '30').stdout.includes('old-closed'), true);
});

test('recent: intent comes from the first backlog tag, open or done item, clipped; no tag or no item: slug only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const long = 'finish line '.repeat(20).trim();
  put(bank, 'work/cur/backlog/item-open.md', `# t\nIntent: ${long}\nTodo:\n`);
  put(bank, 'work/cur/backlog/done/item-done-2026-10-01.md', '# t\nIntent: shipped thing\nTodo:\n');
  put(bank, 'work/cur/log/2026-10-21-0900-a-open-item.md', 'Done:\n- x (backlog item-open)\n');
  put(bank, 'work/cur/log/2026-10-21-0901-b-done-item.md', 'Done:\n- x\n\nOpen:\n- y (backlog item-done)\n');
  put(bank, 'work/cur/log/2026-10-21-0902-c-gone-item.md', 'Done:\n- x (backlog item-gone)\n');
  put(bank, 'work/cur/log/2026-10-21-0903-d-no-tag.md', 'Done:\n- x\n');
  const r = run(bank, repo, 'recent', '--days', '30');
  assert.equal(r.status, 0); assert.equal(r.stderr, '');
  const intent = n => r.stdout.split('\n')[r.stdout.split('\n').findIndex(l => l.endsWith(n)) + 1];
  assert.match(intent('a-open-item'), /^ {6}intent: finish line.*… \(backlog item-open\)$/);
  assert.ok(intent('a-open-item').length < 150);
  assert.equal(intent('b-done-item'), '      intent: shipped thing (backlog item-done)');
  for (const n of ['c-gone-item', 'd-no-tag']) assert.doesNotMatch(intent(n) || '', /intent:/);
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
  assert.doesNotMatch(r.stdout, /snap-gone/); assert.doesNotMatch(r.stdout, /\[snapshot /);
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
  assert.match(c, /^Recent session logs \(last 2d, newest first; `bank recent` shows times and open or closed state\): cur: (alpha, beta|beta, alpha); zzz: gamma; \+1 stubs \(auto-written placeholders\)$/m);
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

test('recent: order is open time desc, same minute by name desc, in both recent and the context works line', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/log/2026-10-21-0900-aa-first.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-0900-bb-second.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-1000-cc-later.md', `---\nclosed: ${new Date().toISOString()}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0800-dd-early.md', `---\nclosed: ${ago(0.1)}\n---\nx\n`);
  const names = ['cc-later', 'bb-second', 'aa-first', 'dd-early'];
  const ordered = s => { const o = names.map(n => s.indexOf(n)); return o.every(i => i >= 0) && o.every((i, k) => k === 0 || o[k - 1] < i); };
  const r = run(bank, repo, 'recent', '--days', '30');
  assert.equal(r.status, 0);
  assert.ok(ordered(r.stdout), `recent order: ${r.stdout}`);
  const l = run(bank, repo, 'context', 'works').stdout.match(/^Recent session logs \(.*$/m)[0];
  assert.ok(ordered(l), `context order: ${l}`);
});
