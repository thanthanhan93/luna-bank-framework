import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { put, g, runT as run, flow } from './testkit.mjs';

const todosC = (b, id) => run(b, 'curate', 'todos', '--run', id);
const inTodo = d => {
  const fin = join(d, 'dedup-in-todo.json');
  if (!existsSync(fin)) {
    writeFileSync(fin, JSON.stringify([
      { id: '2026-01-01-0100-a.md:2:2', claim: 'do the thing (backlog item-x)', tag: 'item-x', scope: 'p' },
      { id: '2026-01-01-0300-stub-cccc3333.md:2:2', claim: 'do the thing (backlog item-x)', tag: 'item-x', scope: 'p' }
    ]));
  }
  return JSON.parse(readFileSync(fin, 'utf8'));
};
const wTodo = (d, a) => writeFileSync(join(d, 'dedup-todo.json'), JSON.stringify(a));
const item = (b, id) => readFileSync(join(b, `work/p/backlog/${id}.md`), 'utf8');

test('todos: appends to open item', () => {
  const { b, id, d, A, C } = flow();
  put(b, 'work/p/backlog/item-x.md', '---\ncreated: 2026-01-01\n---\n# X\nIntent:\nTodo:\n', 0);
  const ids = inTodo(d).map(x => x.id); assert.equal(ids.length, 2);
  wTodo(d, [{ target: 'item-x', claims: ids }]);
  const r = todosC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const it = item(b, 'item-x');
  assert.ok(it.includes(`- [ ] do the thing (src: ${A})`)); assert.ok(it.includes(`- [ ] do the thing (src: ${C})`)); // tag stripped from claim
  assert.equal((it.match(/- \[ \]/g) || []).length, 2);
  const done = JSON.parse(readFileSync(join(d, 'todos-done.json'), 'utf8')); assert.deepEqual(done.map(x => x.outcome), ['todo', 'todo']);
  assert.equal(todosC(b, id).status, 0); assert.equal(item(b, 'item-x'), it); // rerun after a cancelled run: no duplicate Todo line
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
});

test('todos: new creates item', () => {
  const { b, id, d, A } = flow();
  wTodo(d, [{ target: 'new', title: 'Fresh idea', intent: 'Fresh idea needs doing because X breaks; do Y.', claims: inTodo(d).map(x => x.id) }]);
  const r = todosC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const it = item(b, 'fresh-idea');
  assert.match(it, /^# Fresh idea$/m); assert.match(it, new RegExp(`^source: ${A.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(it, /^Intent: Fresh idea needs doing because X breaks; do Y\.$/m);
  assert.equal((it.match(/^- \[ \] do the thing \(src: /gm) || []).length, 2); assert.doesNotMatch(it, /follow-up/);
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md')));
  assert.equal(todosC(b, id).status, 0); assert.equal(item(b, 'fresh-idea'), it); // rerun reuses the item, no duplicate lines
});

test('todos: new without intent is rejected', () => {
  const { b, id, d } = flow(), ids = inTodo(d).map(x => x.id);
  wTodo(d, [{ target: 'new', title: 'Fresh idea', claims: ids }]);
  const r = todosC(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /needs an intent/);
  assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md')));
  assert.ok(!existsSync(join(d, 'todos-done.json')));
});

test('todos: new with intent equal to title is rejected', () => {
  const { b, id, d } = flow(), ids = inTodo(d).map(x => x.id);
  wTodo(d, [{ target: 'new', title: 'Fresh idea', intent: 'fresh idea', claims: ids }]);
  const r = todosC(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /adds more than the title or claim/);
  assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md')));
  assert.ok(!existsSync(join(d, 'todos-done.json')));
});

test('todos: new with intent equal to a claim is rejected', () => {
  const { b, id, d } = flow(), ids = inTodo(d).map(x => x.id);
  wTodo(d, [{ target: 'new', title: 'Fresh idea', intent: 'do the thing', claims: ids }]);
  const r = todosC(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /adds more than the title or claim/);
  assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md')));
  assert.ok(!existsSync(join(d, 'todos-done.json')));
});

test('todos: new with intent equal to a claim plus trailing punctuation is rejected', () => {
  const { b, id, d } = flow(), ids = inTodo(d).map(x => x.id);
  wTodo(d, [{ target: 'new', title: 'Fresh idea', intent: 'Do the thing.', claims: ids }]);
  const r = todosC(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /adds more than the title or claim/);
  assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md')));
  assert.ok(!existsSync(join(d, 'todos-done.json')));
});

test('todos: new from a closed-item tag records follow-up', () => {
  const { b, id, d } = flow(); put(b, 'work/p/backlog/done/item-x-2026-10-01.md', 'closed\n', 0);
  wTodo(d, [{ target: 'new', title: 'Fresh idea', intent: 'Fresh idea needs doing because X breaks; do Y.', claims: inTodo(d).map(x => x.id) }]);
  assert.equal(todosC(b, id).status, 0);
  assert.equal((item(b, 'fresh-idea').match(/ \(follow-up of item-x\) \(src: /g) || []).length, 2);
});

test('todos: drop never appended', () => {
  const { b, id, d } = flow(); put(b, 'work/p/backlog/done/item-x-2026-10-01.md', 'closed\n', 0);
  const ids = inTodo(d).map(x => x.id);
  wTodo(d, [{ target: 'drop', claims: [ids[0]] }, { target: 'item-x', claims: [ids[1]] }]); // closed id target behaves like drop
  const r = todosC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md'))); assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md')));
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'todos-done.json'), 'utf8')).map(x => x.outcome), ['todo-closed', 'todo-closed']);
  assert.match(r.stdout, /^todo-closed item-x: do the thing \(src: /m); assert.doesNotMatch(r.stdout, /^todo item-x/m);
});

test('todos: id-set failure exit 1, nothing written', () => {
  const { b, id, d } = flow(), ids = inTodo(d).map(x => x.id);
  put(b, 'work/p/backlog/item-x.md', '---\ncreated: 2026-01-01\n---\n# X\nIntent:\nTodo:\n', 0);
  const before = item(b, 'item-x');
  for (const out of [[{ target: 'item-x', claims: [ids[0]] }, { target: 'new', title: 'Fresh idea', intent: 'Fresh idea needs doing because X breaks; do Y.', claims: [] }], [{ target: 'item-x', claims: [...ids, ids[0]] }], [{ target: 'item-x', claims: [...ids, 'ghost:1:1'] }]]) {
    wTodo(d, out);
    const r = todosC(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-todo: (lost|duplicate|invented) id /m);
    assert.equal(item(b, 'item-x'), before); assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md'))); assert.ok(!existsSync(join(d, 'todos-done.json')));
  }
  rmSync(join(d, 'dedup-todo.json')); assert.equal(todosC(b, id).status, 1);
  wTodo(d, [{ target: 'nope', claims: ids }]); assert.match(todosC(b, id).stdout, /unknown backlog item 'nope'/);
  wTodo(d, [{ target: 'new', claims: ids }]); assert.match(todosC(b, id).stdout, /needs a title/);
  wTodo(d, [{ target: 'new', title: '', claims: ids }]); assert.match(todosC(b, id).stdout, /needs a title/);
  assert.equal(item(b, 'item-x'), before);
});
