import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unlinkSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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
  for (const slug of ['in-window', 'mtime-log']) {
    const f = r.stdout.match(new RegExp(`${slug} {2}\\[uncurated\\] {2}(\\S+) ~(\\d+)t$`, 'm'));
    assert.ok(f, `${slug} line ends with path and ~Nt`);
    assert.equal(Number(f[2]), Math.ceil(statSync(f[1]).size / 4));
  }
  const recentLn = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(.*$/m)?.[0];
  assert.ok(recentLn, 'context rules has a recent line');
  assert.doesNotMatch(recentLn, /~\d+t/);
  assert.match(r.stdout, /repo commits \(cur, last 2d\):\n {2}\w+ i/);
  assert.equal(g(bank, 'status', '--porcelain'), before); assert.throws(() => g(bank, 'log', '--oneline'));
  assert.equal(run(bank, repo, 'recent', '--days', '30').stdout.includes('old-closed'), true);
});

test('recent: aggregate stub line tags the newest stub raw transcript size, only for an existing file', () => {
  const repo = mkrepo('cur'), stubLine = (bank, tr) => {
    put(bank, 'work/cur/log/2026-10-21-0905-stub-abcd1234.md', `# Log stub\n\nsession: s1\ntranscript: ${tr}\n`);
    return run(bank, repo, 'recent').stdout;
  };
  const tf = join(tmp(), 'raw.jsonl'); writeFileSync(tf, 'x'.repeat(4000));
  assert.match(stubLine(mkbank(), tf), /newest .*stub-abcd1234\.md ~1000t$/m);
  assert.match(stubLine(mkbank(), 'opencode session export ses_1'), /newest .*stub-\w+\.md$/m);
  assert.match(stubLine(mkbank(), join(tmp(), 'missing.jsonl')), /newest .*stub-\w+\.md$/m);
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
  const c = run(bank, repo, 'context', 'rules').stdout;
  assert.doesNotMatch(c, /snap-gone/); assert.doesNotMatch(c, /^recent \(/m);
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

test('recent: line caps with +N more across projects', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  for (let p = 0; p < 12; p++) for (let i = 0; i < 3; i++) put(bank, `work/p${String(p).padStart(2, '0')}/log/2026-10-21-1100-${'slug'.repeat(6)}${i}.md`, 'x\n');
  const l = run(bank, repo, 'context', 'rules').stdout.match(/^recent \(2d\): .*$/m)[0];
  assert.ok(l.length < 420); assert.match(l, /; \+\d+ more \(bank recent\)$/);
});

test('recent: outcome regex accepts plain, dash-prefixed and arrow forms', async () => {
  const { OUTCOME_RE } = await import('./logs.mjs');
  for (const l of ['a.md -> x', '- a.md -> x', 'a.md → x']) assert.equal(l.match(OUTCOME_RE)?.[2], 'x', l);
  assert.equal('a.md x'.match(OUTCOME_RE), null);
});

// recentData with a counting stat, run in a child so BANK binds to the test bank
const statCalls = (bank, deep) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e',
  `const { recentData } = await import(${JSON.stringify(new URL('./recent.mjs', import.meta.url).href)}); let n = 0;
   const res = recentData(2, ${deep}, f => { n++; return { size: 40, mtimeMs: Date.now() }; });
   process.stdout.write(JSON.stringify({ n, raw: res.flatMap(r => r.entries).filter(e => e.raw).length }));`],
  { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('recent: the hook path (deep=false) does no stat for closed logs and keeps no raw stub text; deep stats every file', () => {
  const bank = mkbank();
  put(bank, 'work/cur/log/2026-10-21-0900-closed-a.md', `---\nclosed: ${ago(0.5)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0901-closed-b.md', `---\nclosed: ${ago(0.4)}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0905-stub-abcd1234.md', '# Log stub\n\nsession: s1\ntranscript: /x/y.jsonl\n');
  assert.deepEqual(statCalls(bank, false), { n: 1, raw: 0 }); // only the stub (no closed time) needs its mtime
  assert.deepEqual(statCalls(bank, true), { n: 4, raw: 1 }); // 3 files + newest stub transcript
});
