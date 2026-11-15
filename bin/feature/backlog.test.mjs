import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, utimesSync, readdirSync, unlinkSync, realpathSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkput, g, run, mkrepo, mkEnv, BASE, runEnv } from '../testkit.mjs';
import { today as localToday } from '../infra/time.mjs';
import { itemRel, bdirRel, backlogOf } from '../entity/backlog.mjs';


const put = mkput(0); // put with no age: mtime = now (as in the old bank.test)

test('backlog add: needs a non-empty --intent, also with --id', () => {
  const bank = tmp(), repo = mkrepo('blint'), f = join(bank, 'work/blint/backlog/gate.md');
  for (const extra of [[], ['--intent', ''], ['--intent', '  '], ['--id', 'gate']]) {
    const r = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Gate', ...extra);
    assert.equal(r.status, 2); assert.match(r.stderr, /^bank: backlog add: missing --intent/); assert.equal(r.stderr.trim().split('\n').length, 1);
    assert.equal(existsSync(f), false);
  }
  const ok = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Gate', '--intent', 'gate rejects empty intent');
  assert.equal(ok.status, 0); assert.equal(ok.stdout.trim(), 'gate');
  assert.match(readFileSync(f, 'utf8'), /^Intent: gate rejects empty intent$/m);
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Other', '--id', 'fix-gate2', '--intent', 'x done').stdout.trim(), 'fix-gate2');
});

test('backlog done: prints one log reminder after the done line', () => {
  const bank = tmp(), repo = mkrepo('blrem');
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Rem', '--intent', 'x done').stdout.trim(), 'rem');
  const today = localToday();
  const dn = run(bank, repo, 'backlog', 'done', 'rem');
  const sameDay = localToday() === today; // local date rolled between calls: skip the second-call assertions (flake)
  assert.equal(dn.status, 0);
  const lines = dn.stdout.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^done rem -> done\//);
  assert.equal(lines[1], 'reminder: update the session log in place; run log-close <logfile> if the user says the session is finished');
  // failure path: item file is gone after done, so re-create it; same-day done again exits 2 with no reminder
  put(bank, 'work/blrem/backlog/rem.md', '# Rem\n');
  const dn2 = run(bank, repo, 'backlog', 'done', 'rem');
  if (sameDay && localToday() === today) {
    assert.equal(dn2.status, 2); assert.match(dn2.stderr, /already marked done/); assert.doesNotMatch(dn2.stdout, /reminder:/);
  }
});

test('backlog rename: moves item and claim, rejects bad or taken new id, other owner needs --force', () => {
  const bank = tmp(), repo = mkrepo('blren'), bd = join(bank, 'work/blren/backlog');
  put(bank, 'work/blren/backlog/old-topic.md', '# Old topic\nIntent: x done\nTodo:\n');
  put(bank, 'work/blren/backlog/feat-taken.md', '# Taken\n');
  for (const bad of ['../feat-x', 'feat-Upper', 'feat-taken']) {
    assert.equal(run(bank, repo, 'backlog', 'rename', 'old-topic', bad).status, 2, bad);
  }
  assert.equal(run(bank, repo, 'backlog', 'rename', 'missing', 'feat-x').status, 2);
  assert.equal(existsSync(join(bd, 'old-topic.md')), true);
  // claim by another branch: refused without --force, claim file moves with --force
  put(bank, 'work/blren/backlog/old-topic.claim', 'other-branch\n');
  const refused = run(bank, repo, 'backlog', 'rename', 'old-topic', 'feat-topic');
  assert.equal(refused.status, 1); assert.match(refused.stdout, /old-topic taken by other-branch/);
  assert.equal(existsSync(join(bd, 'feat-topic.md')), false);
  const forced = run(bank, repo, 'backlog', 'rename', 'old-topic', 'feat-topic', '--force');
  assert.equal(forced.status, 0); assert.match(forced.stdout, /^renamed old-topic -> feat-topic \(other-branch\)/);
  assert.equal(existsSync(join(bd, 'old-topic.md')), false); assert.equal(existsSync(join(bd, 'old-topic.claim')), false);
  assert.equal(readFileSync(join(bd, 'feat-topic.claim'), 'utf8').trim(), 'other-branch');
  assert.match(readFileSync(join(bd, 'feat-topic.md'), 'utf8'), /^Intent: x done$/m);
  // unclaimed item: no claim file appears
  put(bank, 'work/blren/backlog/old-two.md', '# Two\n');
  assert.equal(run(bank, repo, 'backlog', 'rename', 'old-two', 'chore-two').status, 0);
  assert.equal(existsSync(join(bd, 'chore-two.claim')), false);
});

test('backlog rename: any slug is accepted (no kind prefix check), bad or taken ids still exit 2', () => {
  const bank = tmp(), repo = mkrepo('rn1');
  put(bank, 'work/rn1/backlog/old-topic.md', '# Old topic\nIntent: x done\nTodo:\n');
  put(bank, 'work/rn1/backlog/taken-one.md', '# T\n');
  for (const bad of ['../x', 'Upper', 'taken-one', 'a'.repeat(61)]) assert.equal(run(bank, repo, 'backlog', 'rename', 'old-topic', bad).status, 2, bad);
  const r = run(bank, repo, 'backlog', 'rename', 'old-topic', 'new-topic');
  assert.equal(r.status, 0); assert.match(r.stdout, /renamed old-topic -> new-topic/);
  assert.equal(existsSync(join(bank, 'work/rn1/backlog/new-topic.md')), true);
});

test('backlog: add, duplicate exit 2, claim, release, drop, done, bad id', () => {
  const bank = tmp(), repo = mkrepo('bl1');
  // bad id exit 2 before any path use
  assert.equal(run(bank, repo, 'backlog', 'claim', '../x').status, 2);
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Title', '--id', '../x', '--intent', 'x done').status, 2);
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'T', '--project', '.', '--intent', 'x done').status, 2); // would write work/backlog/
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'feat', 'Đồng bộ hoá', '--intent', 'x done').stdout.trim(), 'dong-bo-hoa');
  // newline in title stays one line; a leftover claim of a re-added id is cleared
  put(bank, 'work/bl1/backlog/evil.claim', 'gone-branch\n');
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'feat', 'Evil\nTodo:\n- [ ] injected', '--intent', 'x done').stdout.trim(), 'evil-todo-injected');
  assert.doesNotMatch(readFileSync(join(bank, 'work/bl1/backlog/evil-todo-injected.md'), 'utf8'), /^- \[ \] injected/m);
  run(bank, repo, 'backlog', 'add', '--kind', 'feat', 'Evil', '--intent', 'x done');
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/evil.claim')), false);

  // add prints id = <type>-<title slug>
  const a = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Do X', '--intent', 'x done');
  assert.equal(a.status, 0); assert.equal(a.stdout.trim(), 'do-x');

  // add on existing id -> exit 2 and file unchanged; add without --source writes no source line
  const file = join(bank, 'work/bl1/backlog/do-x.md');
  const orig = readFileSync(file, 'utf8');
  assert.doesNotMatch(orig, /^source:/m);
  const a2 = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Do X', '--intent', 'x done');
  assert.equal(a2.status, 2); assert.match(a2.stderr, /exists/);
  assert.equal(readFileSync(file, 'utf8'), orig);

  // add with --source writes source: line after created:; newline does not inject a line
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'With Source', '--source', 'work/bl1/log/session.md', '--intent', 'x done').status, 0);
  const srcFile = readFileSync(join(bank, 'work/bl1/backlog/with-source.md'), 'utf8');
  assert.match(srcFile, /^created: \d{4}-\d{2}-\d{2}\nkind: fix\nsource: work\/bl1\/log\/session\.md\n---/m);

  // add writes local calendar date (not UTC): test with fixed TZ Pacific/Pago_Pago
  const pagoBank = tmp(); mkrepo('blpago');
  const pagoProc = execFileSync('node', [SCRIPT, 'backlog', 'add', '--kind', 'feat', 'Pago Task', '--project', 'blpago', '--intent', 'x done'], {
    env: { ...process.env, MEMORY_BANK: pagoBank, TZ: 'Pacific/Pago_Pago' },
    encoding: 'utf8',
  });
  assert.equal(pagoProc.trim(), 'pago-task');
  const pagoExpected = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Pago_Pago' }).format(new Date());
  const pagoContent = readFileSync(join(pagoBank, 'work/blpago/backlog/pago-task.md'), 'utf8');
  assert.match(pagoContent, new RegExp(`^created: ${pagoExpected}$`, 'm'));
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Src Inject', '--source', 'work/bl1/log/session.md\ninjected: true', '--intent', 'x done').status, 0);
  const injFile = readFileSync(join(bank, 'work/bl1/backlog/src-inject.md'), 'utf8');
  assert.doesNotMatch(injFile, /^injected:/m);
  assert.match(injFile, /^source: work\/bl1\/log\/session\.md injected: true\n---/m);

  // claim exit 0, same-branch re-claim exit 0
  const wt = join(tmp(), 'wt'), wt2 = join(tmp(), 'wt2'), br = 'feat', bd = join(bank, 'work/bl1/backlog');
  g(repo, 'worktree', 'add', '-q', wt, '-b', br); g(repo, 'worktree', 'add', '-q', wt2, '-b', 'other');
  // main checkout refused: exit 1, hint, no claim, no tmp left; late claimant vs old-style main-branch claim; detached main too
  const mb = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  const rf = run(bank, repo, 'backlog', 'claim', 'do-x');
  assert.equal(rf.status, 1); assert.match(rf.stderr, /do-x.*worktree.*then claim do-x/);
  assert.equal(existsSync(join(bd, 'do-x.claim')), false);
  assert.deepEqual(readdirSync(bd).filter(n => n.startsWith('.tmp-')), []);
  put(bank, 'work/bl1/backlog/do-x.claim', mb + '\n');
  assert.equal(run(bank, repo, 'backlog', 'claim', 'do-x').status, 1);
  unlinkSync(join(bd, 'do-x.claim'));
  const dm = mkrepo('dm'); g(dm, 'checkout', '-q', '--detach');
  assert.equal(run(bank, dm, 'backlog', 'claim', 'do-x', '--project', 'bl1').status, 1);
  assert.equal(run(bank, wt, 'backlog', 'claim', 'do-x').status, 0);
  assert.equal(run(bank, wt, 'backlog', 'claim', 'do-x').status, 0);

  // LATE claimant from another branch (after claim exists) exit 1 with owner
  const late = run(bank, wt2, 'backlog', 'claim', 'do-x');
  assert.equal(late.status, 1); assert.match(late.stdout, new RegExp(`do-x taken by ${br}`));

  // release/drop/done of another branch's claim: refused without --force
  assert.equal(run(bank, wt2, 'backlog', 'release', 'do-x').status, 1);
  assert.equal(run(bank, wt2, 'backlog', 'drop', 'do-x').status, 1);
  assert.equal(run(bank, wt2, 'backlog', 'done', 'do-x').status, 1);
  const dr = run(bank, wt2, 'backlog', 'release', 'do-x', '--force');
  assert.equal(dr.status, 0); assert.match(dr.stdout, /released do-x/);
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.claim')), false);
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.md')), true);
  // drop deletes item and claim; guard applies
  run(bank, wt, 'backlog', 'claim', 'do-x');
  assert.equal(run(bank, wt2, 'backlog', 'drop', 'do-x').status, 1);
  const dd = run(bank, wt, 'backlog', 'drop', 'do-x');
  assert.equal(dd.status, 0); assert.match(dd.stdout, /dropped do-x/);
  for (const f of ['backlog/do-x.md', 'backlog/do-x.claim']) assert.equal(existsSync(join(bank, 'work/bl1', f)), false);
  put(bank, 'work/bl1/backlog/do-x.md', '# do x\n');

  // done moves to dated file and removes claim
  run(bank, wt, 'backlog', 'claim', 'do-x');
  const today = localToday();
  const dn = run(bank, wt, 'backlog', 'done', 'do-x');
  const sameDay = localToday() === today; // local date rolled between calls: skip date-dependent assertions (flake)
  assert.equal(dn.status, 0); if (sameDay) assert.match(dn.stdout, new RegExp(`done do-x -> done/do-x-${today}\\.md`));
  assert.equal(existsSync(join(bank, 'work/bl1/backlog/do-x.claim')), false);
  if (sameDay) assert.equal(existsSync(join(bank, 'work/bl1/backlog/done', `do-x-${today}.md`)), true);

  // slash-branch claim: --force done succeeds
  run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Sl', '--intent', 'x done'); put(bank, 'work/bl1/backlog/sl.claim', 'feat/x');
  assert.equal(run(bank, repo, 'backlog', 'done', 'sl', '--force').status, 0);

  // done again same day same id -> exit 2 no overwrite
  put(bank, 'work/bl1/backlog/do-x.md', 're-created\n');
  const dn2 = run(bank, wt, 'backlog', 'done', 'do-x');
  if (sameDay && localToday() === today) { assert.equal(dn2.status, 2); assert.match(dn2.stderr, /already marked done/); } // same local date for both calls, else the target name differs
});

test('backlog clean: removed verb exits 2 with usage; item and claim files untouched', () => {
  const bank = tmp(), repo = mkrepo('blgone');
  put(bank, 'work/blgone/backlog/keep-item.md', '# Keep Item\n');
  put(bank, 'work/blgone/backlog/keep-item.claim', 'br-keep\n');
  const before = readdirSync(join(bank, 'work/blgone/backlog')).sort();
  for (const args of [['clean'], ['clean', '--apply']]) {
    const r = run(bank, repo, 'backlog', ...args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage: bank backlog <list\|add\|claim\|done\|release\|rename\|drop\|sync>/);
    assert.equal(r.stdout, '');
  }
  assert.deepEqual(readdirSync(join(bank, 'work/blgone/backlog')).sort(), before);
  assert.equal(readFileSync(join(bank, 'work/blgone/backlog/keep-item.claim'), 'utf8'), 'br-keep\n');
  assert.equal(readFileSync(join(bank, 'work/blgone/backlog/keep-item.md'), 'utf8'), '# Keep Item\n');
});

test('backlog claim: link file has branch, checkout and linked lines; a one-line legacy link still resolves', () => {
  const bank = tmp(), repo = mkrepo('lk1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-lk');
  put(bank, 'work/lk1/backlog/the-item.md', '# The item\nIntent: x done\nTodo:\n');
  assert.equal(run(bank, wt, 'backlog', 'claim', 'the-item', '--project', 'lk1').status, 0);
  const [l1, l2, l3] = readFileSync(join(bank, 'work/lk1/backlog/the-item.claim'), 'utf8').split('\n');
  assert.equal(l1, 'feat-lk');
  assert.equal(l2, `checkout: ${realpathSync(join(repo, '.git'))}`);
  assert.match(l3, /^linked: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
  assert.match(run(bank, wt, 'backlog', 'list', '--project', 'lk1').stdout, /the-item.*\[in worktree: [^\]]+\] feat-lk/);
  assert.match(run(bank, wt, 'backlog', 'claim', 'the-item', '--project', 'lk1').stdout, /claimed the-item by feat-lk/);
  put(bank, 'work/lk1/backlog/old-item.md', '# Old\nIntent: x done\nTodo:\n');
  put(bank, 'work/lk1/backlog/old-item.claim', 'feat-old\n'); // written by the old code
  assert.match(run(bank, wt, 'backlog', 'list', '--project', 'lk1').stdout, /old-item.*\[idle: checkout missing\] feat-old/);
  assert.match(run(bank, wt, 'backlog', 'claim', 'old-item', '--project', 'lk1').stdout, /old-item taken by feat-old/);
});

test('backlog claim: detached HEAD and non-git cwd are refused, no link written', () => {
  const bank = tmp(), repo = mkrepo('lk2'), dwt = join(tmp(), 'dwt');
  g(repo, 'worktree', 'add', '-q', '--detach', dwt);
  put(bank, 'work/lk2/backlog/the-item.md', '# T\nIntent: x done\nTodo:\n');
  const r = run(bank, dwt, 'backlog', 'claim', 'the-item', '--project', 'lk2');
  assert.equal(r.status, 1); assert.match(r.stderr, /detached HEAD/);
  assert.equal(existsSync(join(bank, 'work/lk2/backlog/the-item.claim')), false);
  assert.equal(run(bank, tmp(), 'backlog', 'claim', 'the-item', '--project', 'lk2').status, 1);
});

test('context works: a detached-HEAD worktree does not mark an unclaimed item as claimed by this branch', () => {
  const bank = tmp(), repo = mkrepo('lk3'), dwt = join(tmp(), 'dwt');
  g(repo, 'worktree', 'add', '-q', '--detach', dwt);
  put(bank, 'work/lk3/backlog/free-item.md', '# F\nIntent: x done\nTodo:\n');
  const r = run(bank, dwt, 'context', 'works', '--project', 'lk3');
  assert.doesNotMatch(r.stdout, /Claimed by this branch/);
});

test('backlog: concurrent claimants, context output, sort, tags, cap, unavailable', () => {
  const bank = tmp(), repo = mkrepo('bl2');

  // concurrent claimants: 8 processes started at once (one shell, `&` + wait), each in its own linked worktree on branch feat-r0..feat-r7
  put(bank, 'work/bl2/backlog/race-item.md', '# Race\n');
  const cwds = Array.from({ length: 8 }, (_, i) => { const wt = join(tmp(), 'wt'); g(repo, 'worktree', 'add', '-q', wt, '-b', `feat-r${i}`); return wt; });
  const outs = tmp();
  const sh = cwds.map((cwd, i) => `(cd '${cwd}' && node '${SCRIPT}' backlog claim race-item --project bl2 > '${outs}/out${i}' 2>&1; echo $? > '${outs}/rc${i}') &`).join(' ') + ' wait';
  execFileSync('sh', ['-c', sh], { env: { ...process.env, MEMORY_BANK: bank } });
  const procs = cwds.map((_, i) => ({ status: Number(readFileSync(join(outs, `rc${i}`), 'utf8')), stdout: readFileSync(join(outs, `out${i}`), 'utf8') }));
  assert.equal(procs.filter(p => p.status === 0).length, 1);
  const lost = procs.filter(p => p.status === 1);
  assert.equal(lost.length, 7);
  for (const l of lost) assert.match(l.stdout, /race-item taken by feat-r/);
  // late claimant after a claim exists (per rule race-test-late-claimant)
  const lateWt = join(tmp(), 'wt'); g(repo, 'worktree', 'add', '-q', lateWt, '-b', 'feat-late');
  const late = run(bank, lateWt, 'backlog', 'claim', 'race-item', '--project', 'bl2');
  assert.equal(late.status, 1);
  assert.match(late.stdout, /race-item taken by feat-r/);

  // unreadable backlog dir -> backlog: unavailable, exit 0
  const unbank = tmp(), unrepo = mkrepo('unreadable');
  put(unbank, 'work/unreadable/backlog/item.md', '# Item\n');
  execFileSync('chmod', ['000', join(unbank, 'work/unreadable/backlog')]);
  const rUn = run(unbank, unrepo, 'context', 'works');
  execFileSync('chmod', ['755', join(unbank, 'work/unreadable/backlog')]);
  assert.equal(rUn.status, 0); assert.match(rUn.stdout, /backlog: unavailable/);

  // context: own claimed item trimmed, others sorted taken-first then id with tags
  const br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/bl2/backlog/own-task.md', '# Own Task\nIntent: finish it\nTodo:\n- [ ] do step 1\n');
  put(bank, 'work/bl2/backlog/own-task.claim', `${br}\n`);
  put(bank, 'work/bl2/backlog/taken-item.md', '# Taken Item\n');
  put(bank, 'work/bl2/backlog/taken-item.claim', 'feat/other\n');
  put(bank, 'work/bl2/backlog/blocked-item.md', '# Blocked Item\nTodo:\n- [ ] wait for user (blocked: user)\n');
  put(bank, 'work/bl2/backlog/parked-item.md', '# Parked Item\nTodo:\n- [ ] run deploy when CI is green\n');
  put(bank, 'work/bl2/backlog/open-item.md', '# Open Item\n');

  const ctx = run(bank, repo, 'context', 'works').stdout;
  assert.match(ctx, /Claimed by this branch: work\/bl2\/backlog\/own-task\.md\n# Own Task\nIntent: finish it\n- \[ \] do step 1\nNotes: read ## Notes in work\/bl2\/backlog\/own-task\.md when you need the last handoff\./);
  assert.match(ctx, /\[idle: checkout missing\] feat\/other/);
  assert.match(ctx, /\[blocked\]/);
  assert.match(ctx, /\[parked: when CI is green\]/);

  // sort check: taken-item (taken) before blocked-item and open-item (open, by id)
  const posTaken = ctx.indexOf('- taken-item');
  const posBlocked = ctx.indexOf('- blocked-item');
  const posOpen = ctx.indexOf('- open-item');
  assert.ok(posTaken >= 0 && posBlocked >= 0 && posOpen >= 0);
  assert.ok(posTaken < posBlocked, 'taken item before open items');
  assert.ok(posBlocked < posOpen, 'open items ordered by id');

  // cap: 35 items -> 30 lines + …5 more
  const capBank = tmp(), capRepo = mkrepo('blcap');
  for (let i = 0; i < 35; i++) put(capBank, `work/blcap/backlog/item-${String(i).padStart(2, '0')}.md`, `# Item ${i}\n`);
  const capCtx = run(capBank, capRepo, 'context', 'works').stdout;
  assert.match(capCtx, /…5 more \(backlog list\)/);
  const capLines = capCtx.split('\n').filter(l => l.startsWith('- item-'));
  assert.equal(capLines.length, 30);
});

test('context: claimed item filters out [x] lines', () => {
  const bank = tmp(), repo = mkrepo('blfilter');
  const br = g(repo, 'symbolic-ref', '--short', 'HEAD').trim();
  put(bank, 'work/blfilter/backlog/task.md', '# Task\nTodo:\n- [x] done thing\n- [ ] next\n');
  put(bank, 'work/blfilter/backlog/task.claim', `${br}\n`);
  const ctx = run(bank, repo, 'context', 'works').stdout;
  assert.match(ctx, /next/);
  assert.doesNotMatch(ctx, /done thing/);
});

test('backlog list: long title clipped, status tags whole; missing title says why', () => {
  const bank = tmp(), repo = mkrepo('bl9');
  put(bank, 'work/bl9/backlog/long-one.md', `# ${'long title '.repeat(20)}\n\nTodo:\n- [ ] x (blocked: y)\n`);
  put(bank, 'work/bl9/backlog/long-one.claim', 'some-branch-name\n');
  put(bank, 'work/bl9/backlog/pk.md', `# ${'park title '.repeat(20)}\n\nTodo:\n- [ ] x when the trigger fires soon\n`);
  const out = run(bank, repo, 'backlog', 'list').stdout.trim().split('\n');
  assert.ok(out.every(l => l.length <= 110), out.join('\n'));
  assert.ok(out.some(l => l.endsWith('[idle: checkout missing] [blocked] some-branch-name')), out.join('\n'));
  assert.ok(out.some(l => l.endsWith('[parked: when the trigger fires soon]')), out.join('\n'));
  for (const a of [['add'], ['add', '--weird']]) {
    const r = run(bank, repo, 'backlog', ...a);
    assert.equal(r.status, 2); assert.match(r.stderr, /missing <id\|title>/);
  }
});

test('backlog list: parent and blocked reason print under the item', () => {
  const bank = tmp(), repo = mkrepo('bl12');
  put(bank, 'work/bl12/backlog/par.md', '# Par\n');
  put(bank, 'work/bl12/backlog/kid.md', '# Kid\nIntent: x\nParent: par\nTodo:\n- [ ] wait (blocked: user picks)\n');
  put(bank, 'work/bl12/backlog/orphan.md', '# Orphan\nIntent: x\nParent: gone\nTodo:\n- [ ] a\n');
  const out = run(bank, repo, 'backlog', 'list').stdout.split('\n');
  const at = id => out.findIndex(l => l.startsWith(`- ${id}`));
  assert.equal(out[at('kid') + 1], '    parent: par (open)');
  assert.equal(out[at('kid') + 2], '    blocked by: user picks');
  assert.equal(out[at('orphan') + 1], '    parent: gone (closed)');
  assert.ok(!out[at('par') + 1].startsWith('    '), 'no sub-line without parent or blocked');
});

test('backlog: legacy prio line ignored by list and sort (taken first, then id)', () => {
  const bank = tmp(), repo = mkrepo('bl10');
  put(bank, 'work/bl10/backlog/zeta.md', '---\nprio: 1\n---\n# Zeta\n');
  put(bank, 'work/bl10/backlog/alpha.md', '---\nprio: 3\n---\n# Alpha\n');
  put(bank, 'work/bl10/backlog/mid.md', '---\nprio: 1\n---\n# Mid\n');
  put(bank, 'work/bl10/backlog/mid.claim', 'feat/x\n');
  const out = run(bank, repo, 'backlog', 'list').stdout.trim().split('\n');
  assert.deepEqual(out, ['- mid [idle: checkout missing] feat/x', '- alpha', '- zeta']);
});

test('backlog add: frontmatter has no prio line', () => {
  const bank = tmp(), repo = mkrepo('bl11');
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'No Prio', '--intent', 'x done').status, 0);
  const txt = readFileSync(join(bank, 'work/bl11/backlog/no-prio.md'), 'utf8');
  assert.doesNotMatch(txt, /prio/);
  assert.match(txt, /^---\ncreated: \d{4}-\d{2}-\d{2}\nkind: (fix|feat|chore)\n---\n# No Prio\n/);
});

test('backlog add: --intent writes Intent line', () => {
  const bank = tmp(), repo = mkrepo('bl12');
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'feat', 'With Intent', '--intent', 'ship the feature').status, 0);
  const txt = readFileSync(join(bank, 'work/bl12/backlog/with-intent.md'), 'utf8');
  assert.match(txt, /^created: \d{4}-\d{2}-\d{2}\nkind: (fix|feat|chore)\n---\n# With Intent\nIntent: ship the feature\nTodo:\n$/m);
});

test('backlog add: --intent newline does not inject a line', () => {
  const bank = tmp(), repo = mkrepo('bl13');
  assert.equal(run(bank, repo, 'backlog', 'add', '--kind', 'chore', 'Intent Inject', '--intent', 'first line\nTodo:\n- [ ] injected').status, 0);
  const txt = readFileSync(join(bank, 'work/bl13/backlog/intent-inject.md'), 'utf8');
  assert.doesNotMatch(txt, /^- \[ \] injected/m);
  assert.match(txt, /^created: \d{4}-\d{2}-\d{2}\nkind: (fix|feat|chore)\n---\n# Intent Inject\nIntent: first line Todo: - \[ \] injected\nTodo:\n$/m);
});

test('backlog add: title required, <=5 word title, --id override', () => {
  const bank = tmp(), repo = mkrepo('bl14');
  // kind without a title -> exit 2
  const noTitle = run(bank, repo, 'backlog', 'add', '--kind', 'fix');
  assert.equal(noTitle.status, 2); assert.match(noTitle.stderr, /missing <id\|title>/);
  // 6-word title -> exit 2 with the too-long message
  const long = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'One Two Three Four Five Six');
  assert.equal(long.status, 2); assert.match(long.stderr, /title too long: <=5 words; put the sentence in --intent/);
  // id = <slug>
  const a = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Do X', '--intent', 'x done');
  assert.equal(a.status, 0); assert.equal(a.stdout.trim(), 'do-x');
  // --id override still wins
  const b = run(bank, repo, 'backlog', 'add', '--kind', 'feat', 'Override Me', '--id', 'custom-id', '--intent', 'x done');
  assert.equal(b.status, 0); assert.equal(b.stdout.trim(), 'custom-id');
  assert.equal(existsSync(join(bank, 'work/bl14/backlog/custom-id.md')), true);
});

test('backlog add: --id over 60 chars exits 2 and writes no file; 60 chars works', () => {
  const bank = tmp(), repo = mkrepo('bl15');
  const long = 'a'.repeat(61);
  const r = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Long', '--id', long);
  assert.equal(r.status, 2); assert.match(r.stderr, /bad id/);
  assert.equal(existsSync(join(bank, `work/bl15/backlog/${long}.md`)), false);
  const ok = 'b'.repeat(60);
  const k = run(bank, repo, 'backlog', 'add', '--kind', 'fix', 'Ok', '--id', ok, '--intent', 'x done');
  assert.equal(k.status, 0); assert.equal(k.stdout.trim(), ok);
});

test('backlog add: long title default id fits 60 chars, no trailing dash', () => {
  const bank = tmp(), repo = mkrepo('bl16');
  const r = run(bank, repo, 'backlog', 'add', '--kind', 'feat', 'internationalization infrastructure modernization experimentation observability', '--intent', 'x done');
  assert.equal(r.status, 0, r.stderr);
  const id = r.stdout.trim();
  assert.ok(id.length <= 60, id); assert.match(id, /^internationalization-infrastructure-.*[a-z0-9]$/);
  assert.equal(existsSync(join(bank, `work/bl16/backlog/${id}.md`)), true);
});

test('backlog: lookup of an existing item with a 70-char id still resolves (length is not checked)', () => {
  const bank = tmp(), repo = mkrepo('bl17');
  const id = 'c'.repeat(70);
  put(bank, `work/bl17/backlog/${id}.md`, '# long\n');
  const r = run(bank, repo, 'backlog', 'drop', id);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^dropped c{70}/);
  assert.equal(existsSync(join(bank, `work/bl17/backlog/${id}.md`)), false);
});


test('backlog layout: paths, open, done, claimedBy, backlogOf', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/a.md', '# a\n'); put(bank, 'work/p/backlog/a.claim', 'feat-a\n');
  put(bank, 'work/p/backlog/b.claim', 'feat-b\n'); // leftover claim, no open b.md
  put(bank, 'work/p/backlog/done/c-2026-10-01.md', 'closed\n'); put(bank, 'work/p/backlog/done/d.md', 'undated\n');
  const href = new URL('../entity/backlog.mjs', import.meta.url).href;
  const q = expr => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as b from ${JSON.stringify(href)}; console.log(JSON.stringify(${expr}))`], {
      cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return JSON.parse(r.stdout.trim());
  };
  assert.equal(q(`b.itemPath('p','a')`), join(bank, 'work/p/backlog/a.md'));
  assert.equal(q(`b.claimPath('p','a')`), join(bank, 'work/p/backlog/a.claim'));
  assert.deepEqual(q(`[b.isOpen('p','a'), b.isOpen('p','c'), b.isOpen('q','a')]`), [true, false, false]);
  assert.deepEqual(q(`(d => [d('c'), d('a'), d('d'), d('c-2026')])(b.doneChecker('p'))`), [true, false, false, false]);
  assert.equal(q(`b.doneChecker('none')('c')`), false);
  assert.deepEqual(q(`[...b.closedTargets('p', [{ target: 'c' }, { target: 'a' }, { target: 'ghost' }, { target: 'd' }])]`), ['c']);
  assert.deepEqual(q(`[...b.closedTargets('none', [{ target: 'c' }])]`), []);
  assert.deepEqual(q(`[b.claimedBy('p','feat-a'), b.claimedBy('p','feat-b'), b.claimedBy('p','x'), b.claimedBy('none','feat-a')]`), ['a', '', '', '']);
  // pure, BANK-independent
  assert.equal(itemRel('p', 'a'), 'work/p/backlog/a.md');
  assert.equal(bdirRel('p'), 'work/p/backlog/');
  assert.deepEqual(backlogOf('work/p/backlog/a.md'), { proj: 'p', done: false });
  assert.deepEqual(backlogOf('work/p/backlog/done/c-2026-10-01.md'), { proj: 'p', done: true });
  assert.equal(backlogOf('work/p/log/x.md'), null);
  assert.equal(backlogOf('knowledge/p/backlog/x.md'), null);
});

test('backlog add: --kind required, frontmatter kind, id is the plain slug, --parent writes Parent:', () => {
  const bank = tmp(), repo = mkrepo('ak1');
  const noKind = run(bank, repo, 'backlog', 'add', 'Do X', '--intent', 'x done');
  assert.equal(noKind.status, 2);
  assert.match(noKind.stderr, /--kind <fix\|feat\|chore\|decision>/);
  assert.equal(run(bank, repo, 'backlog', 'add', 'Do X', '--kind', 'discuss', '--intent', 'x done').status, 2); // old type is not a kind
  assert.equal(run(bank, repo, 'backlog', 'add', 'Do X', '--kind', 'spec', '--intent', 'x done').status, 2);
  assert.equal(run(bank, repo, 'backlog', 'add', 'Do X', '--kind', '', '--intent', 'x done').status, 2); // empty value
  assert.equal(run(bank, repo, 'backlog', 'add', 'Do X', '--intent', 'x done', '--kind').status, 2); // no value
  const ok = run(bank, repo, 'backlog', 'add', 'Do X', '--kind', 'decision', '--intent', 'x done');
  assert.equal(ok.status, 0); assert.equal(ok.stdout.trim(), 'do-x');
  const t = readFileSync(join(bank, 'work/ak1/backlog/do-x.md'), 'utf8');
  assert.match(t, /^---\ncreated: \d{4}-\d\d-\d\d\nkind: decision\n---\n# Do X\nIntent: x done\nTodo:\n$/);
  const child = run(bank, repo, 'backlog', 'add', 'Child Y', '--kind', 'feat', '--parent', 'do-x', '--intent', 'y done');
  assert.equal(child.status, 0, child.stderr);
  assert.match(readFileSync(join(bank, 'work/ak1/backlog/child-y.md'), 'utf8'), /^# Child Y\nIntent: y done\nParent: do-x\nTodo:\n/m);
  assert.equal(run(bank, repo, 'backlog', 'add', 'Z', '--kind', 'fix', '--parent', 'nope', '--intent', 'z done').status, 2);
  assert.equal(existsSync(join(bank, 'work/ak1/backlog/z.md')), false);
  // a done item is a valid parent
  put(bank, 'work/ak1/backlog/done/old-parent-2026-01-01.md', '# Old\nIntent: x done\n');
  assert.equal(run(bank, repo, 'backlog', 'add', 'Kid', '--kind', 'chore', '--parent', 'old-parent', '--intent', 'k done').status, 0);
});
test('backlog add: a title starting with a kind word keeps it in the slug', () => {
  const bank = tmp(), repo = mkrepo('ak2');
  assert.equal(run(bank, repo, 'backlog', 'add', 'fix the thing', '--kind', 'fix', '--intent', 'x done').stdout.trim(), 'fix-the-thing');
});

test('backlog done --evidence: writes the Done: line, with the branch when linked', () => {
  const bank = tmp(), repo = mkrepo('de1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-de');
  put(bank, 'work/de1/backlog/linked-one.md', '# L\nIntent: x done\nTodo:\n');
  put(bank, 'work/de1/backlog/free-one.md', '# F\nIntent: x done\nTodo:\n');
  assert.equal(run(bank, wt, 'backlog', 'claim', 'linked-one', '--project', 'de1').status, 0);
  assert.equal(run(bank, wt, 'backlog', 'done', 'linked-one', '--evidence', 'docs/x.md', '--project', 'de1').status, 0);
  assert.equal(run(bank, repo, 'backlog', 'done', 'free-one', '--evidence', 'docs/y.md', '--project', 'de1').status, 0);
  const dir = join(bank, 'work/de1/backlog/done'), rd = p => readFileSync(join(dir, readdirSync(dir).find(n => n.startsWith(p))), 'utf8');
  assert.match(rd('linked-one-'), /^Done: docs\/x\.md, branch feat-de$/m);
  assert.match(rd('free-one-'), /^Done: docs\/y\.md$/m);
});
test('backlog done without --evidence moves the item and writes a Done: line', () => {
  const bank = tmp(), repo = mkrepo('de2');
  put(bank, 'work/de2/backlog/plain.md', '# P\nIntent: x done\nTodo:\n');
  assert.equal(run(bank, repo, 'backlog', 'done', 'plain', '--project', 'de2').status, 0);
  const dir = join(bank, 'work/de2/backlog/done');
  assert.match(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'), /^Done: closed by hand$/m);
});
test('backlog rename: children Parent: lines and (backlog <id>) log tags follow the new id', () => {
  const bank = tmp(), repo = mkrepo('rr');
  put(bank, 'work/rr/backlog/old-par.md', '# P\nIntent: x\nTodo:\n');
  put(bank, 'work/rr/backlog/kid.md', '# K\nIntent: y\nParent: old-par\nTodo:\n- [ ] Parent: old-par stays\n');
  put(bank, 'work/rr/backlog/done/kid2-2026-11-01.md', '# K2\nIntent: z\nParent: old-par\nTodo:\nDone: PR 1 merged 2026-11-01, branch b\n');
  put(bank, 'work/rr/log/2026-11-14-1000-s.md', '# L\nOpen:\n- thing (backlog old-par)\n- other (backlog old-parent)\n');
  assert.equal(run(bank, repo, 'backlog', 'rename', 'old-par', 'new-par').status, 0);
  const rd = p => readFileSync(join(bank, 'work/rr', p), 'utf8');
  assert.match(rd('backlog/kid.md'), /^Parent: new-par$/m);
  assert.match(rd('backlog/kid.md'), /- \[ \] Parent: old-par stays/);
  assert.match(rd('backlog/done/kid2-2026-11-01.md'), /^Parent: new-par$/m);
  assert.match(rd('log/2026-11-14-1000-s.md'), /\(backlog new-par\)/);
  assert.match(rd('log/2026-11-14-1000-s.md'), /\(backlog old-parent\)/);
});
test('backlog rename: archived logs and stub item: lines follow the new id, exact id only, mtimes kept', () => {
  const bank = tmp(), repo = mkrepo('ra');
  put(bank, 'work/ra/backlog/old-par.md', '# P\nIntent: x\nTodo:\n');
  const files = {
    'log/2026-11-14-1000-s.md': '# L\n- a (backlog old-par)\n',
    'log/archive/2026-11-01-1000-s.md': '# A\n- b (backlog old-par)\n- c (backlog old-par-x)\n',
    'log/2026-11-14-1100-stub-aaaa0001.md': 'session: s1\nitem: old-par\nuser:\n',
    'log/2026-11-14-1200-stub-aaaa0002.md': 'session: s2\nitem: old-par-x\nuser:\n',
  };
  const old = new Date('2026-11-02T00:00:00Z');
  for (const [f, t] of Object.entries(files)) { put(bank, `work/ra/${f}`, t); utimesSync(join(bank, 'work/ra', f), old, old); }
  assert.equal(run(bank, repo, 'backlog', 'rename', 'old-par', 'new-par').status, 0);
  const rd = f => readFileSync(join(bank, 'work/ra', f), 'utf8');
  assert.match(rd('log/2026-11-14-1000-s.md'), /\(backlog new-par\)/);
  assert.match(rd('log/archive/2026-11-01-1000-s.md'), /\(backlog new-par\)/);
  assert.match(rd('log/archive/2026-11-01-1000-s.md'), /\(backlog old-par-x\)/);
  assert.match(rd('log/2026-11-14-1100-stub-aaaa0001.md'), /^item: new-par$/m);
  assert.match(rd('log/2026-11-14-1200-stub-aaaa0002.md'), /^item: old-par-x$/m);
  for (const f of Object.keys(files)) assert.equal(statSync(join(bank, 'work/ra', f)).mtimeMs, old.getTime(), f);
});
test('backlog done --evidence: odd paths pass through; missing value exits 2 and moves nothing; first --evidence wins', () => {
  const bank = tmp(), repo = mkrepo('de3');
  for (const id of ['sp', 'no', 'tw']) put(bank, `work/de3/backlog/${id}.md`, '# T\nIntent: x done\nTodo:\n');
  const dir = join(bank, 'work/de3/backlog/done'), rd = p => readFileSync(join(dir, readdirSync(dir).find(n => n.startsWith(p))), 'utf8');
  assert.equal(run(bank, repo, 'backlog', 'done', 'sp', '--evidence', 'my docs/a, b.md', '--project', 'de3').status, 0);
  assert.match(rd('sp-'), /^Done: my docs\/a, b\.md$/m);
  for (const argv of [['--evidence'], ['--evidence', '--force'], ['--evidence', '--docs/x.md']]) {
    const r = run(bank, repo, 'backlog', 'done', 'no', ...argv, '--project', 'de3');
    assert.equal(r.status, 2, argv.join(' '));
    assert.match(r.stderr, /bank: backlog done: --evidence needs a path/);
    assert.ok(existsSync(join(bank, 'work/de3/backlog/no.md')));
  }
  assert.equal(run(bank, repo, 'backlog', 'done', 'tw', '--evidence', 'one.md', '--evidence', 'two.md', '--project', 'de3').status, 0);
  assert.match(rd('tw-'), /^Done: one\.md$/m);
});

test('backlog drop and done leave work/<p>/handoff/ untouched', () => {
  const bank = tmp(), repo = mkrepo('hd1'), wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-hd');
  put(bank, 'work/hd1/backlog/a-one.md', '# A\nIntent: x done\nTodo:\n');
  put(bank, 'work/hd1/backlog/b-two.md', '# B\nIntent: x done\nHandoff: work/hd1/handoff/b.md\nTodo:\n');
  put(bank, 'work/hd1/handoff/feat-hd.md', 'h\n'); put(bank, 'work/hd1/handoff/b.md', 'h\n');
  assert.equal(run(bank, wt, 'backlog', 'claim', 'a-one', '--project', 'hd1').status, 0);
  const d = run(bank, wt, 'backlog', 'drop', 'a-one', '--project', 'hd1');
  assert.doesNotMatch(d.stdout, /handoff/);
  const dn = run(bank, wt, 'backlog', 'done', 'b-two', '--project', 'hd1');
  assert.doesNotMatch(dn.stdout, /handoff/);
  for (const f of ['feat-hd.md', 'b.md']) assert.equal(existsSync(join(bank, 'work/hd1/handoff', f)), true, f);
});

// Fake gh: prints $GH_PR for `pr`, else $GH_REPO; sleeps $GH_SLEEP seconds, then touches $GH_DONE; exits $GH_RC.
const fakeGh = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), ['#!/bin/sh', '[ -n "$GH_SLEEP" ] && sleep "$GH_SLEEP"', '[ -n "$GH_DONE" ] && : > "$GH_DONE"', 'if [ "$1" = pr ]; then printf "%s" "$GH_PR"; else printf "%s" "$GH_REPO"; fi', 'exit "${GH_RC:-0}"', ''].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const syncSetup = () => {
  const bank = tmp(), repo = mkrepo('r', 'main'), home = tmp(), bin = fakeGh();
  put(bank, 'work/p/backlog/a.md', '# a\n\nTodo:\n');
  put(bank, 'work/p/backlog/a.claim', `feat-s\ncheckout: ${realpathSync(join(repo, '.git'))}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  const env = extra => mkEnv(home, { MEMORY_BANK: bank, PATH: bin + ':' + BASE, GH_REPO: JSON.stringify({ defaultBranchRef: { name: 'main' } }), GH_PR: JSON.stringify([{ number: 7, state: 'MERGED', baseRefName: 'main', mergedAt: '2026-11-05T10:00:00Z' }]), ...extra });
  return { bank, home, env };
};

test('backlog sync: moves a landed item, prints the moved line, exit 0; list then shows no item', () => {
  const s = syncSetup(), r = runEnv(s.env(), 'backlog', 'sync', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^moved a: PR 7 merged 2026-11-05, 0 open Todo lines left$/m);
  assert.equal(readdirSync(join(s.bank, 'work/p/backlog/done')).some(f => /^a-.*\.md$/.test(f)), true);
  assert.equal(runEnv(s.env(), 'backlog', 'list', '--project', 'p').stdout.trim(), '');
});

test('backlog sync: exit 0 and no output when gh fails; item stays', () => {
  const s = syncSetup(), r = runEnv(s.env({ GH_RC: '1' }), 'backlog', 'sync', '--project', 'p');
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, '');
  assert.equal(existsSync(join(s.bank, 'work/p/backlog/a.md')), true);
});

test('backlog sync --bg returns before a slow gh finishes', () => {
  // The gh sleep is the only margin: --bg must return while gh still runs. Raise BANK_TEST_SLOW_GH_S on a very slow host.
  // The gh timeout outlives the sleep, so a sync that blocks on gh sees it finish and the marker exists.
  const sleepS = process.env.BANK_TEST_SLOW_GH_S ?? '5', s = syncSetup(), done = join(tmp(), 'gh-done');
  const r = runEnv(s.env({ GH_SLEEP: sleepS, GH_DONE: done, BANK_GH_TIMEOUT_MS: String(Number(sleepS) * 1000 + 30000) }), 'backlog', 'sync', '--bg', '--project', 'p');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(done), false, 'sync --bg waited for gh to finish');
});

test('backlog sync: no resolvable project exits 0 with one stderr line', () => {
  const s = syncSetup(), r = spawnSync('node', [SCRIPT, 'backlog', 'sync'], { env: s.env(), cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.match(r.stderr, /backlog sync: no project/);
});

test('backlog: usage line names sync', () => {
  const r = run(tmp(), tmp(), 'backlog');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /list\|add\|claim\|done\|release\|rename\|drop\|sync/);
});

test('backlog done: a kind fix item without Cause: or catchable: warns on stderr and still closes; with both it is silent', () => {
  const bank = tmp(), repo = mkrepo('cw1');
  put(bank, 'work/cw1/backlog/bad.md', '---\nkind: fix\n---\n# B\nIntent: x done\nTodo:\n');
  put(bank, 'work/cw1/backlog/good.md', '---\nkind: fix\n---\n# G\nIntent: x done\nCause: bin/a.mjs:3\ncatchable: no\nTodo:\n');
  put(bank, 'work/cw1/backlog/feat-one.md', '---\nkind: feat\n---\n# F\nIntent: x done\nTodo:\n');
  const bad = run(bank, repo, 'backlog', 'done', 'bad', '--project', 'cw1');
  assert.equal(bad.status, 0);
  assert.match(bad.stderr, /^warn: bad is kind fix and closes without Cause: and catchable: yes\|no$/m);
  assert.equal(existsSync(join(bank, 'work/cw1/backlog/bad.md')), false);
  for (const id of ['good', 'feat-one']) {
    const r = run(bank, repo, 'backlog', 'done', id, '--project', 'cw1');
    assert.equal(r.status, 0); assert.doesNotMatch(r.stderr, /warn:/, id);
  }
});
