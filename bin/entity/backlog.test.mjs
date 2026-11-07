import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmp, mkput } from '../testkit.mjs';
import { ITEM_ID, okId, slug, byTaken, itemLine, itemRel, bdirRel, backlogOf, parentOf, doneLine, itemState } from './backlog.mjs';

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

test('byTaken: taken first, then id order', () => {
  const xs = [{ id: 'b', owner: '' }, { id: 'z', owner: 'br' }, { id: 'a', owner: '' }, { id: 'c', owner: 'br' }];
  assert.deepEqual(xs.sort(byTaken).map(x => x.id), ['c', 'z', 'a', 'b']);
});

test('itemLine: title only when it differs from the id; tags in fixed order', () => {
  const base = { id: 'do-x', title: 'Do X', owner: '', blocked: false, parked: false, trigger: '' };
  assert.equal(itemLine(base), '- do-x');
  assert.equal(itemLine({ ...base, title: 'Do it differently' }), '- do-x: Do it differently');
  assert.equal(itemLine({ ...base, owner: 'feat-a', blocked: true }), '- do-x  [taken: feat-a] [blocked]');
  assert.equal(itemLine({ ...base, parked: true, trigger: 'ready' }), '- do-x [parked: when ready]');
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
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { items } from ${JSON.stringify(href)}; console.log(JSON.stringify([items('p').map(({ body, ...x }) => x).sort((x, y) => x.id.localeCompare(y.id)), items('none')]))`], {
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
