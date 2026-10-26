import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { companionProblems, summaryLines, appendTodo } from './curate.mjs';
import { put, g, runT as run, stub, runId, KN, rep, verify, flow, commitC } from './testkit.mjs';

const touch = (b, rel, ms) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); if (!existsSync(f)) writeFileSync(f, KN()); utimesSync(f, ms / 1000, ms / 1000); };

const started = d => JSON.parse(readFileSync(join(d, 'units.json'), 'utf8')).started;

test('verify: new note written after started passes; unreported knowledge file does not halt', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); touch(b, 'knowledge/p/sneaky.md', started(d) + 5000);
  rep(d, 'w1', {});
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /^verified 1 reports$/m);
  assert.ok(!existsSync(join(d, 'staged.json'))); assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
});

test('verify: false receipt when new/updated note missing or mtime before started', () => {
  const { b, id, d } = flow();
  rep(d, 'w1', {}); // note absent
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: new p\/note-one but knowledge\/p\/note-one\.md not written during run/);
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: new p\/note-one but .* not written during run/);
  rep(d, 'w1', { status: 'updated' }); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: updated/);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
});

test('verify: dup/already-in-bank naming a note touched after started fails; untouched passes; absent path passes', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'dup' }); assert.equal(verify(b, id).status, 0);
  rep(d, 'w1', { status: 'already-in-bank' }); assert.equal(verify(b, id).status, 0);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: already-in-bank p\/note-one but knowledge\/p\/note-one\.md changed during run/);
  rep(d, 'w1', { status: 'dup' }); assert.match(verify(b, id).stdout, /false receipt: dup .* changed during run/);
  rmSync(join(b, 'knowledge/p/note-one.md')); assert.equal(verify(b, id).status, 0);
});

test('verify: dup naming a note written by another report of the same run passes', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', {}); rep(d, 'w2', { slug: 'p/other-slug', status: 'dup' });
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rep(d, 'w1', { status: 'updated' }); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rep(d, 'w1', { slug: 'p/unrelated', path: 'knowledge/p/unrelated.md' }); touch(b, 'knowledge/p/unrelated.md', started(d) + 5000); // writer for another path does not cover it
  r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: dup p\/other-slug but knowledge\/p\/note-one\.md changed during run/);
  rmSync(join(d, 'writer', 'w1.json')); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: dup .* changed during run/); // no writer report at all
});

test('verify: invalidated with missing file fails; with file touched passes', () => {
  const { b, id, d } = flow();
  repArr(d, 'w1', [INV, NEW1]); touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: invalidated p\/old but knowledge\/p\/old\.md not written during run/);
  touch(b, 'knowledge/p/old.md', started(d) + 5000); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: units.json without started fails (older run dir); malformed started too', () => {
  const { b, id, d } = flow(), f = join(d, 'units.json'), u = JSON.parse(readFileSync(f, 'utf8'));
  for (const bad of [undefined, 'x', null]) { writeFileSync(f, JSON.stringify({ ...u, started: bad })); const r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stderr, /run predates verify; rerun curate prep/); }
});

const repArr = (d, name, a) => { mkdirSync(join(d, 'writer'), { recursive: true }); writeFileSync(join(d, 'writer', `${name}.json`), JSON.stringify(a)); };

const INV = { slug: 'p/old', status: 'invalidated', path: 'knowledge/p/old.md', summary: 'old fact invalid', src: ['2026-01-01-0100-a.md'] };

const NEW1 = { slug: 'p/note-one', status: 'new', path: 'knowledge/p/note-one.md', summary: 'adds note one', src: ['2026-01-01-0100-a.md'] };

const RT = { slug: 'p/note-one', status: 'dup', path: null, summary: 'retarget: p/other better home', src: ['2026-01-01-0100-a.md'] };

test('verify: invalidated report without companion fails; with companion in same file passes', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/old.md', KN(), 0);
  repArr(d, 'w1', [INV]);
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invalidated p\/old has no companion report/); assert.match(r.stdout, /verify failed/);
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  repArr(d, 'w1', [INV, NEW1]); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  repArr(d, 'w1', [INV, { ...NEW1, path: INV.path }]); // same path is not a companion
  assert.match(verify(b, id).stdout, /invalidated p\/old has no companion report/);
});

test('verify: retarget without report for target note fails; with it passes', () => {
  const { b, id, d } = flow();
  repArr(d, 'w1', [RT]);
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /retarget p\/note-one -> p\/other has no report for knowledge\/p\/other\.md/); assert.match(r.stdout, /verify failed/);
  put(b, 'knowledge/p/other.md', KN(), 0);
  repArr(d, 'w1', [RT]); repArr(d, 'w2', [{ ...NEW1, slug: 'p/other', path: 'knowledge/p/other.md' }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: invalidated companion must be in the same file', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/old.md', KN(), 0); put(b, 'knowledge/p/note-one.md', KN(), 0);
  repArr(d, 'w1', [INV]); repArr(d, 'w2', [NEW1]); // sibling writer, same src, other file
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invalidated p\/old has no companion report/);
  put(b, 'knowledge/p/old2.md', KN(), 0);
  repArr(d, 'w1', [INV]); repArr(d, 'w2', [{ ...INV, slug: 'p/old2', path: 'knowledge/p/old2.md' }]); // two invalidated, other files, same src
  r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invalidated p\/old has no companion report/); assert.match(r.stdout, /invalidated p\/old2 has no companion report/);
});

test('verify: retarget token tolerates trailing punctuation, must be scope/slug', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/b.md', KN(), 0);
  repArr(d, 'w1', [{ ...RT, summary: 'retarget: p/b.' }]); repArr(d, 'w2', [{ ...NEW1, slug: 'p/b', path: 'knowledge/p/b.md' }]);
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  repArr(d, 'w1', [{ ...RT, summary: 'retarget: b' }]);
  r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /retarget p\/note-one: target 'b' must be <scope>\/<slug>/);
});

test('companionProblems: pure checks (arg: one array of reports per writer file)', () => {
  assert.deepEqual(companionProblems([[INV, NEW1]]), []);
  assert.deepEqual(companionProblems([[INV, { ...NEW1, status: 'already-in-bank', path: null }]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, { ...NEW1, path: INV.path }]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, { slug: 'p/x', status: 'dup', path: null, summary: 's', src: ['a.md'] }]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, { ...INV, slug: 'p/old2', path: 'knowledge/p/old2.md' }]]).length, 2); // invalidated is not a companion
  assert.deepEqual(companionProblems([[INV], [NEW1]]), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV], [{ ...INV, slug: 'p/x', path: 'knowledge/p/x.md' }]]).length, 2);
  assert.deepEqual(companionProblems([[INV, { ...NEW1, src: ['other.md'] }]]), []); // same-file companion needs no shared src
  assert.deepEqual(companionProblems([[RT]]), ['retarget p/note-one -> p/other has no report for knowledge/p/other.md']);
  assert.deepEqual(companionProblems([[RT], [{ ...NEW1, path: 'knowledge/p/other.md' }]]), []);
  assert.deepEqual(companionProblems([[{ ...RT, summary: 'retarget: p/other.' }], [{ ...NEW1, path: 'knowledge/p/other.md' }]]), []);
  assert.deepEqual(companionProblems([[{ ...RT, summary: 'retarget: other' }]]), ["retarget p/note-one: target 'other' must be <scope>/<slug>"]);
  assert.deepEqual(companionProblems([[{ ...RT, summary: 'retarget:' }]]), ["retarget p/note-one: target '' must be <scope>/<slug>"]);
  assert.deepEqual(companionProblems([[null, 3]]), []);
});

test('companionProblems: retarget report does not satisfy itself', () => {
  const self = { status: 'dup', path: 'knowledge/p/t.md', summary: 'retarget: p/t', slug: 't', src: ['l.md'] };
  assert.deepEqual(companionProblems([[self]]), ['retarget t -> p/t has no report for knowledge/p/t.md']);
  assert.deepEqual(companionProblems([[self], [{ ...NEW1, path: 'knowledge/p/t.md' }]]), []);
});

test('companionProblems: non-writing companion must name an existing note', () => {
  const dup = { slug: 'p/x', status: 'dup', path: 'knowledge/p/x.md', summary: 's', src: ['a.md'] };
  assert.deepEqual(companionProblems([[INV, dup]], () => false), ['invalidated p/old has no companion report']);
  assert.deepEqual(companionProblems([[INV, dup]], () => true), []);
  assert.deepEqual(companionProblems([[INV, { ...dup, status: 'new' }]], () => false), []); // WRITES status: stage's false-receipt check covers it
});

test('verify: bad report schema, writer report validation', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  rep(d, 'w1', { status: 'weird' }); assert.match(verify(b, id).stdout, /status 'weird' not in new\|updated\|invalidated\|dup\|already-in-bank/);
  rep(d, 'w1', { src: [] }); assert.match(verify(b, id).stdout, /src must be a non-empty array/);
  rep(d, 'w1', { path: 'knowledge/p/a/b.md' }); assert.match(verify(b, id).stdout, /path .* must be knowledge/);
});

test('verify: success writes summary, index untouched, rerun ok', () => {
  const { b, id, d, A, B, C } = flow();
  put(b, 'unrelated.txt', 'dirty\n', 0);
  const r0 = run(b, 'curate', 'prep', '--project', 'p'); // second run
  const d2 = join(b, '.cache/curate', runId(r0.stdout));
  writeFileSync(join(d2, 'batch-1.json'), readFileSync(join(d, 'batch-1.json')));
  const id2 = runId(r0.stdout); assert.equal(run(b, 'curate', 'validate', '--run', id2).status, 0);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d2, 'w1', { src: [A] });
  const r = verify(b, id2);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^new p\/note-one: adds note one \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(r.stdout, /^todo item-x: do the thing \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(r.stdout, /^todo item-x: do the thing \(src: 2026-01-01-0300-stub-cccc3333\.md\)$/m);
  assert.equal(readFileSync(join(d2, 'summary.txt'), 'utf8').trim().split('\n').length, 3);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), ''); // stage no longer touches the index
  assert.match(r.stdout, /^verified 1 reports$/m); assert.ok(!existsSync(join(d2, 'staged.json')));
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md'))); // verify never writes backlog
  assert.equal(verify(b, id2).status, 0); // idempotent
  assert.doesNotMatch(g(b, 'diff', '--cached', '--name-only'), /unrelated/);
  writeFileSync(join(b, 'unrelated.txt'), 'dirty\n');
  assert.equal(verify(b, id2).status, 0);
});

test('verify: todo whose target exists only in backlog/done/ is reported todo-closed', () => {
  const { b, id, d } = flow();
  put(b, 'work/p/backlog/done/item-x-2026-10-01.md', 'closed\n', 0);
  rep(d, 'w1', {}); touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const A = '2026-01-01-0100-a.md', line = `todo-closed item-x: do the thing (src: ${A})`;
  assert.doesNotMatch(r.stdout, /^todo item-x:/m); assert.match(r.stdout, new RegExp(`^${line.replace(/[().]/g, '\\$&')}$`, 'm'));
  assert.ok(readFileSync(join(d, 'summary.txt'), 'utf8').split('\n').includes(line));
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md')));
  assert.match(r.stdout, /^verified 1 reports$/m);
  const c = commitC(b, id); assert.equal(c.status, 0, c.stdout + c.stderr); // commit body matches summary.txt
  const body = g(b, 'log', '-1', '--format=%b').split('\n');
  assert.ok(body.includes(line)); assert.ok(!body.some(l => /^todo item-x:/.test(l))); assert.ok(body.some(l => l.includes(`${A} -> knowledge:p/note-one, todo-closed:item-x`)));
});

test('summaryLines: closed set prints todo-closed, others todo; default set is empty', () => {
  const todos = [{ target: 'a', claim: 'c1', log: 'l1.md' }, { target: 'b', claim: 'c2', log: 'l2.md' }];
  assert.deepEqual(summaryLines([], todos, new Set(['b'])), ['todo a: c1 (src: l1.md)', 'todo-closed b: c2 (src: l2.md)']);
  assert.deepEqual(summaryLines([], todos), ['todo a: c1 (src: l1.md)', 'todo b: c2 (src: l2.md)']);
});

// --- verify --dedup ---
const dedupV = (b, id) => run(b, 'curate', 'verify', '--run', id, '--dedup');
const dedupIn = d => JSON.parse(readFileSync(join(d, 'dedup-in-fact.json'), 'utf8'));
const wDedup = (d, kind, a) => writeFileSync(join(d, `dedup-${kind}.json`), JSON.stringify(a));

test('verify --dedup: lost id', () => {
  const { b, id, d } = flow(), ids = dedupIn(d).map(x => x.id);
  assert.ok(ids.length >= 1);
  wDedup(d, 'fact', [{ target: 'p/note-one', claims: ids.slice(1) }]);
  const r = dedupV(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-fact: .*lost.*2026-01-01-0100-a\.md/m);
});

test('verify --dedup: duplicate id', () => {
  const { b, id, d } = flow(), ids = dedupIn(d).map(x => x.id);
  wDedup(d, 'fact', [{ target: 'p/note-one', claims: ids }, { target: 'p/note-two', claims: [ids[0]] }]);
  const r = dedupV(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-fact: .*duplicate.*2026-01-01-0100-a\.md/m);
});

test('verify --dedup: invented id', () => {
  const { b, id, d } = flow(), ids = dedupIn(d).map(x => x.id);
  wDedup(d, 'fact', [{ target: 'p/note-one', claims: [...ids, 'nope.md:1:1'] }]);
  const r = dedupV(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-fact: .*invented.*nope\.md:1:1/m);
});

test('verify --dedup: unknown scope', () => {
  const { b, id, d } = flow(), ids = dedupIn(d).map(x => x.id);
  wDedup(d, 'fact', [{ target: 'ghost/note-one', claims: ids }]);
  let r = dedupV(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-fact: .*unknown scope.*ghost/m);
  wDedup(d, 'fact', [{ target: 'p/note-one', claims: ids, scope_changed: 'p -> ghost' }]);
  r = dedupV(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-fact: .*unknown scope.*ghost/m);
  const L = [{ id: 'l.md:1:1', scope: 'p', claim: 'c' }];
  wDedup(d, 'fact', [{ target: 'p/note-one', claims: ids }]); wDedup(d, 'lesson', [{ target: 'rules/ghost/x.md', claims: ['l.md:1:1'] }]);
  writeFileSync(join(d, 'dedup-in-lesson.json'), JSON.stringify(L));
  r = dedupV(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-lesson: .*unknown scope.*ghost/m);
});

test('verify --dedup: ok exit 0', () => {
  const { b, id, d } = flow(), ids = dedupIn(d).map(x => x.id);
  mkdirSync(join(b, 'knowledge/q'), { recursive: true });
  wDedup(d, 'fact', [{ target: 'p/note-one', claims: ids.slice(0, 1) }, ...ids.slice(1).map(i => ({ target: 'global/new-slug', claims: [i], scope_changed: 'p -> global' }))]);
  writeFileSync(join(d, 'dedup-in-lesson.json'), JSON.stringify([{ id: 'l.md:1:1', scope: 'global', claim: 'c' }]));
  wDedup(d, 'lesson', [{ target: 'rules/global/x.md', claims: ['l.md:1:1'], from: 'rules/p/x.md' }]);
  const r = dedupV(b, id); assert.equal(r.status, 0, r.stdout + r.stderr); assert.doesNotMatch(r.stdout, /dedup-/);
});

// --- todos ---
const todosC = (b, id) => run(b, 'curate', 'todos', '--run', id);
const inTodo = d => JSON.parse(readFileSync(join(d, 'dedup-in-todo.json'), 'utf8'));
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
  wTodo(d, [{ target: 'new', title: 'Fresh idea', claims: inTodo(d).map(x => x.id) }]);
  const r = todosC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const it = item(b, 'fresh-idea');
  assert.match(it, /^# Fresh idea$/m); assert.match(it, new RegExp(`^source: ${A.replace(/\./g, '\\.')}$`, 'm'));
  assert.equal((it.match(/^- \[ \] do the thing \(src: /gm) || []).length, 2); assert.doesNotMatch(it, /follow-up/);
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md')));
  assert.equal(todosC(b, id).status, 0); assert.equal(item(b, 'fresh-idea'), it); // rerun reuses the item, no duplicate lines
});

test('todos: new from a closed-item tag records follow-up', () => {
  const { b, id, d } = flow(); put(b, 'work/p/backlog/done/item-x-2026-10-01.md', 'closed\n', 0);
  wTodo(d, [{ target: 'new', title: 'Fresh idea', claims: inTodo(d).map(x => x.id) }]);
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
  for (const out of [[{ target: 'item-x', claims: [ids[0]] }, { target: 'new', title: 'Fresh idea', claims: [] }], [{ target: 'item-x', claims: [...ids, ids[0]] }], [{ target: 'item-x', claims: [...ids, 'ghost:1:1'] }]]) {
    wTodo(d, out);
    const r = todosC(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /^dedup-todo: (lost|duplicate|invented) id /m);
    assert.equal(item(b, 'item-x'), before); assert.ok(!existsSync(join(b, 'work/p/backlog/fresh-idea.md'))); assert.ok(!existsSync(join(d, 'todos-done.json')));
  }
  rmSync(join(d, 'dedup-todo.json')); assert.equal(todosC(b, id).status, 1);
  wTodo(d, [{ target: 'nope', claims: ids }]); assert.match(todosC(b, id).stdout, /unknown backlog item 'nope'/);
  wTodo(d, [{ target: 'new', claims: ids }]); assert.match(todosC(b, id).stdout, /needs a title/);
  assert.equal(item(b, 'item-x'), before);
});

test('verify: does not write backlog', () => {
  const { b, id, d } = flow();
  rep(d, 'w1', {}); touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md')));
  put(b, 'work/p/backlog/item-x.md', '# X\nTodo:\n', 0); assert.equal(verify(b, id).status, 0); assert.equal(item(b, 'item-x'), '# X\nTodo:\n');
  rmSync(join(d, 'todos.json')); assert.equal(verify(b, id).status, 0); // todos.json no longer required
});

test('appendTodo: existing line is not appended twice', () => {
  const c = appendTodo('# X\nTodo:\n', '- [ ] a (src: l.md)');
  assert.equal(appendTodo(c, '- [ ] a (src: l.md)'), c);
});
