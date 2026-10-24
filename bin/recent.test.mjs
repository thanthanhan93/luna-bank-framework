import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, g, run, mkrepo } from './testkit.mjs';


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
  put(bank, 'work/cur/log/2026-10-21-0905-stub-abcd1234.md', 'pointer\n');
  put(bank, 'work/aaa/log/2026-10-21-0900-other-proj.md', 'x\n');
  gb(bank, 'add', '-A'); const before = g(bank, 'status', '--porcelain');
  const r = run(bank, repo, 'recent');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ {2}\d\d-\d\d \d\d:\d\d in-window {2}\[uncurated\]/m);
  assert.doesNotMatch(r.stdout, /old-closed/);
  assert.match(r.stdout, /^ {2}~\d\d-\d\d \d\d:\d\d mtime-log/m);
  assert.match(r.stdout, /stubs \(pointer\): 1, newest .*stub-abcd1234/);
  assert.ok(r.stdout.indexOf('cur:') < r.stdout.indexOf('aaa:'));
  assert.match(r.stdout, /repo commits \(cur, last 2d\):\n {2}\w+ i/);
  assert.equal(g(bank, 'status', '--porcelain'), before); assert.throws(() => g(bank, 'log', '--oneline'));
  assert.equal(run(bank, repo, 'recent', '--days', '30').stdout.includes('old-closed'), true);
});

test('recent: snapshot-committed log shows sha and curate outcome; read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const rel = 'work/cur/log/2026-10-21-0900-snap-me.md';
  put(bank, rel, `---\nclosed: ${ago(0.3)}\n---\nx\n`); put(bank, 'work/cur/log/2026-10-21-0901-stub-ffff0000.md', 's\n');
  gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  const sha = g(bank, 'rev-parse', '--short', 'HEAD').trim();
  unlinkSync(join(bank, rel)); unlinkSync(join(bank, 'work/cur/log/2026-10-21-0901-stub-ffff0000.md'));
  gb(bank, 'commit', '-q', '-am', 'curate: x', '-m', '2026-10-21-0900-snap-me.md -> knowledge:foo\nother line');
  const log0 = g(bank, 'log', '--oneline');
  const r = run(bank, repo, 'recent');
  assert.match(r.stdout, new RegExp(`snap-me {2}\\[snapshot ${sha}\\] {2}git -C .* show ${sha}:${rel}`));
  assert.match(r.stdout, /curated: knowledge:foo/);
  assert.match(r.stdout, /stubs \(pointer\): 1, newest git -C .*stub-ffff0000/);
  assert.equal(g(bank, 'log', '--oneline'), log0); assert.equal(g(bank, 'status', '--porcelain'), '');
  const c = run(bank, repo, 'context', 'rules').stdout;
  assert.match(c, /^recent \(2d\): cur: snap-me; \+1 stubs \(bank recent\)$/m);
});

test('recent: context line format, stubs only counted, omitted when empty, bad --days', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  assert.doesNotMatch(run(bank, repo, 'context', 'rules').stdout, /^recent \(/m);
  put(bank, 'work/cur/log/2026-10-21-0900-alpha.md', 'x\n'); put(bank, 'work/cur/log/2026-10-21-1000-beta.md', 'x\n');
  put(bank, 'work/zzz/log/2026-10-21-1000-gamma.md', 'x\n'); put(bank, 'work/zzz/log/2026-10-21-1001-stub-aaaa1111.md', 'x\n');
  const c = run(bank, repo, 'context', 'rules').stdout;
  assert.match(c, /^recent \(2d\): cur: (alpha, beta|beta, alpha); zzz: gamma; \+1 stubs \(bank recent\)$/m);
  assert.doesNotMatch(c, /stub-aaaa1111/);
  for (let i = 0; i < 40; i++) put(bank, `work/cur/log/2026-10-21-1100-${'long'.repeat(8)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /zzz: gamma/); assert.match(l, /, \+\d+; /);
  for (const x of l.match(/(long)+\d*/g) || []) assert.match(x, /^(long){8}\d\d?$/);
  for (const bad of ['0', '-1', 'x', '1.5']) assert.equal(run(bank, repo, 'recent', '--days', bad).status, 2, bad);
  assert.equal(run(bank, repo, 'recent', '--days').status, 2);
});

test('recent: log in snapshot and on disk shows once (disk entry)', () => {
  const bank = mkbank(), repo = mkrepo('cur'), rel = 'work/cur/log/2026-10-21-0900-dup-me.md';
  put(bank, rel, 'x\n'); gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  const o = run(bank, repo, 'recent').stdout;
  assert.equal(o.split('\n').filter(l => l.includes('dup-me ')).length, 1); assert.match(o, /dup-me {2}\[uncurated\]/);
});

test('recent: snapshot closed: outside window is absent from line and deep; line and recent agree', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/log/2026-10-20-0900-old-snap.md', `---\nclosed: ${ago(10)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0900-new-snap.md', `---\nclosed: ${ago(0.3)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0901-stub-eeee0000.md', 's\n');
  gb(bank, 'add', '-A'); gb(bank, 'commit', '-q', '-m', 'logs: snapshot');
  for (const f of readdirSync(join(bank, 'work/cur/log'))) unlinkSync(join(bank, 'work/cur/log', f));
  gb(bank, 'commit', '-q', '-am', 'curate: x');
  const c = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0], r = run(bank, repo, 'recent').stdout;
  assert.doesNotMatch(c, /old-snap/); assert.doesNotMatch(r, /old-snap/);
  assert.match(c, /new-snap/); assert.match(r, /new-snap/);
  assert.equal((c.match(/new-snap/g) || []).length, 1); assert.equal(r.split('\n').filter(l => l.includes('new-snap ')).length, 1);
});

test('recent: line caps with +N more across projects', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  for (let p = 0; p < 12; p++) for (let i = 0; i < 3; i++) put(bank, `work/p${String(p).padStart(2, '0')}/log/2026-10-21-1100-${'slug'.repeat(6)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /; \+\d+ more \(bank recent\)$/);
});

test('recent: outcome regex accepts plain, dash-prefixed and arrow forms', async () => {
  const { OUTCOME_RE } = await import('./bank.mjs');
  for (const l of ['a.md -> x', '- a.md -> x', 'a.md → x']) assert.equal(l.match(OUTCOME_RE)?.[2], 'x', l);
  assert.equal('a.md x'.match(OUTCOME_RE), null);
});
