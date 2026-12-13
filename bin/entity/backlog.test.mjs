import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmp, mkput, mkrepo, g, put, PROP_SEED, PROP_ITERS, makeRng, propMsg, genSlugInput } from '../testkit.mjs';
import { today as localToday } from '../infra/time.mjs';
import { okId, okNewId, byTaken, itemLine, itemRel, bdirRel, listDoneIn, claimedBy, backlogOf, backlogItemOf, parentOf, doneLine, itemState, causeWarning, intentOf, planOf, setIntent, setHeaderField, setMeasure, setCause, setCatchable, appendComment, updateTodos, markDoneContent, formatShow, lastChangeMs, idleDays, idleTier, itemPath, donePath, readProjectItems, doneBranch, notesOf, commentsOf, formatComment, writeAtomic } from './backlog.mjs';

const backlogPropMod = process.env.BANK_PROP_OVERRIDE
  ? await import(pathToFileURL(process.env.BANK_PROP_OVERRIDE).href)
  : await import('./backlog.mjs');
const { slug, ID_MAX, ITEM_ID } = backlogPropMod;

test('okId: lowercase alnum start, then alnum or dash', () => {
  for (const id of ['a', 'do-x', '0-1', 'a--b', 'x9']) assert.equal(okId(id), true, id);
  for (const id of ['', '-a', 'A', 'a_b', 'a b', 'a.md', 'a/b', 'a\n']) assert.equal(okId(id), false, JSON.stringify(id));
});

test('slug: ascii fold, đ, dashes, 60-char cut, trimmed dashes', () => {
  assert.equal(slug('Fix the Bug!'), 'fix-the-bug');
  assert.equal(slug('Đường dẫn Việt'), 'duong-dan-viet');
  assert.equal(slug('  --x--  '), 'x');
  assert.equal(slug('a'.repeat(70)), 'a'.repeat(60));
  assert.equal(slug('a'.repeat(59) + ' b'), 'a'.repeat(59));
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

test('itemLine: seam layout; kind, status, waits-on, drift, flags, assignee, branch and PR tokens', () => {
  const base = { id: 'do-x', title: 'do x', kind: '', status: '', waitsOn: '', drift: '', flags: [], assignee: '', owner: '', pr: null };
  assert.equal(itemLine(base), '- do-x');
  assert.equal(itemLine({ ...base, title: 'Do it differently' }), '- do-x: Do it differently');
  assert.equal(itemLine({ ...base, title: 'Do it', kind: 'fix', status: 'ready', assignee: 'antigravity' }), '- do-x: Do it [fix] [ready] @antigravity');
  assert.equal(itemLine({ ...base, title: 'Export audit log events', id: 'export-audit', status: 'running', drift: 'checkout missing', assignee: 'claude', owner: 'feat-foreign' }),
    '- export-audit: Export audit log events [running] [drift: checkout missing] @claude feat-foreign');
  assert.equal(itemLine({ ...base, status: 'review', owner: 'feat-a', pr: 7, flags: ['gh as of 3h00'] }), '- do-x [review] [gh as of 3h00] feat-a PR 7');
  assert.equal(itemLine({ ...base, status: 'todo', waitsOn: 'other-item' }), '- do-x [todo] [waits-on: other-item]');
});
test('itemLine: very long title keeps the whole line near 110 chars', () => {
  const x = { id: 'do-x', title: 'long title '.repeat(30), kind: 'fix', status: 'review', drift: 'closed PR', flags: [], assignee: 'claude', owner: 'feat-a', pr: 7 };
  const l = itemLine(x);
  assert.ok(l.length <= 112, `${l.length}: ${l}`);
  assert.ok(l.endsWith('[fix] [review] [drift: closed PR] @claude feat-a PR 7'), l);
});
test('itemLine: a bare item without status, drift, flags or kind prints no undefined', () => {
  assert.equal(itemLine({ id: 'do-x', title: 'Do it', owner: 'feat-a' }), '- do-x: Do it feat-a');
  assert.doesNotMatch(itemLine({ id: 'do-x', title: 'do x', owner: '' }), /undefined/);
});
test('byTaken: review, running, blocked, ready, todo, triage, then unset (by derived state), then id', () => {
  const xs = [
    ['t', 'triage', 'open'],
    ['w', 'todo', 'open'],
    ['y', 'ready', 'open'],
    ['b', 'blocked', 'open'],
    ['n', 'running', 'in worktree'],
    ['r2', 'review', 'open'],
    ['r1', 'review', 'in review'],
    ['u2', '', 'idle'],
    ['u1', '', 'in review'],
  ].map(([id, status, state]) => ({ id, status, state }));
  assert.deepEqual(xs.sort(byTaken).map(x => x.id), ['r1', 'r2', 'n', 'b', 'y', 'w', 't', 'u1', 'u2']);
  assert.deepEqual([{ id: 'b' }, { id: 'a', status: 'weird', state: 'weird' }, { id: 'c', status: '', state: 'idle' }].sort(byTaken).map(x => x.id), ['c', 'a', 'b']);
});

test('items: parses title, todos, owner without Todo-text inference; skips README, dirs and claims-only', () => {
  const bank = tmp(), put = mkput(0);
  const todayStr = localToday();
  put(bank, 'work/p/backlog/a.md', `---\ncreated: ${todayStr}\ncolor: teal\ntags: alpha, design-review\n---\n# Item A\nTodo:\n- [ ] first\n- [x] done one\n- [ ] second\n`);
  put(bank, 'work/p/backlog/a.claim', 'feat-a\n');
  put(bank, 'work/p/backlog/b.md', '# B\nTodo:\n- [ ] wait (blocked: review)\n');
  put(bank, 'work/p/backlog/c.md', '# C\nTodo:\n- [ ] later when ready\n');
  put(bank, 'work/p/backlog/d.md', 'no heading\n');
  put(bank, 'work/p/backlog/d.claim', '\n');
  put(bank, 'work/p/backlog/README.md', '# readme\n');
  put(bank, 'work/p/backlog/orphan.claim', 'feat-z\n');
  put(bank, 'work/p/backlog/done/e-2026-10-01.md', '# E\n');
  const href = new URL('./backlog.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { items } from ${JSON.stringify(href)}; console.log(JSON.stringify([items('p', { states: false }).map(({ body, kind, status, assignee, waitsOn, dispatch, checkout, linked, ...x }) => x).sort((x, y) => x.id.localeCompare(y.id)), items('none')]))`], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const [list, none] = JSON.parse(r.stdout.trim());
  assert.deepEqual(none, []);
  assert.deepEqual(list, [
    { id: 'a', title: 'Item A', todos: ['first', 'second'], todoDone: 1, todoTotal: 3, owner: 'feat-a', intent: '', parent: null, color: 'teal', tags: ['alpha', 'design-review'], idle: 0, idleTier: '' },
    { id: 'b', title: 'B', todos: ['wait (blocked: review)'], todoDone: 0, todoTotal: 1, owner: '', intent: '', parent: null, color: '', tags: [], idle: null, idleTier: '' },
    { id: 'c', title: 'C', todos: ['later when ready'], todoDone: 0, todoTotal: 1, owner: '', intent: '', parent: null, color: '', tags: [], idle: null, idleTier: '' },
    { id: 'd', title: 'd', todos: [], todoDone: 0, todoTotal: 0, owner: '?', intent: '', parent: null, color: '', tags: [], idle: null, idleTier: '' },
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

test('itemState: derived lifecycle precedence + drift checks against explicit status; no Todo-text flags', () => {
  const it = { status: '' };
  const link = { branch: 'feat-a', checkout: '/r/.git', linked: '2026-11-01T00:00:00.000Z' };
  const wt = [{ path: '/r', branch: 'main', main: true, commitMs: 0 }, { path: '/r/w', branch: 'feat-a', main: false, commitMs: Date.now() - 185 * 6e4 }];
  const open = { pr: 7, prState: 'OPEN', base: 'main', at: new Date().toISOString(), ghOk: true };
  assert.deepEqual(itemState({ ...it, done: true }, link, open, wt), { state: 'done', flags: [], drift: '' });
  assert.equal(itemState({ status: 'running', done: true }, link, open, wt).drift, 'done');
  assert.equal(itemState(it, link, open, null).state, 'in review');
  assert.deepEqual(itemState({ status: 'running' }, link, undefined, wt), { state: 'in worktree', reason: '3h05', flags: [], drift: '' });
  /** @param {any} c @param {any} [w] @param {string} [s] */
  const idle = (c, w = [], s = 'running') => itemState({ status: s }, link, c, w);
  assert.equal(idle(undefined, null).reason, 'checkout missing');
  assert.equal(idle(undefined, null).drift, 'checkout missing');
  assert.equal(itemState({ status: 'running' }, { branch: 'feat-old', checkout: '', linked: '' }, undefined, null).drift, 'checkout missing');
  assert.equal(idle({ ...open, prState: 'CLOSED' }, [], 'review').drift, 'closed PR');
  assert.equal(idle({ pr: null, prState: null, base: 'develop', at: open.at, ghOk: true }).drift, 'PR into develop, not default');
  assert.equal(idle({ ...open, prState: 'MERGED' }).drift, 'landing PR merged before link time');
  assert.equal(idle(undefined).drift, 'worktree missing');
  assert.deepEqual(itemState({ status: 'ready' }, null, undefined, null), { state: 'open', flags: [], drift: '' });
  assert.deepEqual(itemState({ status: 'ready' }, null, open, wt), { state: 'open', flags: [], drift: '' });
  assert.equal(itemState({ status: 'running' }, null, undefined, null).drift, 'no worktree');
  assert.equal(itemState({ status: 'running' }, link, open, wt).drift, '');
  assert.equal(itemState({ status: 'running' }, link, open, []).drift, 'worktree missing');
  assert.equal(itemState({ status: 'running' }, link, open, null).drift, 'checkout missing');
  assert.equal(itemState({ status: 'running' }, link, open, [{ path: '/r', branch: 'feat-a', main: true, commitMs: 1 }]).drift, 'worktree missing');
  assert.equal(itemState({ status: 'review' }, link, open, wt).drift, '');
  assert.equal(itemState({ status: 'review' }, link, undefined, wt).drift, '');
  assert.equal(itemState({ status: 'review' }, link, { ...open, prState: 'CLOSED' }, wt).drift, 'closed PR');
  assert.equal(itemState({ status: 'review' }, null, undefined, null).drift, '');
  assert.deepEqual(itemState({ status: 'review' }, null, { ...open, prState: 'CLOSED' }, wt), { state: 'open', flags: [], drift: '' });
  assert.equal(itemState({ status: 'blocked' }, link, open, wt).drift, '');
  assert.equal(itemState({ status: 'blocked' }, link, { ...open, prState: 'CLOSED' }, []).drift, 'closed PR');
  assert.equal(itemState({ status: 'blocked' }, link, { ...open, prState: 'CLOSED' }, wt).drift, 'closed PR');
  assert.deepEqual(itemState({ status: 'blocked' }, null, { ...open, prState: 'CLOSED' }, wt), { state: 'open', flags: [], drift: '' });
  assert.equal(itemState({ status: 'ready' }, link, undefined, wt).drift, 'in worktree');
  assert.equal(itemState({ status: 'todo' }, link, open, wt).drift, 'open PR');
  assert.equal(itemState({ status: 'triage' }, link, undefined, []).drift, 'worktree missing');
  assert.equal(itemState({ status: 'done' }, null, undefined, null).drift, 'not in done/');
  assert.deepEqual(itemState({ status: 'ready', blocked: true, parked: true, trigger: 'ready' }, null, undefined, null).flags, []);
  const stale = { ...open, prState: 'OPEN', ghOk: false, at: new Date(Date.now() - 3 * 3600e3).toISOString() };
  assert.deepEqual(itemState({ status: 'review' }, link, stale, wt).flags, ['gh as of 3h00']);
  assert.deepEqual(itemState({ status: 'review' }, null, { ...stale, prState: 'CLOSED' }, wt), { state: 'open', flags: [], drift: '' });
  assert.deepEqual(itemState({ status: 'blocked' }, null, { ...stale, prState: 'CLOSED' }, wt), { state: 'open', flags: [], drift: '' });
});

test('itemState: edge cases (no NaN age, commitMs 0, main entry on the branch)', () => {
  const it = { status: '' };
  const link = { branch: 'feat-a', checkout: '/r/.git', linked: '' };
  const bad = { pr: 7, prState: 'OPEN', base: 'main', ghOk: false };
  assert.deepEqual(itemState(it, link, bad, null).flags, ['gh as of unknown']);
  assert.deepEqual(itemState(it, link, { ...bad, at: 'nope' }, null).flags, ['gh as of unknown']);
  const zero = itemState(it, link, undefined, [{ path: '/r/w', branch: 'feat-a', main: false, commitMs: 0 }]);
  assert.equal(zero.state, 'in worktree');
  assert.match(/** @type {string} */ (zero.reason), /^\d+d$/);
  assert.equal(zero.drift, 'in worktree');
  assert.equal(itemState({ status: 'running' }, link, undefined, [{ path: '/r', branch: 'feat-a', main: true, commitMs: 1 }]).drift, 'worktree missing');
});

/** @param {string} bank @param {string} code */
const evalIn = (bank, code) => JSON.parse(spawnSync('node', ['--input-type=module', '-e', "import {items, linkOf} from '" + new URL('./backlog.mjs', import.meta.url).href + "'; console.log(JSON.stringify(" + code + "))"], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('items: kind and status from frontmatter, link fields, drift from cache and worktrees', () => {
  const bank = tmp(), repo = mkrepo('it1'), wt = join(tmp(), 'wt'), cd = realpathSync(join(repo, '.git'));
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat-it');
  put(bank, 'work/p/backlog/a.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# A\nIntent: x done\nTodo:\n');
  put(bank, 'work/p/backlog/a.claim', `feat-it\ncheckout: ${cd}\nlinked: 2026-11-01T00:00:00.000Z\n`);
  put(bank, 'work/p/backlog/b.md', '---\nstatus: running\n---\n# B\nIntent: x done\nTodo:\n');
  put(bank, 'work/p/backlog/b.claim', 'feat-old\ncheckout: /nonexistent/dir\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(bank, 'work/p/backlog/c.md', '---\nkind: bogus\nstatus: ready\n---\n# C\nIntent: x done\nTodo:\n');
  const out = JSON.parse(spawnSync('node', ['--input-type=module', '-e', "import {items} from '" + new URL('./backlog.mjs', import.meta.url).href + "'; console.log(JSON.stringify(items('p')))"], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);
  /** @param {string} id */
  const by = id => out.find(/** @param {any} x */ x => x.id === id);
  assert.equal(by('a').kind, 'feat'); assert.equal(by('a').status, 'running'); assert.equal(by('a').drift, ''); assert.equal(by('a').checkout, cd);
  assert.equal(by('b').status, 'running'); assert.equal(by('b').drift, 'checkout missing'); assert.equal(by('b').owner, 'feat-old');
  assert.equal(by('c').kind, ''); assert.equal(by('c').status, 'ready'); assert.equal(by('c').drift, ''); assert.equal(by('c').pr, null);
});

test('items: states false skips cache and git reads (bogus checkout, no state field)', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/a.md', '---\nkind: fix\n---\n# A\nTodo:\n');
  put(bank, 'work/p/backlog/a.claim', 'br\ncheckout: /nonexistent/bogus\nlinked: t\n');
  const [a] = evalIn(bank, "items('p', { states: false })");
  assert.equal(a.kind, 'fix'); assert.equal(a.checkout, '/nonexistent/bogus'); assert.equal(a.owner, 'br');
  assert.equal('state' in a, false); assert.equal('pr' in a, false);
});

test('linkOf: null without link or on legacy/incomplete links; resolves 3-line link with CRLF and trailing spaces', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/legacy.claim', 'old-br\n');
  put(bank, 'work/p/backlog/crlf.claim', 'br\r\ncheckout: /x/.git\r\nlinked: 2026-11-01T00:00:00.000Z\r\n');
  put(bank, 'work/p/backlog/sp.claim', '  br  \ncheckout: /x/.git   \nlinked: t  \n');
  put(bank, 'work/p/backlog/empty.claim', '\ncheckout: /y\nlinked: t\n');
  put(bank, 'work/p/backlog/only.claim', 'br\ncheckout: /x/.git\n');
  put(bank, 'work/p/backlog/nospace.claim', 'br\ncheckout:/x/.git\nlinked:t\n');
  const r = evalIn(bank, "['none','legacy','crlf','sp','empty','only','nospace'].map(i => linkOf('p', i))");
  assert.deepEqual(r, [
    null,
    null,
    { branch: 'br', checkout: '/x/.git', linked: '2026-11-01T00:00:00.000Z' },
    { branch: 'br', checkout: '/x/.git', linked: 't' },
    null,
    null,
    { branch: 'br', checkout: '/x/.git', linked: 't' },
  ]);
});

test('itemState: long waitsOn is clipped on itemLine', () => {
  const l = itemLine({ id: 'a', title: 'a', status: 'todo', waitsOn: 'x'.repeat(100), drift: '', flags: [], assignee: '', owner: '', pr: null });
  assert.ok(l.length <= 110, `${l.length}: ${l}`);
  assert.match(l, /\[todo\] \[waits-on: x{29}…\]$/);
});

test('items: a released item (no link) shows no PR, drift or gh flag from a stale cache entry', () => {
  const bank = tmp(), put = mkput(0);
  put(bank, 'work/p/backlog/a.md', '---\nstatus: review\n---\n# A\nTodo:\n- [ ] x\n');
  put(bank, 'work/p/backlog/b.md', '---\nstatus: blocked\n---\n# B\nTodo:\n- [ ] y\n');
  put(bank, '.cache/backlog-sync.json', JSON.stringify({
    'p/a': { pr: 7, prState: 'CLOSED', base: 'main', at: '2026-11-08T10:00:00.000Z', ghOk: false },
    'p/b': { pr: 8, prState: 'CLOSED', base: 'main', at: '2026-11-08T10:00:00.000Z', ghOk: false },
  }));
  const href = new URL('./backlog.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { items } from ${JSON.stringify(href)}; console.log(JSON.stringify(items('p').sort((x, y) => x.id.localeCompare(y.id)).map(x => ({ id: x.id, pr: x.pr, at: x.cachedAt, drift: x.drift, flags: x.flags }))))`], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim()), [
    { id: 'a', pr: null, at: '', drift: '', flags: [] },
    { id: 'b', pr: null, at: '', drift: '', flags: [] },
  ]);
});

/** @param {string} bank @param {any[]} args */
const doneIn = (bank, args) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { doneItems } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; console.log(JSON.stringify(doneItems(...${JSON.stringify(args)})))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('doneItems: date from name, branch from the last Done line, open Todos, days window', () => {
  const bank = tmp(), put = mkput(0), today = localToday(), old = localToday(new Date(Date.now() - 5 * 864e5));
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
  const r = doneIn(bank, ['p', 99999]).sort((/** @type {any} */ x, /** @type {any} */ y) => x.id.localeCompare(y.id));
  assert.deepEqual(r, [
    { id: 'crlf', date: '2026-11-05', branch: 'feat-c', openTodos: ['left'] },
    { id: 'fix-1-a', date: '2026-11-05', branch: 'feat-f', openTodos: [] },
    { id: 'nobr', date: '2026-11-05', branch: '', openTodos: [] },
  ]);
});

/** @param {string} bank @param {string} [proj] */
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
  assert.deepEqual(parentsIn(bank), []);
  put(bank, 'work/p/backlog/zed.md', '# z\n');
  assert.deepEqual(parentsIn(bank), []);
  put(bank, 'work/p/backlog/done/a-2026-11-05.md', '# a\nParent: gone\n');
  put(bank, 'work/p/backlog/done/b-2026-11-05.md', '# b\nParent: fin\n');
  put(bank, 'work/p/backlog/done/fin-2026-11-06.md', '# fin\n');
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
  /** @param {string} code */
  const run = code => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { doneChecker, doneItems } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; ${code}`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);
  assert.deepEqual(run("const c = doneChecker('p'); console.log(JSON.stringify(['x', 'fix-1-a', 'fix-1', 'y'].map(c)))"), [true, true, false, false]);
  assert.deepEqual(run("console.log(JSON.stringify(doneItems('p', Infinity).map(d => d.id).sort()))"), ['fix-1-a', 'x']);
});

test('causeWarning: only kind fix, needs a Cause: line and catchable: yes|no', () => {
  const ok = '# t\nIntent: x\nCause: bin/a.mjs:12\ncatchable: no\nTodo:\n';
  assert.equal(causeWarning('a', 'fix', ok), '');
  assert.equal(causeWarning('a', 'fix', '# t\nCause: PR 7\ncatchable: yes\n'), '');
  assert.equal(causeWarning('a', 'fix', '# t\nCause: PR 642\ncatchable: yes\n'), '');
  assert.equal(causeWarning('a', 'fix', '# t\nTodo:\n'), 'warn: a is kind fix and closes without Cause: and catchable: yes|no');
  assert.equal(causeWarning('a', 'fix', '# t\nCause: x:1\n'), 'warn: a is kind fix and closes without catchable: yes|no');
  assert.equal(causeWarning('a', 'fix', '# t\nCause:\ncatchable: maybe\n'), 'warn: a is kind fix and closes without Cause: and catchable: yes|no');
  for (const k of ['feat', 'chore', 'decision', '']) assert.equal(causeWarning('a', k, '# t\n'), '', k);
});

test('items: parses explicit status, assignee, waits-on, dispatch; unknown status becomes empty', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/a.md', '---\nkind: feat\nstatus: running\nassignee: antigravity\ndispatch: ctx_123\n---\n# A\n');
  put(bank, 'work/p/backlog/b.md', '---\nstatus: todo\nwaits-on: a\n---\n# B\n');
  put(bank, 'work/p/backlog/c.md', '---\nstatus: bogus\n---\n# C\n');
  for (const s of ['triage', 'ready', 'review', 'blocked', 'done']) {
    put(bank, `work/p/backlog/s-${s}.md`, `---\nstatus: ${s}\n---\n# ${s}\n`);
  }
  const out = evalIn(bank, "items('p', { states: false })").sort((/** @type {any} */ x, /** @type {any} */ y) => x.id.localeCompare(y.id));
  const byId = Object.fromEntries(out.map(/** @param {any} x */ x => [x.id, x]));
  assert.equal(byId.a.status, 'running'); assert.equal(byId.a.assignee, 'antigravity'); assert.equal(byId.a.dispatch, 'ctx_123'); assert.equal(byId.a.waitsOn, '');
  assert.equal(byId.b.status, 'todo'); assert.equal(byId.b.waitsOn, 'a'); assert.equal(byId.b.assignee, '');
  assert.equal(byId.c.status, '');
  for (const s of ['triage', 'ready', 'review', 'blocked', 'done']) assert.equal(byId[`s-${s}`].status, s);
});

test('appendComment: creates or appends under ## Comments while preserving ## Notes', () => {
  const base = '---\nstatus: ready\n---\n# T\n## Notes\nkeep handoff\n';
  const c1 = appendComment(base, '- 2026-11-21 10:00 antigravity: first');
  assert.match(c1, /## Notes\nkeep handoff\n## Comments\n- 2026-11-21 10:00 antigravity: first\n$/);
  const c2 = appendComment(c1, '- 2026-11-21 10:05 dispatcher: second');
  assert.match(c2, /## Notes\nkeep handoff\n## Comments\n- 2026-11-21 10:00 antigravity: first\n- 2026-11-21 10:05 dispatcher: second\n$/);
  const beforeNotes = '---\nstatus: ready\n---\n# T\n## Comments\n- 2026-11-21 10:00 a: first\n## Notes\nkeep me\n';
  const c3 = appendComment(beforeNotes, '- 2026-11-21 10:05 b: second');
  assert.equal(c3, '---\nstatus: ready\n---\n# T\n## Comments\n- 2026-11-21 10:00 a: first\n- 2026-11-21 10:05 b: second\n## Notes\nkeep me\n');
});

test('updateTodos: marks 1-based open todo done, keeps open first, adds todos, preserves Plan/Notes/Comments', () => {
  const doc = '---\nstatus: running\n---\n# T\nTodo:\n- [ ] first\n- [ ] second\n- [x] zero\nPlan: work/p/docs/t/plan.md\n## Notes\nhandoff\n## Comments\n- 2026-11-21 10:00 a: hi\n';
  const r1 = updateTodos(doc, { done: [1], add: ['third'] });
  assert.equal(r1.ok, true);
  assert.equal(r1.content, '---\nstatus: running\n---\n# T\nTodo:\n- [ ] second\n- [ ] third\n- [x] zero\n- [x] first\nPlan: work/p/docs/t/plan.md\n## Notes\nhandoff\n## Comments\n- 2026-11-21 10:00 a: hi\n');
  assert.equal(updateTodos(doc, { done: [3] }).ok, false);
  assert.equal(updateTodos(doc, { done: [0] }).ok, false);
});

test('markDoneContent: sets status done, clears waits-on, appends Done line', () => {
  const out = markDoneContent('---\ncreated: 2026-11-21\nkind: feat\nstatus: todo\nwaits-on: other\n---\n# T\n## Notes\nh\n', 'PR 9 merged 2026-11-21', 'feat-t');
  assert.match(out, /^status: done$/m);
  assert.doesNotMatch(out, /^waits-on:/m);
  assert.match(out, /## Notes\nh\n\nDone: PR 9 merged 2026-11-21, branch feat-t\n$/);
});

test('formatShow: bounded view with open todos, notes, latest 30 comments, N older comments and 2KB cap', () => {
  const comments = Array.from({ length: 35 }, (_, i) => `- 2026-11-21 10:${String(i).padStart(2, '0')} a: msg-${i} ${i === 34 ? 'x'.repeat(2500) : ''}`);
  const doc = `---\ncreated: 2026-11-21\nkind: feat\nstatus: running\nassignee: antigravity\n---\n# Show Title\nIntent: finish show\nParent: par\nPlan: work/p/docs/s/plan.md\nTodo:\n- [ ] open step\n- [x] closed step\n## Notes\nmy notes\n## Comments\n${comments.join('\n')}\n`;
  const shown = formatShow(doc, 'show-id');
  assert.match(shown, /^status: running$/m);
  assert.match(shown, /^Intent: finish show$/m);
  assert.match(shown, /^Parent: par$/m);
  assert.match(shown, /^Plan: work\/p\/docs\/s\/plan\.md$/m);
  assert.match(shown, /^1\. \[ \] open step$/m);
  assert.doesNotMatch(shown, /closed step/);
  assert.match(shown, /^## Notes\nmy notes$/m);
  assert.match(shown, /^## Comments\n5 older comments\n- 2026-11-21 10:05 a: msg-5/m);
  assert.doesNotMatch(shown, /msg-4\b/);
  const lastLine = /** @type {string} */ (shown.trim().split('\n').at(-1));
  assert.ok(Buffer.byteLength(lastLine, 'utf8') <= 2048, `last comment bytes: ${Buffer.byteLength(lastLine, 'utf8')}`);
  assert.match(lastLine, /… \[truncated\]$/);
});

test('formatShow keeps open todos after continuations and bounds oversized fields', () => {
  const doc = `---\nstatus: triage\nsource: ${'s'.repeat(12000)}\n---\n# Title\nIntent: ${'i'.repeat(12000)}\nTodo:\n- [ ] first\n  continuation\n- [ ] second\n`;
  const normal = formatShow('# Title\nTodo:\n- [ ] first\n  continuation\n- [ ] second\n', 'x');
  assert.match(normal, /1\. \[ \] first\n {2}continuation\n2\. \[ \] second/);
  const shown = formatShow(doc, 'x');
  assert.ok(Buffer.byteLength(shown) <= 8193);
  assert.match(shown, /… \[truncated\]/);
});

test('section boundaries: Intent, Plan, Parent, Todo ignore ## Notes and ## Comments; show numbering matches updateTodos', () => {
  const doc = [
    '---',
    'status: triage',
    '---',
    '# Title',
    'Todo:',
    '- [x] done first',
    '- [ ] open one',
    '- [ ] open two',
    '## Notes',
    'Intent: notes intent',
    'Plan: notes/plan.md',
    'Parent: notes-parent',
    'Todo:',
    '- [ ] notes checklist',
    '## Comments',
    '- 2026-11-21 10:00 a: Intent: comment intent',
    '- [ ] comment checklist',
    '',
  ].join('\n');
  assert.equal(intentOf(doc), '');
  assert.equal(planOf(doc), '');
  assert.equal(parentOf({ body: doc }), null);

  const shown = formatShow(doc, 'x');
  const headerPart = shown.split('## Notes')[0];
  assert.doesNotMatch(headerPart, /notes intent/);
  assert.doesNotMatch(headerPart, /notes\/plan\.md/);
  assert.doesNotMatch(headerPart, /notes-parent/);
  assert.doesNotMatch(headerPart, /notes checklist/);
  assert.doesNotMatch(headerPart, /comment checklist/);
  assert.match(shown, /Todo:\n1\. \[ \] open one\n2\. \[ \] open two\n## Notes/);

  const withIntent = setIntent(doc, 'real intent');
  assert.equal(intentOf(withIntent), 'real intent');
  assert.match(withIntent, /^# Title\nIntent: real intent\nTodo:/m);
  assert.match(withIntent, /## Notes\nIntent: notes intent\n/);

  const td = updateTodos(doc, { done: [2] });
  assert.equal(td.ok, true);
  assert.match(td.content, /Todo:\n- \[ \] open one\n- \[x\] done first\n- \[x\] open two\n## Notes\n[\s\S]*- \[ \] notes checklist/);
  const noHeaderTodo = '---\nstatus: triage\n---\n# T\n## Notes\nTodo:\n- [ ] in notes\n';
  assert.doesNotMatch(formatShow(noHeaderTodo, 't').split('## Notes')[0], /^Todo:/m);
  const added = updateTodos(noHeaderTodo, { add: ['real todo'] });
  assert.equal(added.ok, true);
  assert.match(added.content, /# T\nTodo:\n- \[ \] real todo\n## Notes\nTodo:\n- \[ \] in notes/);
});

test('updateTodos: replace updates 1-based open todo text without changing checkbox state or unrelated text', () => {
  const doc = [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: running',
    'assignee: antigravity',
    '---',
    '# Title',
    'Intent: ship',
    'Parent: par',
    'Todo:',
    '- [x] done zero',
    '- [ ] open one (blocked: wait)',
    '- [ ] open two when ready',
    '- [X] done upper',
    'Plan: work/p/docs/t/plan.md',
    '## Notes',
    '- [ ] notes unchecked',
    '- [x] notes checked',
    '## Comments',
    '- 2026-11-21 10:00 a: note',
    '',
  ].join('\n');

  const r1 = updateTodos(doc, { replace: [{ index: 1, text: 'open one clean' }, { index: 2, text: 'open two\n- [x] injected' }] });
  assert.equal(r1.ok, true);
  assert.equal(r1.content, [
    '---',
    'created: 2026-11-21',
    'kind: feat',
    'status: running',
    'assignee: antigravity',
    '---',
    '# Title',
    'Intent: ship',
    'Parent: par',
    'Todo:',
    '- [ ] open one clean',
    '- [ ] open two - [x] injected',
    '- [x] done zero',
    '- [x] done upper',
    'Plan: work/p/docs/t/plan.md',
    '## Notes',
    '- [ ] notes unchecked',
    '- [x] notes checked',
    '## Comments',
    '- 2026-11-21 10:00 a: note',
    '',
  ].join('\n'));

  assert.equal(updateTodos(doc, { replace: [{ index: 0, text: 'x' }] }).ok, false);
  assert.equal(updateTodos(doc, { replace: [{ index: 3, text: 'x' }] }).ok, false);
  assert.equal(updateTodos(doc, { replace: [{ index: 1, text: '   \n\t' }] }).ok, false);
  assert.equal(updateTodos('---\nstatus: running\n---\n# T\nTodo:\n- [x] only done\n', { replace: [{ index: 1, text: 'x' }] }).ok, false);

  const overlap1 = updateTodos(doc, { done: [1], replace: [{ index: 1, text: 'conflict' }] });
  assert.equal(overlap1.ok, false);
  assert.match(overlap1.error, /cannot both --done and --replace todo index 1/);
  const overlap2 = updateTodos(doc, { done: [2, '1'], replace: [{ index: 1, text: 'conflict' }] });
  assert.equal(overlap2.ok, false);
  assert.match(overlap2.error, /cannot both --done and --replace todo index 1/);
});

test('deriveLane: preserves dispatcher lanes; otherwise no Intent -> triage, active waits-on -> todo, else ready', () => {
  const bank = tmp();
  put(bank, 'work/p/backlog/open-dep.md', '---\nstatus: ready\n---\n# Open\nIntent: x\n');
  put(bank, 'work/p/backlog/done/closed-dep-2026-11-21.md', '# Closed\n');
  const script = `
    import { deriveLane, DISPATCHER_LANES } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)};
    const out = {
      dispatcher: [...DISPATCHER_LANES].map(s => deriveLane('p', { status: s, intent: '', waitsOn: 'open-dep' })),
      noIntent: deriveLane('p', { status: 'ready', intent: '', waitsOn: '' }),
      blankIntent: deriveLane('p', { status: '', intent: '   ', waitsOn: 'cond' }),
      waitOpen: deriveLane('p', { status: 'triage', intent: 'ship', waitsOn: 'open-dep' }),
      waitCondition: deriveLane('p', { status: 'triage', intent: 'ship', waitsOn: 'CI is green' }),
      waitDone: deriveLane('p', { status: 'todo', intent: 'ship', waitsOn: 'closed-dep' }),
      ready: deriveLane('p', { status: 'triage', intent: 'ship', waitsOn: '' }),
    };
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim());
  assert.deepEqual(res.dispatcher, ['running', 'review', 'blocked', 'done']);
  assert.equal(res.noIntent, 'triage');
  assert.equal(res.blankIntent, 'triage');
  assert.equal(res.waitOpen, 'todo');
  assert.equal(res.waitCondition, 'todo');
  assert.equal(res.waitDone, 'ready');
  assert.equal(res.ready, 'ready');
});

test('idleDays: newest of touched stamp, comment timestamps and created date; null without any; future stamps count as 0', () => {
  const now = new Date(2026, 10, 24, 12, 0).getTime();
  /** @param {number} ms */
  const iso = ms => new Date(ms).toISOString();
  assert.equal(idleDays({}, '# T\n', now), null);
  assert.equal(idleDays({ created: '2026-11-20' }, '# T\n', now), 4);
  assert.equal(idleDays({ created: '2026-11-20' }, '## Comments\n- 2026-11-23 08:00 dispatcher: note\n', now), 1);
  assert.equal(idleDays({ created: '2026-11-20', touched: iso(now - 3.2 * 864e5) }, '## Comments\n- 2026-11-20 09:30 dispatcher: note\n', now), 3);
  assert.equal(idleDays({ created: '2026-11-20', touched: iso(now + 864e5) }, '# T\n', now), 0);
  assert.equal(lastChangeMs({ created: '2026-11-20' }, '# T\n'), new Date(2026, 10, 20).getTime());
});

test('idleTier: amber at 7d, orange at 14d, red at 30d; tiers overridable; null or fresh means none', () => {
  assert.equal(idleTier(null), '');
  assert.equal(idleTier(0), '');
  assert.equal(idleTier(6), '');
  assert.equal(idleTier(7), 'amber');
  assert.equal(idleTier(13), 'amber');
  assert.equal(idleTier(14), 'orange');
  assert.equal(idleTier(29), 'orange');
  assert.equal(idleTier(30), 'red');
  assert.equal(idleTier(90), 'red');
  assert.equal(idleTier(8, [10, 20, 40]), '');
  assert.equal(idleTier(20, [10, 20, 40]), 'orange');
  assert.equal(idleTier(40, [10, 20, 40]), 'red');
});

test('itemLine: [idle <n>d] is the last token when stale, absent when fresh or unknown', () => {
  assert.equal(itemLine({ id: 'do-x', title: 'Do x', status: 'ready', idle: 12, idleTier: 'amber' }), '- do-x [ready] [idle 12d]');
  assert.equal(itemLine({ id: 'do-x', title: 'Do x', status: 'review', owner: 'feat-a', pr: 7, idle: 31, idleTier: 'red' }), '- do-x [review] feat-a PR 7 [idle 31d]');
  assert.equal(itemLine({ id: 'do-x', title: 'Do x', idle: 3, idleTier: '' }), '- do-x');
  assert.equal(itemLine({ id: 'do-x', title: 'Do x' }), '- do-x');
});

test('listDoneIn, claimedBy, readProjectItems, doneBranch, notesOf, commentsOf, formatComment', () => {
  const b = tmp();
  assert.deepEqual(listDoneIn(b, 'p'), []);
  assert.equal(claimedBy('p', 'br', b), '');
  assert.deepEqual(readProjectItems('', b), []);
  assert.deepEqual(readProjectItems('p', b), []);

  put(b, 'work/p/backlog/done/a-2026-11-01.md', '---\nkind: fix\n---\n# A\nMeasure: m1\n\n## Notes\nn1\n\n## Comments\n- 2026-11-01 10:00 u: hi\n  cont\n');
  put(b, 'work/p/backlog/done/empty-2026-11-02.md', '');
  put(b, 'work/p/backlog/done/readme.md', 'ignore');
  const doneList = listDoneIn(b, 'p').sort((x, y) => x.id.localeCompare(y.id));
  assert.equal(doneList.length, 2);
  assert.equal(doneList[0].id, 'a');
  assert.equal(doneList[0].date, '2026-11-01');
  assert.equal(doneList[0].rel, 'work/p/backlog/done/a-2026-11-01.md');
  assert.match(doneList[0].text, /^---\nkind: fix\n---/);
  assert.equal(doneList[1].text, '');

  put(b, 'work/p/backlog/orphan.claim', 'br1\n');
  put(b, 'work/p/backlog/other.md', '# O\n');
  put(b, 'work/p/backlog/other.claim', 'br2\n');
  put(b, 'work/p/backlog/mine.md', '---\nkind: bogus\n---\n# Mine\n\n## Body\nCause: c1\n');
  put(b, 'work/p/backlog/mine.claim', 'br1\n');
  assert.equal(claimedBy('p', 'br1', b), 'mine');
  assert.equal(claimedBy('p', 'none', b), '');

  const projItems = readProjectItems('p', b);
  assert.deepEqual(projItems.find(x => x.id === 'a'), { id: 'a', done: true, kind: 'fix', measure: 'm1', cause: '' });
  assert.deepEqual(projItems.find(x => x.id === 'mine'), { id: 'mine', done: false, kind: '', measure: '', cause: 'c1' });

  assert.equal(doneBranch(/** @type {string} */ (/** @type {unknown} */ (null))), '');
  assert.equal(doneBranch('Done: first\nDone: second, branch feat-x\n'), 'feat-x');
  assert.equal(notesOf('## Notes\nhello\n## Other\nx'), 'hello');
  assert.equal(notesOf('no notes'), '');
  assert.deepEqual(commentsOf('## Comments\n- c1\n  line2\n\n- c2\n'), ['- c1\n  line2', '- c2']);
  assert.deepEqual(commentsOf('none'), []);
  assert.match(formatComment('bot', 'line1\nline2', new Date(2026, 10, 1, 9, 5)), /^- 2026-11-01 09:05 bot: line1 line2$/);
});

test('readProjectItems: kind/measure/cause paths, done order and flags, README and stray files skipped', () => {
  const b = tmp();
  put(b, 'work/p/backlog/done/b-2026-11-02.md', '---\nkind: feat\n---\n# B\nMeasure: mb\n');
  put(b, 'work/p/backlog/done/a-2026-11-01.md', '---\nkind: fix\n---\n# A\n');
  put(b, 'work/p/backlog/done/junk.md', 'x');
  put(b, 'work/p/backlog/README.md', '# index\n');
  put(b, 'work/p/backlog/stray.claim', 'none\n');
  put(b, 'work/p/backlog/z-live.md', '---\nkind: decision\n---\n# Z\nMeasure: mz\nCause: header-cause\n');
  put(b, 'work/p/backlog/y-body-cause.md', '# Y\n\n## Body\nCause: body-cause\n');
  put(b, 'work/p/backlog/w-empty.md', '');
  assert.deepEqual(readProjectItems('p', b), [
    { id: 'a', done: true, kind: 'fix', measure: '', cause: '' },
    { id: 'b', done: true, kind: 'feat', measure: 'mb', cause: '' },
    { id: 'w-empty', done: false, kind: '', measure: '', cause: '' },
    { id: 'y-body-cause', done: false, kind: '', measure: '', cause: 'body-cause' },
    { id: 'z-live', done: false, kind: 'decision', measure: 'mz', cause: 'header-cause' },
  ]);
});

test('doneItems, doneParents, closedTargets in isolated bank', () => {
  const b = tmp();
  const now = new Date(2026, 10, 20, 12, 0).getTime();
  put(b, 'work/p/backlog/p1.md', '# P1\n');
  put(b, 'work/p/backlog/p2.md', '# P2\n');
  put(b, 'work/p/backlog/p2-child.md', '# C2\nParent: p2\n');
  put(b, 'work/p/backlog/done/c1-2026-11-18.md', '# C1\nParent: p1\nDone: ok, branch br1\n- [ ] todo1\n');
  put(b, 'work/p/backlog/done/c3-2026-11-18.md', '# C3\nParent: p3\n');
  put(b, 'work/p/backlog/done/old-2026-10-01.md', '# Old\nDone: ok\n');

  const script = `
    import { doneItems, doneParents, closedTargets } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)};
    console.log(JSON.stringify({
      items: doneItems('p', 5, ${now}),
      parents: doneParents('p'),
      closed: [...closedTargets('p', [{ target: 'c1' }, { target: 'p1' }, { target: 'missing' }])],
    }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim());
  assert.deepEqual(res.items, [
    { id: 'c1', date: '2026-11-18', branch: 'br1', openTodos: ['todo1'] },
    { id: 'c3', date: '2026-11-18', branch: '', openTodos: [] },
  ]);
  assert.deepEqual(res.parents, ['p1']);
  assert.deepEqual(res.closed, ['c1']);
});

test('backlog round 3: claimKey, paths, doneItems default/boundary, doneParents open self, formatShow order, appendComment, setHeaderField', () => {
  assert.equal(itemPath('p', 'a', '/b'), '/b/work/p/backlog/a.md');
  assert.equal(donePath('p', 'a', '2026-10-01').endsWith('/work/p/backlog/done/a-2026-10-01.md'), true);

  const repo = mkrepo('ck1'), nonRepo = tmp();
  const ckScript = `import { claimKey } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; console.log(JSON.stringify(claimKey()));`;
  const rRepo = spawnSync(process.execPath, ['--input-type=module', '-e', ckScript], { cwd: repo, encoding: 'utf8' });
  assert.equal(JSON.parse(rRepo.stdout.trim()), 'master');
  const rNon = spawnSync(process.execPath, ['--input-type=module', '-e', ckScript], { cwd: nonRepo, encoding: 'utf8' });
  assert.equal(JSON.parse(rNon.stdout.trim()), null);

  const b = tmp();
  const d0 = localToday();
  const d20 = localToday(new Date(Date.now() - 20 * 864e5));
  put(b, `work/p/backlog/done/recent-${d0}.md`, '# R\nDone: ok\n');
  put(b, `work/p/backlog/done/stale-${d20}.md`, '# S\nDone: ok\n');
  put(b, 'work/p/backlog/done/edge-2026-11-15.md', '# E\nDone: ok\n');
  put(b, 'work/p/backlog/p1.md', '# P1\n');
  put(b, 'work/p/backlog/done/p1-2026-11-18.md', '# P1 done\nParent: p1\n');
  const edgeNow = new Date(2026, 10, 20, 0, 0).getTime();
  const sc = `import { doneItems, doneParents } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)}; console.log(JSON.stringify({ def: doneItems('p').map(x => x.id), exact: doneItems('p', 5, ${edgeNow}).map(x => x.id), parents: doneParents('p') }));`;
  const rDone = spawnSync(process.execPath, ['--input-type=module', '-e', sc], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(rDone.status, 0, rDone.stderr);
  const parsedDone = JSON.parse(rDone.stdout.trim());
  assert.equal(parsedDone.def.includes('recent'), true);
  assert.equal(parsedDone.def.includes('stale'), false);
  assert.equal(parsedDone.exact.includes('edge'), true);
  assert.deepEqual(parsedDone.parents, []);

  const fmDoc = '---\nextra: e1\nsource: src\ndispatch: d1\nwaits-on: w1\nassignee: a1\nstatus: ready\nkind: feat\ncreated: 2026-11-01\n---\n# T\nTodo:\n- [ ] open1\n';
  const shownFull = formatShow(fmDoc, 'id1');
  assert.equal(shownFull.startsWith('---\n'), true);
  assert.match(shownFull, /^Todo:\n1\. \[ \] open1$/m);
  const shownFm = shownFull.split('---')[1].trim().split('\n').map(l => l.split(':')[0]);
  assert.deepEqual(shownFm, ['created', 'kind', 'status', 'assignee', 'waits-on', 'dispatch', 'source', 'extra']);

  assert.equal(appendComment('', '- c1'), '## Comments\n- c1\n');
  assert.equal(appendComment('# T\n', '- c1'), '# T\n## Comments\n- c1\n');
  assert.equal(appendComment('# T\n## Comments\n\n## Notes\nn\n', '- c1'), '# T\n## Comments\n- c1\n\n## Notes\nn\n');

  let h = '# T\n';
  h = setIntent(h, 'i1');
  h = setHeaderField(h, 'Parent', 'p1');
  h = setMeasure(h, 'm1');
  h = setCause(h, 'c1');
  h = setCatchable(h, 'no');
  assert.equal(h, '# T\nIntent: i1\nParent: p1\nMeasure: m1\nCause: c1\ncatchable: no\n');
  assert.equal(setMeasure('# T\nIntent: i1\n', 'm1'), '# T\nIntent: i1\nMeasure: m1\n');
  assert.equal(setIntent('---\nkind: feat\n---\nIntent: old\n# T\n', 'new'), '---\nkind: feat\n---\nIntent: new\n# T\n');
  assert.equal(setIntent('plain\n', 'i1'), 'Intent: i1\nplain\n');

  assert.equal(intentOf('## Notes\nIntent: x\n'), '');
  assert.equal(intentOf('Intent: x\n'), 'x');
  const b2 = tmp();
  put(b2, 'work/p/backlog/README.md', '# readme\n');
  put(b2, 'work/p/backlog/sub.md/x.md', '# dir\n');
  put(b2, 'work/p/backlog/done/a-2026-11-01.md', '---\nkind: fix\n---\n# A\nMeasure: old\n');
  put(b2, 'work/p/backlog/done/a-2026-11-02.md', '---\nkind: fix\n---\n# A\nMeasure: new\n');
  assert.deepEqual(readProjectItems('missing-proj', b2), []);
  assert.deepEqual(readProjectItems('p', b2), [{ id: 'a', done: true, kind: 'fix', measure: 'new', cause: '' }]);
  assert.equal(notesOf('## Notes\n## Other\nx'), '');
  assert.equal(notesOf('## Notes\nl1\nl2\n'), 'l1\nl2');
  assert.deepEqual(commentsOf('## Comments\norphan\n- c1\n'), ['- c1']);

  assert.deepEqual(updateTodos('Todo:\n- [ ] a\n\n- [x] b\n', { done: ['1'] }), {
    ok: true,
    content: 'Todo:\n- [x] b\n- [x] a\n',
  });
  assert.deepEqual(updateTodos('Todo:\n- [ ] a\n\n- [ ] b', { done: [1] }), {
    ok: true,
    content: 'Todo:\n- [ ] b\n- [x] a\n',
  });
  assert.deepEqual(updateTodos('Todo:\n- [ ] a\nPlan: p\n- [ ] b\n', { done: [1] }), {
    ok: true,
    content: 'Todo:\n- [x] a\nPlan: p\n- [ ] b\n',
  });
  assert.deepEqual(updateTodos('Todo:\n- [ ] a\n\nPlan: p\n', { done: [1] }), {
    ok: true,
    content: 'Todo:\n- [x] a\n\nPlan: p\n',
  });
  assert.deepEqual(updateTodos('# T\n', { done: [1] }), { ok: false, error: 'no open todo lines' });
  assert.deepEqual(updateTodos('Todo:\n- [ ] a\n', { replace: [{ index: 1, text: '   ' }] }), {
    ok: false,
    error: 'replacement todo text must be non-empty',
  });
  assert.deepEqual(updateTodos('Todo:\n- [ ] a\n', { replace: [/** @type {{ index: number | string, text: string }} */ (/** @type {unknown} */ ({ index: 1 }))] }), {
    ok: false,
    error: 'replacement todo text must be non-empty',
  });

  const utf8Doc = `---\ntags: [a, b]\n---\n#   \n## Notes\n${'é'.repeat(20)}\n`;
  const shownUtf8 = formatShow(utf8Doc, 'fb-id', { maxNotesBytes: 30, maxComments: 2, maxCommentBytes: 100 });
  assert.match(shownUtf8, /^tags: \[a, b\]$/m);
  assert.match(shownUtf8, /^# fb-id$/m);
  assert.equal(shownUtf8.includes('\uFFFD'), false);
  assert.equal(shownUtf8.includes('x… [truncated]'), false);
  const notesLine = shownUtf8.split('## Notes\n')[1].trim();
  assert.equal(notesLine, 'é'.repeat(7) + '… [truncated]');
  const exactLimit = formatShow('# T\n## Notes\n' + 'é'.repeat(7) + 'a' + 'b'.repeat(20) + '\n', 'id', { maxNotesBytes: 30 });
  assert.equal(exactLimit.split('## Notes\n')[1].trim(), 'é'.repeat(7) + 'a… [truncated]');
  const tinyLimit = formatShow('# T\n## Notes\n' + 'a'.repeat(16) + '\n', 'id', { maxNotesBytes: 15 });
  assert.equal(tinyLimit.split('## Notes\n')[1].trim(), '… [truncated]');
  const emoji3of4 = formatShow('# T\n## Notes\n' + 'a'.repeat(12) + '😀' + 'b'.repeat(20) + '\n', 'id', { maxNotesBytes: 30 });
  assert.equal(emoji3of4.includes('\uFFFD'), false);
  assert.equal(emoji3of4.split('## Notes\n')[1].trim(), 'a'.repeat(12) + '… [truncated]');
  const exact30 = formatShow('# T\n## Notes\n' + 'a'.repeat(30) + '\n', 'id', { maxNotesBytes: 30 });
  assert.equal(exact30.includes('… [truncated]'), false);
  const exactComments = formatShow('# T\n## Comments\n- c1\n- c2\n', 'id', { maxComments: 2 });
  assert.equal(exactComments.includes('older comments'), false);

  const waDir = tmp();
  writeAtomic(join(waDir, 'nested', 'f.txt'), 'hello');
  assert.equal(spawnSync('cat', [join(waDir, 'nested', 'f.txt')], { encoding: 'utf8' }).stdout, 'hello');
  const dirTarget = join(waDir, 'nested', 'dir');
  put(waDir, 'nested/dir/keep.txt', '1');
  assert.throws(() => writeAtomic(dirTarget, 'fail'));
  assert.equal(spawnSync('ls', ['-A', join(waDir, 'nested')], { encoding: 'utf8' }).stdout.includes('.tmp-'), false);
  assert.equal(markDoneContent('# T\n', 'ev'), '---\nstatus: done\n---\n# T\n\nDone: ev\n');

  const b3 = tmp();
  put(b3, 'work/p/backlog/a.md', '---\nkind: fix\nstatus: running\n---\n# Item A\nIntent: ship it\nTodo:\n- [ ] t1\n');
  put(b3, 'work/p/backlog/a.claim', 'br-a\n');
  put(b3, 'work/p/backlog/tdo.md', '# Tdo\nIntent: t\nTodo:\n- [ ] left\n- [ ] left2\n');
  put(b3, 'work/p/backlog/clean.md', '# Clean\nIntent: c\nTodo:\n- [x] done\n');
  put(b3, 'work/p/backlog/taken.md', '---\nstatus: running\n---\n# Taken\n');
  put(b3, 'work/p/backlog/taken.claim', 'br-taken\n');
  put(b3, 'work/p/backlog/already.md', '# Already\n');
  put(b3, 'work/p/backlog/done/already-2026-11-20.md', '# Already done\n');
  put(b3, 'work/p/backlog/nohead.md', 'Intent: no heading\n');
  put(b3, 'work/p/backlog/nohead.claim', 'br-nh\n');
  put(b3, 'work/p/backlog/titled.md', '---\n---\n# Real Title\nIntent: ti\n');
  put(b3, 'work/p/backlog/titled.claim', 'br-titled\n');
  put(b3, 'work/p/backlog/emptyhead.md', '#   \n');
  put(b3, 'work/p/backlog/emptyhead.claim', 'br-eh\n');
  put(b3, 'work/p/backlog/q.md', '# Q\n');
  put(b3, 'work/p/backlog/q.claim', '?\n');
  put(b3, 'work/p/backlog/h.md', '# H\n');
  put(b3, 'work/p/backlog/h.claim', 'HEAD\n');
  put(b3, 'work/p/backlog/unclaimed.md', '# Unclaimed\n');
  put(b3, 'work/p/backlog/par.md', '# Par\nIntent: goal\n');
  put(b3, 'work/p/backlog/kid.md', '# Kid\nIntent: k\nParent: par\n');
  put(b3, 'work/p/backlog/par2.md', '# Par2\nIntent: goal2\n');
  put(b3, 'work/p/backlog/kid2.md', '# Kid2\nIntent: k2\nParent: par2\n');
  put(b3, 'work/p/backlog/done/d1-2026-11-01.md', '# D1\nIntent: old-int\n');
  put(b3, 'work/p/backlog/done/d1-2026-11-02.md', '# D1\nIntent: new-int\n');
  const mScript = `
    import { existsSync, readdirSync, readFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { mutateItem, closeItem, claimedItem, itemIntent, withItemLock } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)};
    const mMissing = mutateItem('p', 'missing', c => ({ ok: true, content: c }));
    const mSame = mutateItem('p', 'a', c => ({ ok: true, content: c }));
    const sameRaw = readFileSync(join(${JSON.stringify(b3)}, 'work/p/backlog/a.md'), 'utf8');
    let lockHeld = false;
    const mNoContent = mutateItem('p', 'a', () => { lockHeld = readdirSync(join(${JSON.stringify(b3)}, '.cache/backlog/p/a')).length > 0; return { ok: true }; });
    const mEdit = mutateItem('p', 'a', c => ({ ok: true, content: c + 'edited\\n' }));
    const lockDirExists = existsSync(join(${JSON.stringify(b3)}, '.cache/backlog/p/a'));
    const cMissing = closeItem('p', 'missing', { date: '2026-11-20', evidence: 'ev' });
    const cTaken = closeItem('p', 'taken', { date: '2026-11-20', evidence: 'ev', checkOwner: o => o ? 'held by ' + o : '' });
    const cExists = closeItem('p', 'already', { date: '2026-11-20', evidence: 'ev' });
    const cOk = closeItem('p', 'a', { date: '2026-11-20', evidence: 'PR 1' });
    const cTodosRefused = closeItem('p', 'tdo', { date: '2026-11-20', evidence: 'ev', refuseOpenTodos: true });
    const tdoStays = existsSync(join(${JSON.stringify(b3)}, 'work/p/backlog/tdo.md'));
    const cTodosForce = closeItem('p', 'tdo', { date: '2026-11-20', evidence: 'ev', refuseOpenTodos: true, force: true });
    const cCleanRefuseOn = closeItem('p', 'clean', { date: '2026-11-20', evidence: 'ev', refuseOpenTodos: true });
    const cUnclaimed = closeItem('p', 'unclaimed', { date: '2026-11-20', evidence: 'PR 2' });
    const cChildren = closeItem('p', 'par', { date: '2026-11-20', evidence: 'ev' });
    const cChildrenForce = closeItem('p', 'par', { date: '2026-11-20', evidence: 'ev', force: true });
    const kid2Closed = closeItem('p', 'kid2', { date: '2026-11-20', evidence: 'ev' });
    const cChildrenDone = closeItem('p', 'par2', { date: '2026-11-20', evidence: 'ev' });
    console.log(JSON.stringify({
      mMissing, mSame, sameRaw, mNoContent, lockHeld, mEdit, lockDirExists, cMissing, cTaken, cExists, cOk, cUnclaimed,
      cTodosRefused, tdoStays, cTodosForce, cCleanRefuseOn,
      cChildren, cChildrenForce, kid2Closed, cChildrenDone,
      ciEmpty: claimedItem('p', ''), ciQ: claimedItem('p', '?'), ciHead: claimedItem('p', 'HEAD'),
      ciNone: claimedItem('p', 'nope'), ciNh: claimedItem('p', 'br-nh'),
      ciTitled: claimedItem('p', 'br-titled'), ciEh: claimedItem('p', 'br-eh'),
      iiOpen: itemIntent('p', 'nohead'), iiDone: itemIntent('p', 'd1'), iiMiss: itemIntent('p', 'none'),
    }));
  `;
  const rM = spawnSync(process.execPath, ['--input-type=module', '-e', mScript], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: b3 }, encoding: 'utf8',
  });
  assert.equal(rM.status, 0, rM.stderr);
  const resM = JSON.parse(rM.stdout.trim());
  assert.deepEqual(resM.mMissing, { ok: false, code: 2, error: 'unknown item missing; run backlog list' });
  assert.equal(resM.mSame.ok, true);
  assert.equal(resM.sameRaw.includes('touched:'), false);
  assert.equal(resM.mNoContent.ok, true);
  assert.equal(resM.lockHeld, true);
  assert.equal(resM.mEdit.ok, true);
  assert.equal(resM.lockDirExists, true);
  assert.deepEqual(resM.cMissing, { ok: false, reason: 'missing' });
  assert.deepEqual(resM.cTaken, { ok: false, reason: 'taken', message: 'held by br-taken' });
  assert.deepEqual(resM.cExists, { ok: false, reason: 'exists' });
  assert.equal(resM.cOk.ok, true);
  assert.equal(resM.cOk.branch, 'br-a');
  assert.equal(resM.cOk.openTodos, 1);
  assert.match(resM.cOk.warn, /^warn: a is kind fix/);
  assert.equal(resM.cUnclaimed.ok, true);
  assert.deepEqual(resM.cTodosRefused, { ok: false, reason: 'todos', todos: 2 });
  assert.equal(resM.tdoStays, true);
  assert.equal(resM.cTodosForce.ok, true);
  assert.equal(resM.cCleanRefuseOn.ok, true);
  assert.deepEqual(resM.cChildren, { ok: false, reason: 'children', children: ['kid'] });
  assert.equal(resM.cChildrenForce.ok, true);
  assert.equal(resM.kid2Closed.ok, true);
  assert.equal(resM.cChildrenDone.ok, true);
  assert.equal(resM.ciEmpty, null);
  assert.equal(resM.ciQ, null);
  assert.equal(resM.ciHead, null);
  assert.equal(resM.ciNone, null);
  assert.deepEqual(resM.ciNh, { id: 'nohead', title: 'nohead', intent: 'no heading' });
  assert.deepEqual(resM.ciTitled, { id: 'titled', title: 'Real Title', intent: 'ti' });
  assert.deepEqual(resM.ciEh, { id: 'emptyhead', title: 'emptyhead', intent: '' });

  const badBank = join(tmp(), 'file-bank');
  put(tmp(), 'unused', 'x');
  spawnSync('touch', [badBank]);
  const lockFailScript = `
    import { withItemLock, mutateItem, closeItem } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)};
    let threw = false, mutThrew = false, closeThrew = false;
    try { withItemLock('p', 'a', () => 'ok'); } catch { threw = true; }
    try { mutateItem('p', 'a', () => ({ ok: true })); } catch { mutThrew = true; }
    try { closeItem('p', 'a', { date: '2026-11-20', evidence: 'ev' }); } catch { closeThrew = true; }
    const open = withItemLock('p', 'a', () => 'ok', { failOpenSetup: true });
    console.log(JSON.stringify({ threw, mutThrew, closeThrew, open }));
  `;
  const rLock = spawnSync(process.execPath, ['--input-type=module', '-e', lockFailScript], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: badBank }, encoding: 'utf8',
  });
  assert.equal(rLock.status, 0, rLock.stderr);
  assert.deepEqual(JSON.parse(rLock.stdout.trim()), { threw: true, mutThrew: true, closeThrew: true, open: 'ok' });
  assert.equal(resM.iiOpen, 'no heading');
  assert.equal(resM.iiDone, 'new-int');
  assert.equal(resM.iiMiss, '');

  assert.equal(okNewId('a'.repeat(60)), true);
  assert.equal(okNewId('a'.repeat(61)), false);
  assert.equal(okNewId('Bad'), false);
  assert.equal(lastChangeMs({}, '## Comments\n- 2026-11-23 08:15 a: hi\n'), new Date(2026, 10, 23, 8, 15).getTime());
  assert.deepEqual(
    [{ id: 'u2', status: '', state: 'idle' }, { id: 'u15', status: '', state: 'in worktree' }, { id: 'u1', status: '', state: 'in review' }].sort(byTaken).map(x => x.id),
    ['u1', 'u15', 'u2']
  );

  const clipped = itemLine({ id: 'x', title: 'T'.repeat(80), drift: 'd'.repeat(45), assignee: 'a'.repeat(30), owner: 'o'.repeat(45) });
  assert.ok(clipped.includes(`[drift: ${'d'.repeat(39)}…]`), clipped);
  assert.ok(clipped.includes(`@${'a'.repeat(23)}…`), clipped);
  assert.ok(clipped.includes(` ${'o'.repeat(39)}…`), clipped);
  assert.ok(clipped.startsWith(`- x: ${'T'.repeat(9)}… `), clipped);
  const exact110 = itemLine({ id: 'x', title: 'T'.repeat(120), status: 'ready' });
  assert.equal(exact110.length, 110);

  const lnk = { branch: 'feat-a', checkout: '/r/.git', linked: '2026-11-01T00:00:00.000Z' };
  const wt = [{ path: '/r/w', branch: 'feat-a', main: false, commitMs: Date.now() }];
  assert.equal(itemState({ status: 'done', done: true }, null, undefined, null).drift, '');
  assert.equal(itemState({ status: 'triage' }, lnk, { pr: 7, prState: 'OPEN', base: 'main', at: new Date().toISOString(), ghOk: true }, wt).drift, 'open PR');
  assert.equal(itemState({ status: 'ready' }, lnk, { pr: 7, prState: 'OPEN', base: 'main', at: new Date().toISOString(), ghOk: true }, wt).drift, 'open PR');
  assert.equal(itemState({ status: 'review' }, lnk, undefined, []).drift, 'worktree missing');
  assert.equal(itemState({ status: '' }, lnk, undefined, []).drift, 'worktree missing');
  assert.equal(itemState({ status: '' }, null, undefined, null).drift, '');

  const b4 = tmp();
  put(b4, 'work/p/backlog/ch.md', '---\nkind: chore\n---\n# Chore\n');
  put(b4, 'work/p/backlog/dc.md', '---\nkind: decision\n---\n# Decision\n');
  put(b4, 'work/p/backlog/ln.md', '---\nstatus: review\n---\n# Linked\n');
  put(b4, 'work/p/backlog/ln.claim', 'feat-ln\ncheckout: /no/such\nlinked: 2026-11-01T00:00:00.000Z\n');
  put(b4, 'work/p/backlog/both.md', '# Both\n');
  put(b4, 'work/p/backlog/done/both-2026-11-20.md', '# Both done\n');
  put(b4, '.cache/backlog-sync.json', JSON.stringify({ 'p/ln': { pr: 42, prState: 'OPEN', base: 'main', at: '2026-11-20T00:00:00.000Z', ghOk: true } }));
  const b4Script = `
    import { items, deriveLane } from ${JSON.stringify(new URL('./backlog.mjs', import.meta.url).href)};
    console.log(JSON.stringify({
      items: items('p').sort((x, y) => x.id.localeCompare(y.id)),
      laneDef: deriveLane('p'),
      laneReady: deriveLane('p', { intent: 'x' }),
      laneBoth: deriveLane('p', { intent: 'x', waitsOn: 'both' }),
    }));
  `;
  const r4 = spawnSync(process.execPath, ['--input-type=module', '-e', b4Script], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: b4 }, encoding: 'utf8',
  });
  assert.equal(r4.status, 0, r4.stderr);
  const res4 = /** @type {{ items: Array<{ id: string, kind: string, dispatch: string, reason: string, drift: string, cachedAt: string, checkout: string, linked: string, pr?: number, state?: string }>, laneDef: string, laneReady: string, laneBoth: string }} */ (JSON.parse(r4.stdout.trim()));
  const by4 = Object.fromEntries(res4.items.map(x => [x.id, x]));
  assert.equal(by4.ch.kind, 'chore');
  assert.equal(by4.ch.dispatch, '');
  assert.equal(by4.ch.reason, '');
  assert.equal(by4.ch.drift, '');
  assert.equal(by4.ch.cachedAt, '');
  assert.equal(by4.ch.checkout, '');
  assert.equal(by4.ch.linked, '');
  assert.equal(by4.dc.kind, 'decision');
  assert.equal(by4.ln.pr, 42);
  assert.equal(by4.ln.state, 'in review');
  assert.equal(by4.ln.checkout, '/no/such');
  assert.equal(by4.ln.linked, '2026-11-01T00:00:00.000Z');
  assert.equal(res4.laneDef, 'triage');
  assert.equal(res4.laneReady, 'ready');
  assert.equal(res4.laneBoth, 'todo');
});

test('itemLine and formatShow: display <key> <title> when key is present and title alone without key', () => {
  assert.equal(itemLine({ id: 'do-x', key: 'LBF-42', title: 'Do x', kind: 'fix', status: 'ready' }), '- LBF-42 Do x [fix] [ready]');
  assert.equal(itemLine({ id: 'do-x', key: 'LBF-42', title: 'Do it differently' }), '- LBF-42 Do it differently');
  assert.equal(itemLine({ id: 'x', key: 'LBF-42', title: 'T'.repeat(120), status: 'ready' }).length, 110);
  const clippedKey = itemLine({ id: 'x', key: 'LBF-42', title: 'T'.repeat(80), drift: 'd'.repeat(45), assignee: 'a'.repeat(30), owner: 'o'.repeat(45) });
  assert.ok(clippedKey.startsWith(`- LBF-42 ${'T'.repeat(9)}… `), clippedKey);
  assert.equal(formatShow('---\nkey: LBF-42\nkind: feat\nstatus: ready\n---\n# My Item\nIntent: ship\n', 'my-item'), '---\nkey: LBF-42\nkind: feat\nstatus: ready\n---\n# LBF-42 My Item\nIntent: ship\n');
  assert.equal(formatShow('---\nkind: feat\nstatus: ready\n---\n# My Item\nIntent: ship\n', 'my-item'), '---\nkind: feat\nstatus: ready\n---\n# My Item\nIntent: ship\n');
});

test('key helpers (projectKeyPrefix, nextKeyNum, resolveItemId, backfillKeys, withKeyLock) and readProjectItems/items key', () => {
  const b = tmp();
  put(b, 'knowledge/custom-proj/overview.md', '# Custom\n\n## Aliases\nKey prefix: CP\n');
  put(b, 'knowledge/bad-prefix/overview.md', '# Bad\n\n## Aliases\n- Key prefix: bad\n');
  put(b, 'knowledge/luna-bank-framework/overview.md', '# LBF\n');
  put(b, 'work/custom-proj/backlog/done/a-2026-11-01.md', '---\nkind: fix\nkey: CP-5\n---\n# A old\n');
  put(b, 'work/custom-proj/backlog/done/a-2026-11-02.md', '---\nkind: feat\nkey: CP-2\n---\n# A mid\n');
  put(b, 'work/custom-proj/backlog/done/a-2026-11-03.md', '---\nkind: decision\n---\n# A new\n');
  put(b, 'work/custom-proj/backlog/README.md', '# Readme\n');
  put(b, 'work/custom-proj/backlog/notes.txt', 'plain text\n');
  mkdirSync(join(b, 'work/custom-proj/backlog/dir.md'), { recursive: true });
  put(b, 'work/custom-proj/backlog/z-no-created.md', '# No Created\n');
  put(b, 'work/custom-proj/backlog/open-first.md', '---\ncreated: 2026-11-02\n---\n# Open First\n');
  put(b, 'work/custom-proj/backlog/open-second.md', '---\ncreated: 2026-11-01\n---\n# Open Second\n');
  put(b, 'work/custom-proj/backlog/open-keyed.md', '---\nkey: CP-3\ncreated: 2026-11-03\n---\n# Open Keyed\n');

  const mod = new URL('./backlog.mjs', import.meta.url).href;
  const script = `
    import { existsSync } from 'node:fs';
    import { join } from 'node:path';
    import { projectKeyPrefix, nextKeyNum, resolveItemId, backfillKeys, withKeyLock, readProjectItems, items } from ${JSON.stringify(mod)};
    const bank = process.env.MEMORY_BANK;
    const pCustom = projectKeyPrefix('custom-proj');
    const pBad = projectKeyPrefix('bad-prefix');
    const pDerived = projectKeyPrefix('luna-bank-framework');
    const pSolo = projectKeyPrefix('solo');
    const nextBefore = nextKeyNum('custom-proj');
    const nextEmpty = nextKeyNum('empty-proj');
    const lockOk = withKeyLock('custom-proj', () => existsSync(join(bank, '.cache', 'backlog', 'custom-proj', '_key')));
    const resById = resolveItemId('custom-proj', 'open-keyed');
    const resByKey = resolveItemId('custom-proj', 'cp-3');
    const resNull = resolveItemId('custom-proj', null);
    const resEmpty = resolveItemId('custom-proj', '');
    const resReadme = resolveItemId('custom-proj', 'CP-99');
    const resMissingProj = resolveItemId('no-proj', 'CP-1');
    const assigned = backfillKeys('custom-proj', 'CP');
    const nextAfter = nextKeyNum('custom-proj');
    const projItems = readProjectItems('custom-proj');
    const openItems = items('custom-proj', { states: false });
    console.log(JSON.stringify({
      pCustom, pBad, pDerived, pSolo, nextBefore, nextEmpty, lockOk,
      resById, resByKey, resNull, resEmpty, resReadme, resMissingProj,
      assigned, nextAfter,
      aKind: projItems.find(x => x.id === 'a')?.kind,
      keyedItemKey: openItems.find(x => x.id === 'open-keyed')?.key,
    }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: tmp(), env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim());
  assert.deepEqual(out.pCustom, { ok: true, prefix: 'CP' });
  assert.equal(out.pBad.ok, false);
  assert.match(out.pBad.error, /invalid Key prefix 'bad'/);
  assert.deepEqual(out.pDerived, { ok: true, prefix: 'LBF' });
  assert.equal(out.pSolo.ok, false);
  assert.match(out.pSolo.error, /cannot derive 2-6 letter key prefix/);
  assert.equal(out.nextBefore, 6);
  assert.equal(out.nextEmpty, 1);
  assert.equal(out.lockOk, true);
  assert.equal(out.resById, 'open-keyed');
  assert.equal(out.resByKey, 'open-keyed');
  assert.equal(out.resNull, null);
  assert.equal(out.resEmpty, null);
  assert.equal(out.resReadme, null);
  assert.equal(out.resMissingProj, null);
  assert.deepEqual(out.assigned, [
    { id: 'z-no-created', key: 'CP-6' },
    { id: 'open-second', key: 'CP-7' },
    { id: 'open-first', key: 'CP-8' },
  ]);
  assert.equal(out.nextAfter, 9);
  assert.equal(out.aKind, 'decision');
  assert.equal(out.keyedItemKey, 'CP-3');
});

test('property: slug is idempotent', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const x = genSlugInput(rng);
    const once = slug(x);
    const twice = slug(once);
    assert.equal(twice, once, propMsg(PROP_SEED, i, x, 'slug not idempotent'));
  }
});

test('property: slug output matches ^ITEM_ID$ or is empty string', () => {
  const rng = makeRng(PROP_SEED);
  const re = new RegExp(`^${ITEM_ID}$`);
  for (let i = 0; i < PROP_ITERS; i++) {
    const x = genSlugInput(rng);
    const out = slug(x);
    assert.ok(out === '' || re.test(out), propMsg(PROP_SEED, i, { x, out }, 'slug output invalid'));
  }
});

test('property: slug length <= ID_MAX', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const x = genSlugInput(rng);
    const out = slug(x);
    assert.ok(out.length <= ID_MAX, propMsg(PROP_SEED, i, { x, len: out.length }, `slug length > ${ID_MAX}`));
  }
});

test('formatShow: clipBytes with max < 15 clips to max without suffix or infinite loop', () => {
  const doc = '# T\n## Notes\n' + 'a'.repeat(20) + '\n';
  assert.equal(formatShow(doc, 'id', { maxNotesBytes: 14 }).split('## Notes\n')[1].trim(), 'a'.repeat(14));
  assert.equal(formatShow(doc, 'id', { maxNotesBytes: 1 }), '#\n## Notes\na\n');
  assert.equal(formatShow(doc, 'id', { maxNotesBytes: 0 }), '\n## Notes\n\n');
  assert.equal(formatShow(doc, 'id', { maxNotesBytes: -1 }), '\n## Notes\n\n');
  const utf8Doc = '# T\n## Notes\n' + 'é'.repeat(5) + '\n';
  assert.equal(formatShow(utf8Doc, 'id', { maxNotesBytes: 1 }), '#\n## Notes\n\n');
  const commentDoc = '# T\n## Comments\n- 1234567890\n';
  assert.equal(formatShow(commentDoc, 'id', { maxCommentBytes: 5 }), '# T\n## Comments\n- 123\n');
});

test('doneFinishedAt & groupDoneItems: newest finish first, group by parent finish, open parent uses newest child, no-parent one group each', async () => {
  const mod = await import('./backlog.mjs');
  assert.equal(typeof mod.doneFinishedAt, 'function');
  assert.equal(typeof mod.groupDoneItems, 'function');

  const touchedSameDay = new Date(2026, 11, 5, 12, 30, 0).toISOString();
  const sameDay = mod.doneFinishedAt('2026-12-05', touchedSameDay);
  assert.deepEqual(sameDay, { finishedAt: touchedSameDay, dateOnly: false });

  const drifted = mod.doneFinishedAt('2026-12-03', touchedSameDay);
  assert.deepEqual(drifted, { finishedAt: '2026-12-03', dateOnly: true });

  const missing = mod.doneFinishedAt('2026-12-03', '');
  assert.deepEqual(missing, { finishedAt: '2026-12-03', dateOnly: true });

  const items = [
    { id: 'c1', parent: 'p-open', finishedAt: '2026-12-05T04:00:00.000Z', finishedDateOnly: false },
    { id: 'c2', parent: 'p-open', finishedAt: '2026-12-05T06:00:00.000Z', finishedDateOnly: false },
    { id: 'solo-mid', parent: '', finishedAt: '2026-12-05T05:00:00.000Z', finishedDateOnly: false },
    { id: 'c3', parent: 'p-closed', finishedAt: '2026-12-04T10:00:00.000Z', finishedDateOnly: false },
    { id: 'p-closed', parent: '', finishedAt: '2026-12-05T07:00:00.000Z', finishedDateOnly: false },
    { id: 'solo-old', parent: '', finishedAt: '2026-12-02', finishedDateOnly: true },
  ];
  const groups = mod.groupDoneItems(items, new Set(['p-open']));
  assert.deepEqual(
    groups.map((/** @type {any} */ g) => ({ key: g.key, parentOpen: g.parentOpen, finishedAt: g.finishedAt, ids: g.items.map((/** @type {any} */ x) => x.id) })),
    [
      { key: 'p-closed', parentOpen: false, finishedAt: '2026-12-05T07:00:00.000Z', ids: ['p-closed'] },
      { key: 'p-closed', parentOpen: false, finishedAt: '2026-12-05T07:00:00.000Z', ids: ['c3'] },
      { key: 'p-open', parentOpen: true, finishedAt: '2026-12-05T06:00:00.000Z', ids: ['c2', 'c1'] },
      { key: 'solo-mid', parentOpen: false, finishedAt: '2026-12-05T05:00:00.000Z', ids: ['solo-mid'] },
      { key: 'solo-old', parentOpen: false, finishedAt: '2026-12-02', ids: ['solo-old'] },
    ],
  );
});

test('donePr & items todoDone/todoTotal: extracts PR from Done line and counts checked/total todos', async () => {
  const mod = await import('./backlog.mjs');
  assert.equal(typeof mod.donePr, 'function');
  assert.equal(mod.donePr('# T\nDone: PR 858 merged 2026-12-05, branch b\n'), 858);
  assert.equal(mod.donePr('# T\nDone: first\nDone: PR #42 merged\n'), 42);
  assert.equal(mod.donePr('# T\nDone: closed by hand\n'), null);

  const bank = tmp();
  put(bank, 'work/p/backlog/counts.md', '---\ncreated: 2026-12-05\nstatus: running\n---\n# Counts\nTodo:\n- [x] one\n- [X] two\n- [ ] three\n');
  put(bank, 'work/p/backlog/empty.md', '---\ncreated: 2026-12-05\nstatus: triage\n---\n# Empty\n');
  const res = spawnSync(process.execPath, ['-e', `
    import('./bin/entity/backlog.mjs').then(m => {
      const list = m.items('p', { states: false });
      console.log(JSON.stringify(list.map(x => ({ id: x.id, todoDone: x.todoDone, todoTotal: x.todoTotal }))));
    });
  `], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout.trim());
  const counts = parsed.find((/** @type {any} */ x) => x.id === 'counts');
  const empty = parsed.find((/** @type {any} */ x) => x.id === 'empty');
  assert.deepEqual(counts, { id: 'counts', todoDone: 2, todoTotal: 3 });
  assert.deepEqual(empty, { id: 'empty', todoDone: 0, todoTotal: 0 });
});
