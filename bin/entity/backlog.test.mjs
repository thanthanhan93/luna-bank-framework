import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmp, mkput } from '../testkit.mjs';
import { ITEM_ID, okId, slug, byTaken, itemLine, itemRel, bdirRel, backlogOf, parentOf, doneLine } from './backlog.mjs';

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
