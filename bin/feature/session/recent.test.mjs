import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unlinkSync, symlinkSync, realpathSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { today } from '../../infra/time.mjs';
import { tmp, mkput, g, run, mkrepo, spawnBank, SCRIPT } from '../../testkit.mjs';
import { addSessionProject } from '../../entity/session-projects.mjs';


const put = mkput(0);

/** @param {string} bank @param {...string} a */
const gb = (bank, ...a) => g(bank, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a);
/** @param {number} d */
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const mkbank = () => { const b = tmp(); g(b, 'init', '-q'); return b; };

test('recent: window, open vs closed, newest open time first, stubs and commits not listed, read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  const closed = new Date(Date.now() - 0.5 * 864e5).toISOString();
  put(bank, 'work/cur/log/2026-01-01-0900-in-window.md', `---\nclosed: ${closed}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-01-01-1000-newer-open.md', 'x\n');
  put(bank, 'work/cur/log/archive/2026-01-01-0800-curated-no-close.md', 'x\n');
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
  const intent = (/** @type {string} */ n) => /** @type {string} */ (r.stdout).split('\n')[/** @type {string} */ (r.stdout).split('\n').findIndex(l => l.endsWith(n)) + 1];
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
});

const stubText = '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: aaaa1111\n';

test('recent: per-project per-log lines, no stub count; bad --days', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/backlog/item-open.md', '# t\nIntent: finish the thing\nTodo:\n');
  put(bank, 'work/cur/log/2026-10-21-0900-alpha.md', 'Done:\n- x (backlog item-open)\n');
  put(bank, 'work/cur/log/2026-10-21-1000-beta.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-1100-gone.md', 'Done:\n- x (backlog item-gone)\n');
  put(bank, 'work/zzz/log/2026-10-21-1000-gamma.md', 'x\n'); put(bank, 'work/zzz/log/2026-10-21-1001-stub-aaaa1111.md', stubText);
  const r = /** @type {string} */ (run(bank, repo, 'recent', '--days', '30').stdout).split('\n').map(l => l.replace(/ open \d+[mhd]\w*/, ' open AGE'));
  assert.deepEqual(r.filter(l => /^ {2,}\S|^\S+:$/.test(l)), [
    'cur:',
    '  10-21 11:00 -> open AGE  gone',
    '  10-21 10:00 -> open AGE  beta',
    '  10-21 09:00 -> open AGE  alpha',
    '      intent: finish the thing (backlog item-open)',
    'zzz:',
    '  10-21 10:00 -> open AGE  gamma',
  ]);
  assert.doesNotMatch(r.join('\n'), /stub/);
  for (const bad of ['0', '-1', 'x', '1.5']) assert.equal(run(bank, repo, 'recent', '--days', bad).status, 2, bad);
  assert.equal(run(bank, repo, 'recent', '--days').status, 2);
});

test('recent: a log opened earlier but closed later sorts below a log opened later; an item only in backlog/done prints its Intent', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/backlog/done/item-done-2026-10-01.md', '# t\nIntent: shipped thing\nTodo:\n');
  put(bank, 'work/cur/log/2026-10-21-0900-early-closed-late.md', `---\nclosed: ${new Date().toISOString()}\n---\nDone:\n- x (backlog item-done)\n`);
  put(bank, 'work/cur/log/2026-10-21-1000-later-open.md', 'x\n');
  const s = run(bank, repo, 'recent').stdout;
  assert.ok(s.indexOf('later-open') >= 0 && s.indexOf('later-open') < s.indexOf('early-closed-late'), s);
  assert.match(s, /^ {2}10-21 09:00 -> (\d\d-\d\d )?\d\d:\d\d closed {2}early-closed-late\n {6}intent: shipped thing \(backlog item-done\)$/m);
});

test('recent: order is open time desc, same minute by name desc', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  put(bank, 'work/cur/log/2026-10-21-0900-aa-first.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-0900-bb-second.md', 'x\n');
  put(bank, 'work/cur/log/2026-10-21-1000-cc-later.md', `---\nclosed: ${new Date().toISOString()}\n---\nx\n`);
  put(bank, 'work/cur/log/2026-10-21-0800-dd-early.md', `---\nclosed: ${ago(0.1)}\n---\nx\n`);
  const names = ['cc-later', 'bb-second', 'aa-first', 'dd-early'];
  const ordered = (/** @type {string} */ s) => { const o = names.map(n => s.indexOf(n)); return o.every(i => i >= 0) && o.every((i, k) => k === 0 || o[k - 1] < i); };
  const r = run(bank, repo, 'recent', '--days', '30');
  assert.equal(r.status, 0);
  assert.ok(ordered(r.stdout), `recent order: ${r.stdout}`);
});

const FILE_USAGE = 'usage: bank.mjs recent [--days N | --file <path>]\n';
/** @param {string} bank @param {string} d @param {string} files */
const fileStub = (bank, d, files) => { put(bank, `work/cur/log/${d}-0900-stub-aaaa1111.md`, `---\nstarted: ${d}T09:00:00Z\n---\nsession: s1\nbranch: gone-1107\nitem: ship-it\nfiles modified:\n- ${files} t1 L1\n`); put(bank, 'work/cur/backlog/ship-it.md', '# Ship it\nIntent: ship the thing\nTodo:\n'); };

test('recent --file: worktree path of a removed worktree and repo-relative input find the session with its Intent', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  fileStub(bank, today(), `${repo}/.worktrees/gone-1107/docs/proposals/x.md`);
  const rel = run(bank, repo, 'recent', '--file', 'docs/proposals/x.md');
  assert.equal(rel.status, 0); assert.equal(rel.stderr, '');
  assert.match(rel.stdout, /modified {2}ship the thing/);
  assert.match(rel.stdout, /^recent --file docs\/proposals\/x\.md \(cur; best first: modified, narrow sessions; local times\):$/m);
  const abs = run(bank, repo, 'recent', '--file', `${repo}/docs/proposals/x.md`);
  assert.equal(abs.status, 0);
  assert.equal(/** @type {string} */ (abs.stdout).split('\n').find(l => /modified/.test(l)), /** @type {string} */ (rel.stdout).split('\n').find(l => /modified/.test(l)));
  const none = run(bank, repo, 'recent', '--file', 'nothing/here.md');
  assert.equal(none.status, 0); assert.match(none.stdout, /no sessions touched this file/);
});

test('recent --file: from cwd <repo>/.worktrees a bare name is not collapsed to "."', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  fileStub(bank, today(), `${repo}/README.md`);
  mkdirSync(join(repo, '.worktrees'));
  const r = run(bank, join(repo, '.worktrees'), 'recent', '--file', 'x');
  assert.doesNotMatch(r.stdout, /^recent --file \. /m);
  assert.match(r.stdout, /^recent --file \.worktrees\/x /m);
  assert.match(r.stdout, /no sessions touched this file/);
});

test('recent: --file usage errors and no repo', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  for (const a of [['--file'], ['--file', 'a', '--days', '2'], ['--days', '2', '--file', 'a'], ['--file', 'a', 'b']]) {
    const r = run(bank, repo, 'recent', ...a);
    assert.equal(r.status, 2, a.join(' ')); assert.equal(r.stderr, FILE_USAGE);
  }
  const nr = run(bank, tmp(), 'recent', '--file', 'a.md');
  assert.equal(nr.status, 1); assert.match(nr.stderr, /not in a git repo/);
});

test('recent --file: output is read-only', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  fileStub(bank, today(), `${repo}/docs/proposals/x.md`);
  gb(bank, 'add', '-A'); const before = g(bank, 'status', '--porcelain');
  assert.equal(run(bank, repo, 'recent', '--file', 'docs/proposals/x.md').status, 0);
  assert.equal(g(bank, 'status', '--porcelain'), before); assert.throws(() => g(bank, 'log', '--oneline'));
});

function linked() {
  const real = tmp(), link = join(tmp(), 'link'); symlinkSync(real, link);
  const bank = mkbank(), realRepo = join(real, 'payments'); mkdirSync(realRepo); g(realRepo, 'init', '-q'); g(realRepo, 'commit', '-q', '--allow-empty', '-m', 'i');
  const linkRepo = join(link, 'payments');
  /** @param {string} cwd @param {string} spelled @param {string} arg */
  const at = (cwd, spelled, arg) => spawnSync('node', [SCRIPT, 'recent', '--file', arg], { env: { ...process.env, MEMORY_BANK: bank, PWD: spelled }, cwd, encoding: 'utf8' });
  return { bank, realRepo, linkRepo, at };
}
/** @param {string} bank @param {string} d @param {string} f */
const pstub = (bank, d, f) => { put(bank, `work/payments/log/${d}-0900-stub-aaaa1111.md`, `---\nstarted: ${d}T09:00:00Z\n---\nsession: s1\nbranch: b-1\nitem: ship-it\nfiles modified:\n- ${f} t1 L1\n`); put(bank, 'work/payments/backlog/ship-it.md', '# Ship it\nIntent: ship the thing\nTodo:\n'); };
/** @param {import('node:child_process').SpawnSyncReturns<string>} r */
const hit = r => { assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /modified {2}ship the thing/, r.stdout); };

test('recent --file: stub in symlink spelling is found from symlinked and real cwd', () => {
  const { bank, realRepo, linkRepo, at } = linked();
  pstub(bank, today(), `${linkRepo}/.worktrees/b-1/src/x.ts`);
  assert.equal(realpathSync(linkRepo), realRepo);
  hit(at(linkRepo, linkRepo, 'src/x.ts'));
  hit(at(realRepo, realRepo, 'src/x.ts'));
});

test('recent --file: stub in real spelling is found from symlinked cwd', () => {
  const { bank, realRepo, linkRepo, at } = linked();
  pstub(bank, today(), `${realRepo}/.worktrees/b-1/src/x.ts`);
  hit(at(linkRepo, linkRepo, 'src/x.ts'));
});

test('recent --file: absolute input in either spelling is found', () => {
  const { bank, realRepo, linkRepo, at } = linked();
  pstub(bank, today(), `${linkRepo}/.worktrees/b-1/src/x.ts`);
  for (const arg of [`${linkRepo}/src/x.ts`, `${realRepo}/src/x.ts`]) hit(at(linkRepo, linkRepo, arg));
  for (const arg of [`${linkRepo}/src/x.ts`, `${realRepo}/src/x.ts`]) hit(at(realRepo, realRepo, arg));
});

test('recent --file: same tail under a different repo is not matched', () => {
  const { bank, linkRepo, at } = linked();
  const other = mkrepo('other');
  pstub(bank, today(), `${other}/.worktrees/b-1/src/x.ts`);
  const r = at(linkRepo, linkRepo, 'src/x.ts');
  assert.equal(r.status, 0); assert.match(r.stdout, /no sessions touched this file/);
  assert.match(at(linkRepo, linkRepo, `${other}/src/x.ts`).stdout, /no sessions touched this file/);
});

test('recent --file: a relative path resolves against cwd (subdir, ../), header shows the repo-relative form; ~/ and absolute unchanged', () => {
  const bank = mkbank(), repo = mkrepo('cur');
  mkdirSync(join(repo, 'src/deep'), { recursive: true }); mkdirSync(join(repo, 'src/other'), { recursive: true });
  fileStub(bank, today(), `${repo}/src/deep/x.ts`);
  const hdr = /^recent --file src\/deep\/x\.ts \(cur; /m;
  for (const [cwd, arg] of [[join(repo, 'src/deep'), 'x.ts'], [join(repo, 'src/other'), '../deep/x.ts'], [repo, 'src/deep/x.ts'], [join(repo, 'src/other'), `${repo}/src/deep/x.ts`]]) {
    const r = run(bank, cwd, 'recent', '--file', arg);
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /modified {2}ship the thing/, `${cwd} ${arg}: ${r.stdout}`); assert.match(r.stdout, hdr);
  }
  const home = run(bank, join(repo, 'src/deep'), 'recent', '--file', '~/nowhere/x.ts');
  assert.equal(home.status, 0); assert.ok(home.stdout.startsWith(`recent --file ${homedir()}/nowhere/x.ts `), home.stdout); assert.match(home.stdout, /no sessions touched this file/);
});

test('recent: empty bank prints no sessions logged and recent --file prints no sessions touched this file, exit 0', () => {
  const bank = mkbank(), repo = mkrepo('rec-empty');
  const r1 = run(bank, repo, 'recent');
  assert.equal(r1.status, 0);
  assert.equal(r1.stderr, '');
  assert.match(r1.stdout, /^no sessions logged$/m);
  const r2 = run(bank, repo, 'recent', '--file', 'missing.mjs');
  assert.equal(r2.status, 0);
  assert.equal(r2.stderr, '');
  assert.match(r2.stdout, /^no sessions touched this file$/m);
});

test('recent --file: bot-home cwd resolves relative and worktree paths via first registered session project; checkout cwd unchanged', () => {
  const bank = mkbank(), repo = mkrepo('cur'), other = mkrepo('other'), home = tmp();
  const botCwd = join(home, '.orca', 'bots', 'Reviewer');
  mkdirSync(botCwd, { recursive: true });
  fileStub(bank, today(), `${repo}/.worktrees/gone-1107/docs/proposals/x.md`);
  addSessionProject('bot_rec_1', { name: 'cur', path: repo }, bank);
  const botRun = (/** @type {string[]} */ ...a) => spawnBank(a, {
    env: { ...process.env, MEMORY_BANK: bank, HOME: home, ORCA_TERMINAL_HANDLE: '', ORCA_AGENT_SESSION_ID: 'bot_rec_1' },
    cwd: botCwd,
  });

  const rel = botRun('recent', '--file', 'docs/proposals/x.md');
  assert.equal(rel.status, 0, rel.stderr);
  assert.match(rel.stdout, /^recent --file docs\/proposals\/x\.md \(cur; /m);
  assert.match(rel.stdout, /modified {2}ship the thing/);

  const wt = botRun('recent', '--file', `${repo}/.worktrees/gone-1107/docs/proposals/x.md`);
  assert.equal(wt.status, 0, wt.stderr);
  assert.match(wt.stdout, /^recent --file docs\/proposals\/x\.md \(cur; /m);
  assert.match(wt.stdout, /modified {2}ship the thing/);

  const activeWt = join(repo, '.worktrees', 'active-wt');
  g(repo, 'worktree', 'add', '-q', '-b', 'active-wt', activeWt);
  addSessionProject('bot_rec_wt', { name: 'cur', path: activeWt }, bank);
  const fromWtReg = spawnBank(['recent', '--file', 'docs/proposals/x.md'], {
    env: { ...process.env, MEMORY_BANK: bank, HOME: home, ORCA_TERMINAL_HANDLE: '', ORCA_AGENT_SESSION_ID: 'bot_rec_wt' },
    cwd: botCwd,
  });
  assert.equal(fromWtReg.status, 0, fromWtReg.stderr);
  assert.match(fromWtReg.stdout, /^recent --file docs\/proposals\/x\.md \(cur; /m);
  assert.match(fromWtReg.stdout, /modified {2}ship the thing/);

  const checkout = spawnBank(['recent', '--file', 'docs/proposals/x.md'], {
    env: { ...process.env, MEMORY_BANK: bank, HOME: home, ORCA_TERMINAL_HANDLE: '', ORCA_AGENT_SESSION_ID: 'bot_rec_1' },
    cwd: other,
  });
  assert.equal(checkout.status, 0, checkout.stderr);
  assert.match(checkout.stdout, /^recent --file docs\/proposals\/x\.md \(other; /m);
  assert.match(checkout.stdout, /no sessions touched this file/);
});
