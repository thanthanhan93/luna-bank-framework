import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { summaryLines, validateReport, appendTodo } from './curate.mjs';
import { put, g, runT as run, runId, KN, rep, dedupFact, verify, flow, commitC, todos } from './testkit.mjs';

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
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: new note-one but knowledge\/p\/note-one\.md not written during run/);
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: new note-one but .* not written during run/);
  rep(d, 'w1', { status: 'updated' }); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: updated/);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
});

test('verify: dup naming a note touched after started fails; untouched passes; absent path passes', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'dup' }); assert.equal(verify(b, id).status, 0);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: dup note-one but knowledge\/p\/note-one\.md changed during run/);
  rmSync(join(b, 'knowledge/p/note-one.md')); assert.equal(verify(b, id).status, 0);
});

test('verify: dup naming a note written by another report of the same run passes', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', {}); rep(d, 'w2', { status: 'dup' }); // both reports name p/note-one
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rep(d, 'w1', { status: 'updated' }); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rmSync(join(d, 'writer', 'w1.json')); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: dup .* changed during run/); // no writing report at all
});

test('verify: skip report with note untouched passes; touching fails unless written by another report of same run', () => {
  const { b, id, d } = flow(), fid = JSON.parse(readFileSync(join(d, 'dedup-in-fact.json'), 'utf8'))[0].id;
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', summary: `off-topic: ${fid}` });
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  const sum = readFileSync(join(d, 'summary.txt'), 'utf8');
  assert.match(sum, new RegExp(`^off-topic ${fid.replace(/\./g, '\\.')}: claim text \\(src: 2026-01-01-0100-a\\.md:2\\)$`, 'm'));

  // note touched after started without writing report fails
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /false receipt: skip note-one but knowledge\/p\/note-one\.md changed during run/);

  // skip with note written by another report (updated) passes
  rep(d, 'w2', { status: 'updated' });
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: skip report without off-topic: prefix fails', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', summary: 'adds note one' });
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /skip report p\/note-one summary must start with 'off-topic: '/);
});

test('verify: skip-only target listing subset of 2-claim group fails and names missing id', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  dedupFact(d, [{ target: 'p/note-one', claims: [id1, id2] }]);
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', summary: `off-topic: ${id1}` });
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`skip-only target p/note-one unlisted claims: ${id2.replace(/\./g, '\\.')}`));
});

test('verify: skip-only target listing whole group passes', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  dedupFact(d, [{ target: 'p/note-one', claims: [id1, id2] }]);
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', summary: `off-topic: ${id1}, ${id2}` });
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: skip naming id outside group fails', () => {
  const { b, id, d } = flow(), fid = JSON.parse(readFileSync(join(d, 'dedup-in-fact.json'), 'utf8'))[0].id;
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', summary: `off-topic: ${fid}, 2026-01-01-9999-z.md:1:1` });
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /skip report p\/note-one names claim 2026-01-01-9999-z\.md:1:1 not in target's group/);
});

test('verify: mixed target (updated plus skip listing one id) passes', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  dedupFact(d, [{ target: 'p/note-one', claims: [id1, id2] }]);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  mkdirSync(join(d, 'writer'), { recursive: true });
  writeFileSync(join(d, 'writer', 'w1.json'), JSON.stringify([
    { target: 'p/note-one', status: 'updated', summary: 'updated note' },
    { target: 'p/note-one', status: 'skip', summary: `off-topic: ${id1}` }
  ]));
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: mixed target across two logs - off-topic line names its claim, updated line loses the skipped log', () => {
  const { b, id, d } = flow(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md';
  const idA = `${A}:2:1`, idB = `${B}:2:1`;
  writeFileSync(join(d, 'dedup-in-fact.json'), JSON.stringify([{ id: idA, scope: 'p', claim: 'claim text' }, { id: idB, scope: 'p', claim: 'other text' }]));
  dedupFact(d, [{ target: 'p/note-one', claims: [idA, idB] }]);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  mkdirSync(join(d, 'writer'), { recursive: true });
  writeFileSync(join(d, 'writer', 'w1.json'), JSON.stringify([
    { target: 'p/note-one', status: 'updated', summary: 'updated note' },
    { target: 'p/note-one', status: 'skip', summary: `off-topic: ${idB}` }
  ]));
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  const sum = readFileSync(join(d, 'summary.txt'), 'utf8');
  assert.ok(sum.includes(`off-topic ${idB}: other text (src: ${B}:2)`), sum); // (a) off-topic line with claim text and log:line src
  const upd = sum.split('\n').find(l => l.startsWith('updated note-one:'));
  assert.ok(upd.includes(`(src: ${A})`) && !upd.includes(B), upd); // (b) updated src no longer credits the skip-only log
});

test('verify: status invalidated rejected', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  for (const status of ['invalidated', 'already-in-bank']) {
    rep(d, 'w1', { status });
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, new RegExp(`bad writer report p/note-one: status '${status}' not in new\\|updated\\|dup\\|skip`)); assert.match(r.stdout, /verify failed/);
  }
});

test('verify: fact id in no report is error', () => {
  const { b, id, d } = flow(), fid = JSON.parse(readFileSync(join(d, 'dedup-in-fact.json'), 'utf8'))[0].id;
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  rmSync(join(d, 'writer'), { recursive: true, force: true }); // no report at all
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, new RegExp(`fact id ${fid.replace(/\./g, '\\.')} in no writer report`)); assert.match(r.stdout, /verify failed/);
  dedupFact(d, [{ target: 'p/note-one', claims: [fid] }, { target: 'p/other', claims: ['2026-01-01-0200-b.md:3:1'] }]); // second target has no report
  rep(d, 'w1', {}); r = verify(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /fact id 2026-01-01-0200-b\.md:3:1 in no writer report \(target p\/other\)/); assert.doesNotMatch(r.stdout, new RegExp(`fact id ${fid.replace(/\./g, '\\.')}`));
  touch(b, 'knowledge/p/other.md', started(d) - 5000); rep(d, 'w2', { target: 'p/other', status: 'dup' }); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rep(d, 'w3', { target: 'p/ghost' }); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /bad writer report p\/ghost: target not in dedup-fact\.json/);
});

test('verify: slug/path/src derived from target', () => {
  const { b, id, d } = flow(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md';
  dedupFact(d, [{ target: 'p/note-one', claims: [`${A}:2:1`, `${A}:5:2`, `${B}:3:1`] }]);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`^new note-one: adds note one \\(src: ${A.replace(/\./g, '\\.')}, ${B.replace(/\./g, '\\.')}\\)$`, 'm')); // slug = last segment, src = distinct logs of the claim ids
  rmSync(join(b, 'knowledge/p/note-one.md')); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /false receipt: new note-one but knowledge\/p\/note-one\.md not written during run/); // path = knowledge/<target>.md
  assert.deepEqual(validateReport({ target: 'p/note-one', status: 'new', summary: 's' }), []);
  assert.deepEqual(validateReport({ target: 'note-one', status: 'new', summary: 's' }), ["target 'note-one' must be <scope>/<slug>"]);
  for (const t of ['p/../x', 'a/b/c', 'p/.']) assert.equal(validateReport({ target: t, status: 'new', summary: 's' }).length, 1, t);
});

test('verify: units.json without started fails (older run dir); malformed started too', () => {
  const { b, id, d } = flow(), f = join(d, 'units.json'), u = JSON.parse(readFileSync(f, 'utf8'));
  for (const bad of [undefined, 'x', null]) { writeFileSync(f, JSON.stringify({ ...u, started: bad })); const r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stderr, /run predates verify; rerun curate prep/); }
});

test('verify: bad report schema, writer report validation', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  rep(d, 'w1', { status: 'weird' }); assert.match(verify(b, id).stdout, /status 'weird' not in new\|updated\|dup/);
  rep(d, 'w1', { summary: '' }); assert.match(verify(b, id).stdout, /summary missing/);
  rep(d, 'w1', { target: 'p/a/b' }); assert.match(verify(b, id).stdout, /target 'p\/a\/b' must be <scope>\/<slug>/);
});

test('verify: success writes summary, index untouched, rerun ok', () => {
  const { b, d } = flow();
  put(b, 'unrelated.txt', 'dirty\n', 0);
  const r0 = run(b, 'curate', 'prep', '--project', 'p'); // second run
  const d2 = join(b, '.cache/curate', runId(r0.stdout));
  writeFileSync(join(d2, 'batch-1.json'), readFileSync(join(d, 'batch-1.json')));
  const id2 = runId(r0.stdout); assert.equal(run(b, 'curate', 'validate', '--run', id2).status, 0);
  dedupFact(d2, [{ target: 'p/note-one', claims: JSON.parse(readFileSync(join(d2, 'dedup-in-fact.json'), 'utf8')).map(x => x.id) }]);
  put(b, 'work/p/backlog/item-x.md', '# Item X\nTodo:\n', 0);
  assert.equal(todos(b, id2, d2, { target: 'item-x' }).status, 0);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d2, 'w1', {});
  const r = verify(b, id2);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^new note-one: adds note one \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(r.stdout, /^todo item-x: do the thing \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(r.stdout, /^todo item-x: do the thing \(src: 2026-01-01-0300-stub-cccc3333\.md\)$/m);
  assert.equal(readFileSync(join(d2, 'summary.txt'), 'utf8').trim().split('\n').length, 3);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), ''); // stage no longer touches the index
  assert.match(r.stdout, /^verified 1 reports$/m); assert.ok(!existsSync(join(d2, 'staged.json')));
  assert.equal(verify(b, id2).status, 0); // idempotent
  assert.doesNotMatch(g(b, 'diff', '--cached', '--name-only'), /unrelated/);
  writeFileSync(join(b, 'unrelated.txt'), 'dirty\n');
  assert.equal(verify(b, id2).status, 0);
});

test('verify: todo whose target exists only in backlog/done/ is reported todo-closed', () => {
  const { b, id, d } = flow();
  put(b, 'work/p/backlog/done/item-x-2026-10-01.md', 'closed\n', 0);
  assert.equal(todos(b, id, d, { target: 'item-x' }).status, 0);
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
  assert.ok(body.includes(line)); assert.ok(!body.some(l => /^todo item-x:/.test(l))); assert.ok(body.some(l => l.includes(`${A} -> knowledge:note-one, todo-closed:item-x`)));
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
  assert.ok(!existsSync(join(d, 'todos.json'))); // todos.json not written by validate
});

test('appendTodo: existing line is not appended twice', () => {
  const c = appendTodo('# X\nTodo:\n', '- [ ] a (src: l.md)');
  assert.equal(appendTodo(c, '- [ ] a (src: l.md)'), c);
});

// --- drafter output checks in verify ---
const wDrafts = (d, arr) => writeFileSync(join(d, 'drafts.json'), JSON.stringify(arr));
const wDedupLesson = (d, arr) => writeFileSync(join(d, 'dedup-lesson.json'), JSON.stringify(arr));

test('verify: draft without staged file', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const target = 'rules/p/my-rule.md';
  wDedupLesson(d, [{ target, claims: ['l.md:1:1'] }]);
  wDrafts(d, [{ target, summary: 'my rule', quote: 'quote' }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: staged file missing/);
  // Creating staged file makes it pass
  mkdirSync(join(d, 'rules', 'p'), { recursive: true });
  writeFileSync(join(d, target), 'rule content');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: bad skip reason', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const target = 'rules/p/my-rule.md';
  wDedupLesson(d, [{ target, claims: ['l.md:1:1'] }]);
  wDrafts(d, [{ target, skip: 'invalid-reason' }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: bad skip reason 'invalid-reason'/);
  // valid skip reason passes without staged file
  for (const reason of ['no-evidence', 'user-ordered']) {
    wDrafts(d, [{ target, skip: reason }]);
    r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  }
});

test('verify: missing target', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const t1 = 'rules/p/r1.md', t2 = 'rules/p/r2.md';
  wDedupLesson(d, [{ target: t1, claims: ['l.md:1:1'] }, { target: t2, claims: ['l.md:2:1'] }]);
  mkdirSync(join(d, 'rules', 'p'), { recursive: true });
  writeFileSync(join(d, t1), 'content1');
  writeFileSync(join(d, t2), 'content2');

  // drafts missing t2
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /missing draft for target rules\/p\/r2\.md/);

  // drafts having extra target t3
  const t3 = 'rules/p/r3.md';
  writeFileSync(join(d, t3), 'content3');
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }, { target: t2, summary: 's2', quote: 'q2' }, { target: t3, summary: 's3', quote: 'q3' }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft target rules\/p\/r3\.md not in dedup-lesson\.json/);

  // exact match passes
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }, { target: t2, summary: 's2', quote: 'q2' }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

