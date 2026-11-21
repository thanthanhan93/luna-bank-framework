import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, mkrepo, g, put } from '../testkit.mjs';
import { ITEM_ID, okId, slug, byTaken, itemLine, itemRel, bdirRel, backlogOf, backlogItemOf, parentOf, doneLine, itemState, causeWarning } from './backlog.mjs';

test('okId / ITEM_ID: lowercase alnum start, then alnum or dash', () => {
  for (const id of ['a', 'do-x', '0-1', 'a--b', 'x9']) assert.equal(okId(id), true, id);
  for (const id of ['', '-a', 'A', 'a_b', 'a b', 'a.md', 'a/b', 'a\n']) assert.equal(okId(id), false, JSON.stringify(id));
  assert.equal(ITEM_ID, '[a-z0-9][a-z0-9-]*');
});

test('slug: ascii fold, đ, dashes, 60-char cut, trimmed dashes', () => {
  assert.equal(slug('Fix the Bug!'), 'fix-the-bug');
  assert.equal(slug('Đường dẫn Việt'), 'duong-dan-viet');
  assert.equal(slug('  --x--  '), 'x');
  assert.equal(slug('a'.repeat(70)), 'a'.repeat(60));
  assert.equal(slug('a'.repeat(59) + ' b'), 'a'.repeat(59)); // cut at 60 leaves a trailing dash, trimmed
});

test('itemRel / bdirRel: bank-relative with / separators', () => {
  assert.equal(itemRel('p', 'a'), 'work/p/backlog/a.md');
  assert.equal(bdirRel('p'), 'work/p/backlog/');
});

test('backlogOf: project and done flag from a bank-relative path', () => {
  assert.deepEqual(backlogOf('work/p/backlog/a.md'), { proj: 'p', done: false });
  assert.deepEqual(backlogOf('work/p/backlog/done/a-2026-10-01.md'), { proj: 'p', done: true });
  assert.equal(backlogOf('work/p/log/a.md'), null);
});

test('backlogItemOf: excludes README, non-item subfolders, and undated done files', () => {
  assert.deepEqual(backlogItemOf('work/p/backlog/a.md'), { proj: 'p', done: false });
  assert.deepEqual(backlogItemOf('work/p/backlog/done/a-2026-10-01.md'), { proj: 'p', done: true });
  assert.equal(backlogItemOf('work/p/backlog/README.md'), null);
  assert.equal(backlogItemOf('work/p/backlog/notes/extra.md'), null);
  assert.equal(backlogItemOf('work/p/backlog/done/README.md'), null);
  assert.equal(backlogItemOf('work/p/backlog/done/undated.md'), null);
  assert.equal(backlogItemOf('work/p/backlog/done/sub/a-2026-10-01.md'), null);
  assert.equal(backlogItemOf('work/p/log/a.md'), null);
});

test('itemLine: seam layout; kind, state, flags, branch and PR tokens', () => {
  const base = { id: 'do-x', title: 'do x', kind: '', state: 'open', reason: '', flags: [], owner: '', pr: null };
  assert.equal(itemLine(base), '- do-x');
  assert.equal(itemLine({ ...base, title: 'Do it differently' }), '- do-x: Do it differently');
  assert.equal(itemLine({ ...base, title: 'Do it', kind: 'fix' }), '- do-x: Do it [fix]');
  assert.equal(itemLine({ ...base, title: 'Export audit log events', id: 'export-audit', state: 'idle', reason: 'checkout missing', owner: 'feat-foreign' }),
    '- export-audit: Export audit log events [idle: checkout missing] feat-foreign');
  assert.equal(itemLine({ ...base, state: 'in review', owner: 'feat-a', pr: 7, flags: ['blocked', 'gh as of 3h00'] }), '- do-x [in review] [blocked] [gh as of 3h00] feat-a PR 7');
});
test('itemLine: very long title keeps the whole line near 110 chars', () => {
  const x = { id: 'do-x', title: 'long title '.repeat(30), kind: 'fix', state: 'in review', reason: '', flags: ['blocked'], owner: 'feat-a', pr: 7 };
  const l = itemLine(x);
  assert.ok(l.length <= 112, `${l.length}: ${l}`);
  assert.ok(l.endsWith('[fix] [in review] [blocked] feat-a PR 7'), l);
});
test('itemLine: a bare item without state, flags or kind prints no undefined', () => {
  assert.equal(itemLine({ id: 'do-x', title: 'Do it', owner: 'feat-a' }), '- do-x: Do it feat-a');
  assert.doesNotMatch(itemLine({ id: 'do-x', title: 'do x', owner: '' }), /undefined/);
});
test('byTaken: in review, in worktree, idle, open, then id', () => {
  const xs = [['a', 'open'], ['b', 'idle'], ['c', 'in worktree'], ['d', 'in review'], ['e', 'in review']].map(([id, state]) => ({ id, state }));
  assert.deepEqual(xs.sort(byTaken).map(x => x.id), ['d', 'e', 'c', 'b', 'a']);
  assert.deepEqual([{ id: 'b' }, { id: 'a', state: 'weird' }, { id: 'c', state: 'idle' }].sort(byTaken).map(x => x.id), ['c', 'a', 'b']);
});

test('items: parses title, todos, owner, blocked, parked, trigger; skips README, dirs and claims-only', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'work/p/backlog/a.md', '---\ncreated: 2026-01-01\n---\n# Item A\nTodo:\n- [ ] first\n- [x] done one\n- [ ] second\n');
  put(bank, 'work/p/backlog/a.claim', 'feat-a\n');
  put(bank, 'work/p/backlog/b.md', '# B\nTodo:\n- [ ] wait (blocked: review)\n');
  put(bank, 'work/p/backlog/c.md', '# C\nTodo:\n- [ ] later when ready\n');
  put(bank, 'work/p/backlog/d.md', 'no heading\n');
  put(bank, 'work/p/backlog/d.claim', '\n');
  put(bank, 'work/p/backlog/README.md', '# readme\n');
  put(bank, 'work/p/backlog/orphan.claim', 'feat-z\n');
  put(bank, 'work/p/backlog/done/e-2026-10-01.md', '# E\n');
  const href = new URL('./backlog.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { items } from ${JSON.stringify(href)}; console.log(JSON.stringify([items('p', { states: false }).map(({ body, kind, checkout, linked, ...x }) => x).sort((x, y) => x.id.localeCompare(y.id)), items('none')]))`], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const [list, none] = JSON.parse(r.stdout.trim());
  assert.deepEqual(none, []);
  assert.deepEqual(list, [
    { id: 'a', title: 'Item A', todos: ['first', 'second'], owner: 'feat-a', blocked: false, parked: false, trigger: '', intent: '', parent: null },
    { id: 'b', title: 'B', todos: ['wait (blocked: review)'], owner: '', blocked: true, parked: false, trigger: '', intent: '', parent: null },
    { id: 'c', title: 'C', todos: ['later when ready'], owner: '', blocked: false, parked: true, trigger: 'ready', intent: '', parent: null },
    { id: 'd', title: 'd', todos: [], owner: '?', blocked: false, parked: false, trigger: '', intent: '', parent: null },
  ]);
});

test('parentOf: reads the Parent: header line, null without it', () => {
  assert.equal(parentOf({ body: '# T\nIntent: x\nParent: big-item\nTodo:\n' }), 'big-item');
  assert.equal(parentOf({ body: '# T\nIntent: x\nTodo:\n- [ ] Parent: not-a-header\n' }), null);
  assert.equal(parentOf({ body: '# T\nSlice: old\n' }), null);
});

test('parentOf: trailing spaces, CRLF, empty body and a valueless Parent: line', () => {
  assert.equal(parentOf({ body: '# T\nParent: big-item   \nTodo:\n' }), 'big-item');
  assert.equal(parentOf({ body: '# T\r\nParent: big-item\r\nTodo:\r\n' }), 'big-item');
  assert.equal(parentOf({ body: '' }), null);
  assert.equal(parentOf({ body: '# T\nParent:\nTodo:\n' }), null);
  assert.equal(parentOf({ body: '# T\nParent:   \nTodo:\n' }), null);
});

test('doneLine: evidence, plus the branch when given', () => {
  assert.equal(doneLine('docs/x.md'), 'Done: docs/x.md');
  assert.equal(doneLine('docs/x.md', ''), 'Done: docs/x.md');
  assert.equal(doneLine('docs/x.md', 'feat-de'), 'Done: docs/x.md, branch feat-de');
});

test('itemState: precedence done > in review > in worktree > idle (reasons) > open; flags', () => {
  const it = { blocked: false, parked: false, trigger: '' };
  const link = { branch: 'feat-a', checkout: '/r/.git', linked: '2026-11-01T00:00:00.000Z' };
  const wt = [{ path: '/r', branch: 'main', main: true, commitMs: 0 }, { path: '/r/w', branch: 'feat-a', main: false, commitMs: Date.now() - 185 * 6e4 }];
  const open = { pr: 7, prState: 'OPEN', base: 'main', at: new Date().toISOString(), ghOk: true };
  assert.deepEqual(itemState({ ...it, done: true }, link, open, wt), { state: 'done', flags: [] });
  assert.equal(itemState(it, link, open, null).state, 'in review');
  assert.deepEqual(itemState(it, link, undefined, wt), { state: 'in worktree', reason: '3h05', flags: [] });
  const idle = (c, w = []) => itemState(it, link, c, w);
  assert.equal(idle(undefined, null).reason, 'checkout missing');
  assert.equal(itemState(it, { branch: 'feat-old', checkout: '', linked: '' }, undefined, null).reason, 'checkout missing');
  assert.equal(idle({ ...open, prState: 'CLOSED' }).reason, 'closed PR');
  assert.equal(idle({ pr: null, prState: null, base: 'develop', at: open.at, ghOk: true }).reason, 'PR into develop, not default');
  assert.equal(idle({ ...open, prState: 'MERGED' }).reason, 'landing PR merged before link time');
  assert.equal(idle(undefined).reason, 'worktree missing');
  assert.deepEqual(itemState(it, null, undefined, null), { state: 'open', flags: [] });
  assert.deepEqual(itemState(it, null, open, wt), { state: 'open', flags: [] }); // null link + OPEN cache entry: no link means open
  assert.deepEqual(itemState({ ...it, blocked: true, parked: true, trigger: 'ready' }, null, undefined, null).flags, ['blocked', 'parked: when ready']);
  const stale = { ...open, prState: 'OPEN', ghOk: false, at: new Date(Date.now() - 3 * 3600e3).toISOString() };
  assert.deepEqual(itemState(it, link, stale, wt).flags, ['gh as of 3h00']);
});

test('itemState: edge cases (no NaN age, commitMs 0, empty trigger, main entry on the branch)', () => {
  const it = { blocked: false, parked: false, trigger: '' };
  const link = { branch: 'feat-a', checkout: '/r/.git', linked: '' };
  const bad = { pr: 7, prState: 'OPEN', base: 'main', ghOk: false };
  assert.deepEqual(itemState(it, link, bad, null).flags, ['gh as of unknown']);
  assert.deepEqual(itemState(it, link, { ...bad, at: 'nope' }, null).flags, ['gh as of unknown']);
  const zero = itemState(it, link, undefined, [{ path: '/r/w', branch: 'feat-a', main: false, commitMs: 0 }]);
  assert.equal(zero.state, 'in worktree');
  assert.match(zero.reason, /^\d+d$/);
  assert.deepEqual(itemState({ ...it, parked: true }, null, undefined, null).flags, ['parked']);
  assert.equal(itemState(it, link, undefined, [{ path: '/r', branch: 'feat-a', main: true, commitMs: 1 }]).reason, 'worktree missing');
});

const evalIn = (bank, code) => JSON.parse(spawnSync('node', ['--input-type=module', '-e', "import {items, linkOf} from '" + new URL('./backlog.mjs', import.meta.url).href + "'; console.log(JSON.stringify(" + code + "))"], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('items: kind from frontmatter, link fields, derived state from cache and worktrees; legacy link is idle checkout missing', () => {
  const bank = tmp(), repo = mkrepo('it1'), wt = join(tmp(), 'wt'), cd = realpathSync(join(repo, '.git'));
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-it');
  put(bank, 'work/p/backlog/a.md', '---\nkind: feat\n---\n# A\nIntent: x done\nTodo:\n');
  put(bank, 'work/p/backlog/a.claim', `feat-it\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/p/backlog/b.md', '# B\nIntent: x done\nTodo:\n');
  put(bank, 'work/p/backlog/b.claim', 'feat-old\n');
  put(bank, 'work/p/backlog/c.md', '---\nkind: bogus\n---\n# C\nIntent: x done\nTodo:\n');
  const out = JSON.parse(spawnSync('node', ['--input-type=module', '-e', "import {items} from '" + new URL('./backlog.mjs', import.meta.url).href + "'; console.log(JSON.stringify(items('p')))"], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);
  const by = id => out.find(x => x.id === id);
  assert.equal(by('a').kind, 'feat'); assert.equal(by('a').state, 'in worktree'); assert.equal(by('a').checkout, cd);
  assert.equal(by('b').state, 'idle'); assert.equal(by('b').reason, 'checkout missing'); assert.equal(by('b').owner, 'feat-old');
  assert.equal(by('c').kind, ''); assert.equal(by('c').state, 'open'); assert.equal(by('c').pr, null);
});

test('items: states false skips cache and git reads (bogus checkout, no state field)', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/a.md', '---\nkind: fix\n---\n# A\nTodo:\n');
  put(bank, 'work/p/backlog/a.claim', 'br\ncheckout: /nonexistent/bogus\nlinked: t\n');
  const [a] = evalIn(bank, "items('p', { states: false })");
  assert.equal(a.kind, 'fix'); assert.equal(a.checkout, '/nonexistent/bogus'); assert.equal(a.owner, 'br');
  assert.equal('state' in a, false); assert.equal('pr' in a, false);
});

test('linkOf: null without link; legacy, CRLF, trailing spaces, empty line 1, branch-only', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/legacy.claim', 'old-br\n');
  put(bank, 'work/p/backlog/crlf.claim', 'br\r\ncheckout: /x/.git\r\nlinked: 2026-11-01T00:00:00.000Z\r\n');
  put(bank, 'work/p/backlog/sp.claim', '  br  \ncheckout: /x/.git   \nlinked: t  \n');
  put(bank, 'work/p/backlog/empty.claim', '\ncheckout: /y\n');
  put(bank, 'work/p/backlog/only.claim', 'br\n\n');
  const r = evalIn(bank, "['none','legacy','crlf','sp','empty','only'].map(i => linkOf('p', i))");
  assert.deepEqual(r, [
    null,
    { branch: 'old-br', checkout: '', linked: '' },
    { branch: 'br', checkout: '/x/.git', linked: '2026-11-01T00:00:00.000Z' },
    { branch: 'br', checkout: '/x/.git', linked: 't' },
    { branch: '?', checkout: '/y', linked: '' },
    { branch: 'br', checkout: '', linked: '' },
  ]);
});

test('itemState: a long parked trigger is clipped to 40 chars', () => {
  const it = { id: 'a', todos: [], blocked: false, parked: true, trigger: 'x'.repeat(100) };
  const flags = itemState(it, null, undefined, null).flags;
  assert.ok(flags[0].length <= 'parked: when '.length + 40, flags[0]);
  const l = itemLine({ id: 'a', title: 'a', state: 'open', flags, owner: '', pr: null });
  assert.ok(l.length <= 110, `${l.length}`);
});

test('items: a released item (no link) shows no PR from a stale cache entry', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'work/p/backlog/a.md', '# A\nTodo:\n- [ ] x\n');
  put(bank, '.cache/backlog-sync.json', JSON.stringify({ 'p/a': { pr: 7, prState: 'OPEN', base: 'main', at: '2026-11-08T10:00:00.000Z', ghOk: true } }));
  const href = new URL('./backlog.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { items } from ${JSON.stringify(href)}; const [x] = items('p'); console.log(JSON.stringify({ pr: x.pr, at: x.cachedAt }))`], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim()), { pr: null, at: '' });
});

const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const doneIn = (bank, args) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { doneItems } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; console.log(JSON.stringify(doneItems(...${JSON.stringify(args)})))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('doneItems: date from name, branch from the last Done line, open Todos, days window', () => {
  const bank = tmp(), put = mkput(0), today = localDate(new Date()), old = localDate(new Date(Date.now() - 5 * 864e5));
  put(bank, `work/p/backlog/done/a-${today}.md`, '# A\nDone: first\nTodo:\n- [ ] one\n- [x] two\n- [ ] three\nDone: PR 3 merged 2026-11-05, branch feat-a\n');
  put(bank, `work/p/backlog/done/b-${old}.md`, '# B\nDone: PR 4 merged 2026-11-01, branch feat-b\n');
  assert.deepEqual(doneIn(bank, ['p', 2]), [{ id: 'a', date: today, branch: 'feat-a', openTodos: ['one', 'three'] }]);
  const inf = JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { doneItems } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; console.log(JSON.stringify(doneItems('p', Infinity).map(x => x.id).sort()))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);
  assert.deepEqual(inf, ['a', 'b']);
});

test('doneItems: skips non-matching names, dashed ids, CRLF, Done line without branch, missing dir', () => {
  const bank = tmp(), put = mkput(0);
  assert.deepEqual(doneIn(bank, ['p', 99999]), []);
  put(bank, 'work/p/backlog/done/README.md', '# readme\n');
  put(bank, 'work/p/backlog/done/a-b.md', 'Done: x, branch zzz\n');
  put(bank, 'work/p/backlog/done/fix-1-a-2026-11-05.md', '# F\nDone: PR 1 merged 2026-11-05, branch feat-f\n');
  put(bank, 'work/p/backlog/done/crlf-2026-11-05.md', '# C\r\nDone: PR 2 merged 2026-11-05, branch feat-c\r\nTodo:\r\n- [ ] left\r\n');
  put(bank, 'work/p/backlog/done/nobr-2026-11-05.md', '# N\nDone: closed by hand\n');
  const r = doneIn(bank, ['p', 99999]).sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(r, [
    { id: 'crlf', date: '2026-11-05', branch: 'feat-c', openTodos: ['left'] },
    { id: 'fix-1-a', date: '2026-11-05', branch: 'feat-f', openTodos: [] },
    { id: 'nobr', date: '2026-11-05', branch: '', openTodos: [] },
  ]);
});

const parentsIn = (bank, proj = 'p') => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { doneParents } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; console.log(JSON.stringify(doneParents(${JSON.stringify(proj)})))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('doneParents: parent open, every child done, listed; one open child blocks', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'work/p/backlog/P.md'.replace('P', 'par'), '# P\n');
  put(bank, 'work/p/backlog/done/c1-2026-11-05.md', '# c1\nParent: par\nDone: x\n');
  put(bank, 'work/p/backlog/done/c2-2026-11-06.md', '# c2\nParent: par\nDone: y\n');
  assert.deepEqual(parentsIn(bank), ['par']);
  put(bank, 'work/p/backlog/c3.md', '# c3\nParent: par\nTodo:\n- [ ] a\n');
  assert.deepEqual(parentsIn(bank), []);
});

test('doneParents: a done parent, a parent without a file, and a missing done dir are not listed; sorted by id', () => {
  const bank = tmp(), put = mkput(0);
  assert.deepEqual(parentsIn(bank), []); // no backlog dir at all
  put(bank, 'work/p/backlog/zed.md', '# z\n');
  assert.deepEqual(parentsIn(bank), []); // open parent, no children, no done dir
  put(bank, 'work/p/backlog/done/a-2026-11-05.md', '# a\nParent: gone\n'); // no file for parent
  put(bank, 'work/p/backlog/done/b-2026-11-05.md', '# b\nParent: fin\n');
  put(bank, 'work/p/backlog/done/fin-2026-11-06.md', '# fin\n'); // parent itself done
  put(bank, 'work/p/backlog/done/z1-2026-11-05.md', '# z1\nParent: zed\n');
  put(bank, 'work/p/backlog/mid.md', '# m\n');
  put(bank, 'work/p/backlog/done/m1-2026-11-05.md', '# m1\nParent: mid\n');
  assert.deepEqual(parentsIn(bank), ['mid', 'zed']);
});

test('doneParents: child in an open file and a done copy counts as open; CRLF and trailing spaces resolve; bad done names skipped', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'work/p/backlog/par.md', '# P\n');
  put(bank, 'work/p/backlog/k.md', '# k\nParent: par\nTodo:\n- [ ] a\n');
  put(bank, 'work/p/backlog/done/k-2026-11-05.md', '# k\nParent: par\nDone: x\n');
  assert.deepEqual(parentsIn(bank), []);
  const b2 = tmp();
  put(b2, 'work/p/backlog/par.md', '# P\n');
  put(b2, 'work/p/backlog/done/c1-2026-11-05.md', '# c1\r\nParent: par\r\nDone: x\r\n');
  put(b2, 'work/p/backlog/done/c2-2026-11-05.md', '# c2\nParent: par   \nDone: x\n');
  put(b2, 'work/p/backlog/done/c3-notadate.md', '# c3\nParent: other\n');
  put(b2, 'work/p/backlog/other.md', '# o\n');
  assert.deepEqual(parentsIn(b2), ['par']);
});

test('doneChecker and doneItems share the done file name pattern', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'work/p/backlog/done/x-2026-11-05.md', '# x\n');
  put(bank, 'work/p/backlog/done/fix-1-a-2026-11-05.md', '# f\n');
  const run = code => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { doneChecker, doneItems } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; ${code}`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);
  assert.deepEqual(run("const c = doneChecker('p'); console.log(JSON.stringify(['x', 'fix-1-a', 'fix-1', 'y'].map(c)))"), [true, true, false, false]);
  assert.deepEqual(run("console.log(JSON.stringify(doneItems('p', Infinity).map(d => d.id).sort()))"), ['fix-1-a', 'x']);
});

test('causeWarning: only kind fix, needs a Cause: line and catchable: yes|no', () => {
  const ok = '# t\nIntent: x\nCause: bin/a.mjs:12\ncatchable: no\nTodo:\n';
  assert.equal(causeWarning('a', 'fix', ok), '');
  assert.equal(causeWarning('a', 'fix', '# t\nCause: PR 7\ncatchable: yes\n'), '');
  assert.equal(causeWarning('a', 'fix', '# t\nTodo:\n'), 'warn: a is kind fix and closes without Cause: and catchable: yes|no');
  assert.equal(causeWarning('a', 'fix', '# t\nCause: x:1\n'), 'warn: a is kind fix and closes without catchable: yes|no');
  assert.equal(causeWarning('a', 'fix', '# t\nCause:\ncatchable: maybe\n'), 'warn: a is kind fix and closes without Cause: and catchable: yes|no');
  for (const k of ['feat', 'chore', 'decision', '']) assert.equal(causeWarning('a', k, '# t\n'), '', k);
});
