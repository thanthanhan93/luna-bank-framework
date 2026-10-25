import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateBatch, validateReport } from './curate.mjs';
import { runT as run, stub, runDir, runId, prepBank, rep } from './testkit.mjs';

const okId = id => /^[a-z0-9][a-z0-9-]*$/.test(id);

const U = [{ log: 'l1.md', lines: 10 }];

const cand = (o = {}) => ({ line: 3, claim: 'c', label: 'fact', target: 'p/slug', match: 'new', reason: 'r', ...o });

const val = (obj, has = () => true) => validateBatch(obj, U, 'p', has, okId).errors;

test('validateBatch: each error class', () => {
  assert.deepEqual(val({ 'l1.md': [cand()] }), []);
  assert.match(val({})[0], /l1\.md: no key or empty/);
  assert.match(val({ 'l1.md': [] })[0], /no key or empty/);
  assert.match(val({ 'l1.md': [cand()], 'x.md': [cand()] })[0], /x\.md: key is not a unit/);
  assert.match(val({ 'l1.md': [cand({ label: 'nope' })] })[0], /label 'nope'/);
  for (const line of [0, 11, 1.5, '3', null]) assert.match(val({ 'l1.md': [cand({ line })] })[0], /line .* not an integer in 1\.\.10/);
  assert.match(val({ 'l1.md': [cand({ claim: ' ' })] })[0], /empty claim/);
  assert.match(val({ 'l1.md': [cand({ label: 'drop', target: null, match: null, reason: '' })] })[0], /drop without reason/);
  assert.match(val({ 'l1.md': [cand({ label: 'drop', target: 'p/x', match: null })] })[0], /null target and match/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'drop', target: null, match: null, reason: undefined })] }), ['l1.md: #1: drop without reason']);
  for (const t of ['p/Bad', 'slug', 'p/a/b', null]) assert.match(val({ 'l1.md': [cand({ target: t })] })[0], /fact target/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', target: 'global/Bad' })] })[0], /lesson target/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'lesson', target: 'global/ok-rule' })] }), []);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', target: 'p/x' })] })[0], /todo target/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'todo', target: 'item-1' })] }), []);
  assert.match(val({ 'l1.md': [cand({ match: 'existing' })] }, () => false)[0], /knowledge\/p\/slug\.md is missing/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', target: 'p/r', match: 'existing' })] }, () => false)[0], /rules\/p\/r\.md is missing/);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', target: 'it', match: 'existing' })] }, () => false)[0], /work\/p\/backlog\/it\.md is missing/);
});

test('validateBatch: other-project targets (D4): accepted when project dir exists, else unknown-project drop', () => {
  const run1 = (c, has) => validateBatch({ 'l1.md': [c] }, U, 'p', has, okId);
  let r = run1(cand({ target: 'other/x' }), rel => rel === 'knowledge/other');
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].target, 'other/x');
  r = run1(cand({ label: 'lesson', target: 'other/y' }), rel => rel === 'work/other');
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'lesson'); assert.equal(r.cands[0].target, 'other/y');
  r = run1(cand({ target: 'ghost/x' }), () => false);
  assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1);
  assert.deepEqual([r.cands[0].label, r.cands[0].reason, r.cands[0].target, r.cands[0].match, r.cands[0].log], ['drop', 'unknown-project:ghost', null, null, 'l1.md']);
  assert.match(run1(cand({ target: 'other/x', match: 'existing' }), rel => rel === 'knowledge/other').errors[0], /knowledge\/other\/x\.md is missing/);
  assert.deepEqual(run1(cand({ target: 'other/x', match: 'existing' }), () => true).errors, []);
  assert.match(run1(cand({ target: 'Other/x' }), () => true).errors[0], /fact target/);
});

test('validateBatch: own project with non-slug chars (My_Repo, foo.js) accepted', () => {
  for (const [proj, target] of [['My_Repo', 'My_Repo/some-slug'], ['foo.js', 'foo.js/x']]) {
    const r = validateBatch({ 'l1.md': [cand({ target })] }, U, proj, () => false, okId);
    assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].target, target);
  }
  assert.equal(validateBatch({ 'l1.md': [cand({ target: 'fooxjs/x' })] }, U, 'foo.js', () => false, okId).cands[0].reason, 'unknown-project:fooxjs'); // '.' is escaped
});

test('validateReport: path with . or .. segment rejected', () => {
  const rep = path => ({ slug: 'a', status: 'new', path, summary: 's', src: ['l1.md'] });
  for (const p of ['knowledge/../x.md', 'knowledge/./x.md']) assert.deepEqual(validateReport(rep(p)), [`path '${p}' must be knowledge/<scope>/<slug>.md`]);
  for (const p of ['knowledge/My_Repo/a.md', 'knowledge/foo.js/a.md']) assert.deepEqual(validateReport(rep(p)), []);
});

test('validateBatch: stub-attributed candidates (log = unit stub) checked against stub length', () => {
  const UP = [{ log: 'l1.md', lines: 5, stub: 's1.md', stubLines: 12 }];
  const v = c => validateBatch({ 'l1.md': [c] }, UP, 'p', () => true, okId);
  let r = v(cand({ log: 's1.md', line: 9 }));
  assert.deepEqual(r.errors, []); assert.equal(r.cands[0].log, 's1.md');
  assert.match(v(cand({ log: 's1.md', line: 13 })).errors[0], /line 13 not an integer in 1\.\.12/);
  assert.match(v(cand({ line: 9 })).errors[0], /line 9 not an integer in 1\.\.5/);
  r = v(cand({ log: 'l1.md', line: 5 })); assert.deepEqual(r.errors, []); assert.equal(r.cands[0].log, 'l1.md');
  assert.equal(v(cand({ line: 2 })).cands[0].log, 'l1.md');
  assert.match(v(cand({ log: 'other.md', line: 2 })).errors[0], /log 'other\.md' is not this unit's log or stub/);
  assert.match(validateBatch({ 'l1.md': [cand({ log: 's1.md', line: 2 })] }, U, 'p', () => true, okId).errors[0], /log 's1\.md' is not this unit's log or stub/);
});

function validateSetup() {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--project', 'p', '--batch', '2');
  assert.equal(r.status, 0, r.stderr);
  const id = runId(r.stdout), d = runDir(b, 'p'), lines = f => readFileSync(join(b, 'work/p/log', f), 'utf8').split('\n').length;
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const c = (log, o) => ({ log, line: 2, claim: 'claim', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  return { b, id, d, A, B, C, c, lines };
}

test('validate: candidate with log = the unit stub is accepted and keeps the stub log', () => {
  const { b, id, d, A, B, C, c } = validateSetup(), S = '2026-01-01-0101-stub-aaaa1111.md';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 5 })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'facts/p--note-one.json'), 'utf8')).candidates.map(x => x.log), [A, S, B, C]);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 99 })], [B]: [c(B, { log: S })] }));
  const r2 = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r2.status, 1); assert.match(r2.stdout, /line 99 not an integer in 1\.\./); assert.match(r2.stdout, new RegExp(`${B}: #1: log '${S}' is not this unit's log or stub`));
});

test('validate: failures per batch with failed line, success writes grouped files', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: missing batch-1\.json/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(A, { label: 'todo', target: 'item-x' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'in-repo: x' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'lesson', target: 'global/rule-a' }), c(C, { target: 'p/note-one' }), c(C, { target: 'global/note-two' })] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 3 facts in 2 targets, 1 lessons, 1 todos, 1 drops/);
  assert.equal(JSON.parse(readFileSync(join(d, 'facts/p--note-one.json'), 'utf8')).candidates.length, 2);
  assert.ok(existsSync(join(d, 'facts/global--note-two.json')));
  for (const f of ['lessons', 'todos', 'drops']) assert.ok(existsSync(join(d, `${f}.json`)));
  writeFileSync(join(d, 'batch-2.json'), '{bad');
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { line: 999 })], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: .*a\.md: #1: line 999/); assert.match(r.stdout, /batch-2: invalid JSON/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id); assert.equal(r.status, 0);
  assert.equal(run(b, 'curate', 'validate', '--run', 'nope').status, 2);
});

test('validate: re-validate clears stale fact files (#11)', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { target: 'p/first' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'r' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { target: 'p/first' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(existsSync(join(d, 'facts/p--first.json')));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { target: 'p/second' })], [B]: [c(B, { label: 'drop', target: null, match: null, reason: 'r' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { target: 'p/second' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(existsSync(join(d, 'facts/p--second.json')));
  assert.ok(!existsSync(join(d, 'facts/p--first.json')));
});

test('validateBatch: todo match=existing passes when isDone(id), fails when neither open nor done', () => {
  const todo = { label: 'todo', target: 'it', match: 'existing' };
  const v = (isDone, has = () => false) => validateBatch({ 'l1.md': [cand(todo)] }, U, 'p', has, okId, isDone).errors;
  assert.deepEqual(v(id => id === 'it'), []);
  assert.deepEqual(v(() => true, () => false), []);
  assert.deepEqual(v(() => false), ['l1.md: #1: match=existing but work/p/backlog/it.md is missing']);
  assert.deepEqual(v(id => id === 'other'), ['l1.md: #1: match=existing but work/p/backlog/it.md is missing']);
  assert.deepEqual(v(() => false, rel => rel === 'work/p/backlog/it.md'), []);
  // isDone does not rescue fact/lesson
  assert.match(validateBatch({ 'l1.md': [cand({ match: 'existing' })] }, U, 'p', () => false, okId, () => true).errors[0], /knowledge\/p\/slug\.md is missing/);
});

test('validate: todo match=existing for an item closed under backlog/done/ passes; exact id only', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  mkdirSync(join(b, 'work/p/backlog/done'), { recursive: true });
  writeFileSync(join(b, 'work/p/backlog/done/item-x-2026-10-01.md'), 'closed\n');
  writeFileSync(join(b, 'work/p/backlog/done/item-y-z-2026-10-01.md'), 'closed\n');
  const todo = (log, target) => c(log, { label: 'todo', target, match: 'existing' });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [todo(A, 'item-x')], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /1 todos/);
  assert.equal(JSON.parse(readFileSync(join(d, 'todos.json'), 'utf8'))[0].target, 'item-x');
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [todo(A, 'item-y')], [B]: [c(B)] })); // only item-y-z is done
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /match=existing but work\/p\/backlog\/item-y\.md is missing/);
});
