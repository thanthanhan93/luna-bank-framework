import { test } from 'node:test';
import { readJson } from './curate-lib.mjs';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { validateBatch, validateReport } from './curate.mjs';
import { runT as run, runDir, runId, prepBank } from './testkit.mjs';

const U = [{ log: 'l1.md', lines: 10 }];

const cand = (o = {}) => ({ line: 3, claim: 'c', label: 'fact', scope: 'p', reason: 'r', ...o });

const val = (obj, has = () => true) => validateBatch(obj, U, 'p', has).errors;

test('validateBatch: each error class', () => {
  assert.deepEqual(val({ 'l1.md': [cand()] }), []);
  assert.match(val({})[0], /l1\.md: no key or empty/);
  assert.match(val({ 'l1.md': [] })[0], /no key or empty/);
  assert.match(val({ 'l1.md': [cand()], 'x.md': [cand()] })[0], /x\.md: key is not a unit/);
  assert.match(val({ 'l1.md': [cand({ label: 'nope' })] })[0], /label 'nope'/);
  for (const line of [0, 11, 1.5, '3', null]) assert.match(val({ 'l1.md': [cand({ line })] })[0], /line .* not an integer in 1\.\.10/);
  assert.match(val({ 'l1.md': [cand({ claim: ' ' })] })[0], /empty claim/);
  assert.match(val({ 'l1.md': [cand({ label: 'drop', scope: undefined, reason: '' })] })[0], /drop without reason/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'drop', scope: undefined, reason: undefined })] }), ['l1.md: #1: drop without reason']);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'drop', scope: undefined, reason: 'not-durable' })] }), []);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'drop', reason: 'in-repo' })] }), []);
  for (const s of ['Bad', 'p/x', null, undefined, '']) assert.match(val({ 'l1.md': [cand({ scope: s })] })[0], /fact scope .* must be <project>\|global/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', scope: 'Bad' })] })[0], /lesson scope/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'lesson', scope: 'global' })] }), []);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'todo', scope: 'p', intent: 'do it' })] }), []);
});

test('validate: match key rejected', () => {
  assert.deepEqual(val({ 'l1.md': [cand({ match: 'new' })] }), ["l1.md: #1: 'match' is not allowed"]);
  assert.deepEqual(val({ 'l1.md': [cand({ target: 'p/x' })] }), ["l1.md: #1: 'target' is not allowed"]);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'drop', reason: 'in-repo', target: null, match: null })] }), ["l1.md: #1: 'target' is not allowed", "l1.md: #1: 'match' is not allowed"]);
});

test('validate: drop reason already-in-bank rejected', () => {
  for (const reason of ['already-in-bank', 'duplicate-in-batch', 'covered-by-log', 'infra-noise', 'in-repo: x']) assert.match(val({ 'l1.md': [cand({ label: 'drop', reason })] })[0], /drop reason .* not in in-repo\|not-durable/);
});

test('validate: ids <log>:<line>:<k>, k counts per line', () => {
  const r = validateBatch({ 'l1.md': [cand({ line: 3 }), cand({ line: 5, label: 'lesson' }), cand({ line: 3, label: 'todo', intent: 'i' }), cand({ line: 3, label: 'drop', reason: 'in-repo' }), cand({ line: 5 })] }, U, 'p', () => true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.cands.map(x => x.id), ['l1.md:3:1', 'l1.md:5:1', 'l1.md:3:2', 'l1.md:3:3', 'l1.md:5:2']);
  const UP = [{ log: 'l1.md', lines: 5, stub: 's1.md', stubLines: 12 }];
  const s = validateBatch({ 'l1.md': [cand({ line: 2 }), cand({ log: 's1.md', line: 2 }), cand({ log: 's1.md', line: 2 })] }, UP, 'p', () => true);
  assert.deepEqual(s.cands.map(x => x.id), ['l1.md:2:1', 's1.md:2:1', 's1.md:2:2']);
});

test('validate: scope of a missing project becomes drop unknown-project:<p>, run goes on', () => {
  const run1 = (c, has) => validateBatch({ 'l1.md': [c] }, U, 'p', has);
  let r = run1(cand({ scope: 'other' }), rel => rel === 'knowledge/other');
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, 'other');
  r = run1(cand({ label: 'lesson', scope: 'other' }), rel => rel === 'work/other');
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'lesson');
  r = run1(cand({ scope: 'ghost' }), () => false);
  assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1);
  assert.deepEqual([r.cands[0].label, r.cands[0].reason, r.cands[0].log, r.cands[0].id], ['drop', 'unknown-project:ghost', 'l1.md', 'l1.md:3:1']);
  assert.equal(run1(cand({ label: 'todo', scope: 'ghost' }), () => false).cands[0].reason, 'unknown-project:ghost');
  assert.equal(run1(cand({ scope: 'global' }), () => false).cands[0].label, 'fact');
});

test('validateBatch: own project with non-slug chars (My_Repo, foo.js) accepted', () => {
  for (const proj of ['My_Repo', 'foo.js']) {
    const r = validateBatch({ 'l1.md': [cand({ scope: proj })] }, U, proj, () => false);
    assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, proj);
  }
  assert.equal(validateBatch({ 'l1.md': [cand({ scope: 'fooxjs' })] }, U, 'foo.js', () => false).cands[0].reason, 'unknown-project:fooxjs'); // '.' is escaped
});

test('validateReport: path with . or .. segment rejected', () => {
  const rep = target => ({ target, status: 'new', summary: 's' });
  for (const p of ['../x', './x', 'a/..']) assert.deepEqual(validateReport(rep(p)), [`target '${p}' must be <scope>/<slug>`]);
  for (const p of ['My_Repo/a', 'foo.js/a']) assert.deepEqual(validateReport(rep(p)), []);
});

test('validateBatch: stub-attributed candidates (log = unit stub) checked against stub length', () => {
  const UP = [{ log: 'l1.md', lines: 5, stub: 's1.md', stubLines: 12 }];
  const v = c => validateBatch({ 'l1.md': [c] }, UP, 'p', () => true);
  let r = v(cand({ log: 's1.md', line: 9 }));
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].log, 's1.md');
  assert.match(v(cand({ log: 's1.md', line: 13 })).errors[0], /line 13 not an integer in 1\.\.12/);
  assert.match(v(cand({ line: 9 })).errors[0], /line 9 not an integer in 1\.\.5/);
  r = v(cand({ log: 'l1.md', line: 5 })); assert.deepEqual(r.errors, []); assert.equal(r.cands[0].log, 'l1.md');
  assert.equal(v(cand({ line: 2 })).cands[0].log, 'l1.md');
  assert.match(v(cand({ log: 'other.md', line: 2 })).errors[0], /log 'other\.md' is not this unit's log or stub/);
  assert.match(validateBatch({ 'l1.md': [cand({ log: 's1.md', line: 2 })] }, U, 'p', () => true).errors[0], /log 's1\.md' is not this unit's log or stub/);
});

function validateSetup() {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--project', 'p', '--batch', '2');
  assert.equal(r.status, 0, r.stderr);
  const id = runId(r.stdout), d = runDir(b, 'p');
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const c = (log, o) => ({ log, line: 2, claim: 'claim', label: 'fact', scope: 'p', reason: 'why', ...o });
  return { b, id, d, A, B, C, c };
}
const rj = (d, f) => readJson(join(d, f));

test('validate: no facts/, lessons.json, todos.json written', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { claim: 'f1' }), c(A, { label: 'lesson', scope: 'global', claim: 'l1' }), c(A, { label: 'drop', scope: undefined, reason: 'in-repo' })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'todo', claim: 't1', intent: 'i' })] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.ok(!existsSync(join(d, 'facts')), 'facts/ directory should not exist');
  assert.ok(!existsSync(join(d, 'lessons.json')), 'lessons.json should not exist');
  assert.ok(!existsSync(join(d, 'todos.json')), 'todos.json should not exist');
  assert.ok(existsSync(join(d, 'dedup-in-fact.json')));
  assert.ok(existsSync(join(d, 'dedup-in-lesson.json')));
  assert.ok(existsSync(join(d, 'dedup-in-todo.json')));
  assert.ok(existsSync(join(d, 'drops.json')));
});

test('validate: candidate with log = the unit stub is accepted and keeps the stub log', () => {
  const { b, id, d, A, B, C, c } = validateSetup(), S = '2026-01-01-0101-stub-aaaa1111.md';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 5 })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(rj(d, 'dedup-in-fact.json').map(x => x.id.split(':')[0]), [A, S, B, C]);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 99 })], [B]: [c(B, { log: S })] }));
  const r2 = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r2.status, 1); assert.match(r2.stdout, /line 99 not an integer in 1\.\./); assert.match(r2.stdout, new RegExp(`${B}: #1: log '${S}' is not this unit's log or stub`));
});

test('validate: failures per batch with failed line, success writes grouped files', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: missing batch-1\.json/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(A, { label: 'todo', intent: 'i' })], [B]: [c(B, { label: 'drop', scope: undefined, reason: 'in-repo' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'lesson', scope: 'global' }), c(C, { scope: 'p' }), c(C, { scope: 'global' })] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 3 facts in 2 scopes, 1 lessons, 1 todos, 1 drops/);
  assert.ok(!existsSync(join(d, 'facts')));
  assert.ok(!existsSync(join(d, 'lessons.json')));
  assert.ok(!existsSync(join(d, 'todos.json')));
  for (const f of ['dedup-in-fact', 'dedup-in-lesson', 'dedup-in-todo', 'drops']) assert.ok(existsSync(join(d, `${f}.json`)));
  for (const x of [...rj(d, 'dedup-in-lesson.json'), ...rj(d, 'drops.json'), ...rj(d, 'dedup-in-todo.json')]) assert.ok(!('match' in x));
  writeFileSync(join(d, 'batch-2.json'), '{bad');
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { line: 999 })], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: .*a\.md: #1: line 999/); assert.match(r.stdout, /batch-2: invalid JSON/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id); assert.equal(r.status, 0);
  assert.equal(run(b, 'curate', 'validate', '--run', 'nope').status, 2);
});

test('validate: re-validate leaves no stale fact files (#11)', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { scope: 'global' })], [B]: [c(B, { label: 'drop', scope: undefined, reason: 'not-durable' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { scope: 'global' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(!existsSync(join(d, 'facts')));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B, { label: 'drop', scope: undefined, reason: 'not-durable' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(!existsSync(join(d, 'facts')));
});

test('validate: writes dedup-in-<kind>, drops excluded', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { claim: 'f1' }), c(A, { label: 'lesson', scope: 'global', claim: 'l1' }), c(A, { label: 'drop', scope: undefined, reason: 'in-repo', claim: 'd1' })], [B]: [c(B, { scope: 'ghost', claim: 'gone' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'todo', claim: 't1', intent: 'i' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.deepEqual(rj(d, 'dedup-in-fact.json'), [{ id: `${A}:2:1`, scope: 'p', claim: 'f1' }]);
  assert.deepEqual(rj(d, 'dedup-in-lesson.json'), [{ id: `${A}:2:2`, scope: 'global', claim: 'l1' }]);
  assert.deepEqual(rj(d, 'dedup-in-todo.json'), [{ id: `${C}:2:1`, scope: 'p', claim: 't1', tag: null, intent: 'i' }]);
  assert.deepEqual(rj(d, 'drops.json').map(x => [x.id, x.reason]), [[`${A}:2:3`, 'in-repo'], [`${B}:2:1`, 'unknown-project:ghost']]);
});

test('validate: todo tag from (backlog id) ending', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { label: 'todo', claim: 'do the thing (backlog item-x)', intent: 'i' }), c(A, { label: 'todo', claim: 'mentions (backlog item-y) midway', intent: 'i' })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.deepEqual(rj(d, 'dedup-in-todo.json').map(x => [x.id, x.tag]), [[`${A}:2:1`, 'item-x'], [`${A}:2:2`, null]]);
  assert.deepEqual(rj(d, 'dedup-in-todo.json')[0].claim, 'do the thing (backlog item-x)');
});

test('validate: todo without intent becomes a not-durable drop', () => {
  for (const intent of [undefined, '', '   ', 123, null]) {
    const r = validateBatch({ 'l1.md': [cand({ label: 'todo', scope: 'p', intent })] }, U, 'p', () => true);
    assert.deepEqual(r.errors, []);
    assert.equal(r.cands.length, 1);
    assert.equal(r.cands[0].label, 'drop');
    assert.equal(r.cands[0].reason, 'not-durable');
  }
  const ok = validateBatch({ 'l1.md': [cand({ label: 'todo', scope: 'p', intent: 'valid intent' })] }, U, 'p', () => true);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.cands.length, 1);
  assert.equal(ok.cands[0].label, 'todo');
  assert.equal(ok.cands[0].intent, 'valid intent');
});

test('validate: todo whose intent restates its claim becomes a not-durable drop', () => {
  const pairs = [
    ['do the thing', 'do the thing'],
    ['do the thing', 'Do the thing.'],
    ['do the thing (backlog item-x)', 'do the thing'],
    ['do the thing', 'do the thing (backlog item-x)'],
    ['do the thing', '  Do   the thing!  '],
  ];
  for (const [claim, intent] of pairs) {
    const r = validateBatch({ 'l1.md': [cand({ label: 'todo', scope: 'p', claim, intent })] }, U, 'p', () => true);
    assert.deepEqual(r.errors, [], `${claim} / ${intent}`);
    assert.equal(r.cands.length, 1);
    assert.equal(r.cands[0].label, 'drop', `${claim} / ${intent}`);
    assert.equal(r.cands[0].reason, 'not-durable');
  }
  const ok = validateBatch({ 'l1.md': [cand({ label: 'todo', scope: 'p', claim: 'do the thing', intent: 'do the thing because X breaks' })] }, U, 'p', () => true);
  assert.equal(ok.cands[0].label, 'todo');
});

test('validate: batch with one intent-less todo still succeeds and lists it in drops.json', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { claim: 'f1' })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'todo', claim: 't-drop-no-intent', intent: '' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const drops = rj(d, 'drops.json');
  const dropped = drops.find(x => x.claim === 't-drop-no-intent');
  assert.ok(dropped, 'drops.json should contain entry with claim');
  assert.equal(dropped.reason, 'not-durable');
  assert.equal(dropped.label, 'drop');
  const todos = rj(d, 'dedup-in-todo.json');
  assert.equal(todos.some(x => x.claim === 't-drop-no-intent'), false);
});

test('validate: todo intent reaches dedup-in-todo.json', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { claim: 'f1' })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'todo', claim: 't1', intent: 'must fix X because Y' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const todos = rj(d, 'dedup-in-todo.json');
  assert.equal(todos.length, 1);
  assert.equal(todos[0].intent, 'must fix X because Y');
  assert.deepEqual(todos[0], { id: `${C}:2:1`, scope: 'p', claim: 't1', tag: null, intent: 'must fix X because Y' });
  const facts = rj(d, 'dedup-in-fact.json');
  assert.ok(facts.length > 0);
  for (const f of facts) {
    assert.equal('intent' in f, false);
  }
});
