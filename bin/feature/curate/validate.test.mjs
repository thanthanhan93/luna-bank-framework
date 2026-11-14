import { test } from 'node:test';
import { readJson } from '../../infra/util.mjs';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { validateBatch, validateReport } from './schema.mjs';
import { runT as run, runDir, runId, prepBank } from '../../testkit.mjs';

const U = [{ log: 'l1.md', lines: 10, stub: 's1.md', stubLines: 4, stubText: 'header\nsignals:\n- noisy\nuser:\n' }];

const cand = (o = {}) => ({ line: 3, section: 's', claim: 'c', label: 'fact', scope: 'p', keep: true, ...o });

const val = (obj, has = () => true) => validateBatch(obj, U, 'p', has).errors;

test('validateBatch: each error class', () => {
  assert.deepEqual(val({ 'l1.md': [cand()] }), []);
  assert.match(val({})[0], /l1\.md: no key or candidate list is not an array/);
  assert.match(val({ 'l1.md': 'nope' })[0], /l1\.md: no key or candidate list is not an array/);
  // empty candidate list is legal: the extractor contract is one key per unit even when it keeps nothing
  assert.deepEqual(val({ 'l1.md': [] }), []);
  assert.deepEqual(validateBatch({ 'l1.md': [] }, U, 'p', () => true).cands, []);
  assert.match(val({ 'l1.md': [cand()], 'x.md': [cand()] })[0], /x\.md: key is not a unit/);
  assert.match(val({ 'l1.md': [cand({ label: 'nope' })] })[0], /label 'nope' not in fact\|lesson/);
  for (const line of [0, 11, 1.5, '3', null]) assert.match(val({ 'l1.md': [cand({ line })] })[0], /line .* not an integer in 1\.\.10/);
  assert.match(val({ 'l1.md': [cand({ claim: ' ' })] })[0], /empty claim/);
  for (const s of [null, undefined, '', '   ', 123]) assert.match(val({ 'l1.md': [cand({ section: s })] })[0], /empty or non-string section/);
  for (const k of [null, undefined, 'true', 1, 0, 'false']) assert.match(val({ 'l1.md': [cand({ keep: k })] })[0], /keep must be a boolean/);
  assert.match(val({ 'l1.md': [cand({ label: 'drop' })] })[0], /label 'drop' not in fact\|lesson/);
  assert.deepEqual(val({ 'l1.md': [cand({ log: 's1.md', section: 'signals', keep: false, scope: undefined })] }), []);
  for (const s of ['has space', 'p/x', 'My_Repo/x', 'foo.js/x', null, undefined, '']) assert.match(val({ 'l1.md': [cand({ scope: s })] })[0], /fact scope .* must be <project>\|global/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', scope: 'has space' })] })[0], /lesson scope/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'lesson', scope: 'global' })] }), []);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', scope: 'p', intent: 'do it' })] })[0], /label 'todo' not in fact\|lesson/);
});

test('validate: match key rejected', () => {
  assert.deepEqual(val({ 'l1.md': [cand({ match: 'new' })] }), ["l1.md: #1: 'match' is not allowed"]);
  assert.deepEqual(val({ 'l1.md': [cand({ target: 'p/x' })] }), ["l1.md: #1: 'target' is not allowed"]);
  assert.deepEqual(val({ 'l1.md': [cand({ log: 's1.md', section: 'signals', keep: false, target: null, match: null })] }), ["l1.md: #1: 'target' is not allowed", "l1.md: #1: 'match' is not allowed"]);
});

test('validate: keep false produces normalized drop candidate', () => {
  const r = validateBatch({ 'l1.md': [cand({ log: 's1.md', section: 'signals', keep: false, claim: 'noisy' })] }, U, 'p', () => true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.cands.length, 1);
  assert.deepEqual(r.cands[0], {
    line: 3,
    section: 'signals',
    claim: 'noisy',
    label: 'drop',
    reason: 'not-durable',
    scope: 'p',
    keep: false,
    log: 's1.md',
    id: 's1.md:3:1',
  });
});

test('validate: ids <log>:<line>:<k>, k counts per line', () => {
  const r = validateBatch({ 'l1.md': [cand({ line: 3 }), cand({ line: 5, label: 'lesson' }), cand({ line: 3, log: 's1.md', section: 'signals', keep: false }), cand({ line: 5 })] }, U, 'p', () => true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.cands.map(x => x.id), ['l1.md:3:1', 'l1.md:5:1', 's1.md:3:1', 'l1.md:5:2']);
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
  assert.equal(run1(cand({ label: 'lesson', scope: 'ghost' }), () => false).cands[0].reason, 'unknown-project:ghost');
  assert.equal(run1(cand({ scope: 'global' }), () => false).cands[0].label, 'fact');
});

test('validateBatch: own project with non-slug chars (My_Repo, foo.js) accepted', () => {
  for (const proj of ['My_Repo', 'foo.js']) {
    const r = validateBatch({ 'l1.md': [cand({ scope: proj })] }, U, proj, () => false);
    assert.deepEqual(r.errors, []); assert.equal(r.cands.length, 1); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, proj);
  }
  assert.equal(validateBatch({ 'l1.md': [cand({ scope: 'fooxjs' })] }, U, 'foo.js', () => false).cands[0].reason, 'unknown-project:fooxjs'); // '.' is escaped
});

test('validateBatch: another project named with _, . or capitals is keep or drop, never a batch failure', () => {
  for (const other of ['My_Repo', 'foo.js']) {
    let r = validateBatch({ 'l1.md': [cand({ scope: other })] }, U, 'p', rel => rel === `knowledge/${other}`);
    assert.deepEqual(r.errors, []); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, other);
    r = validateBatch({ 'l1.md': [cand({ label: 'lesson', scope: other })] }, U, 'p', () => false);
    assert.deepEqual(r.errors, []); assert.deepEqual([r.cands[0].label, r.cands[0].reason], ['drop', `unknown-project:${other}`]);
  }
});

test('validateReport: path with . or .. segment rejected', () => {
  const rep = target => ({ target, status: 'new', summary: 's', claims: ['c1'] });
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
  assert.match(validateBatch({ 'l1.md': [cand({ log: 'other.md', line: 2 })] }, U, 'p', () => true).errors[0], /log 'other\.md' is not this unit's log or stub/);
});

function validateSetup() {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--project', 'p', '--batch', '2');
  assert.equal(r.status, 0, r.stderr);
  const id = runId(r.stdout), d = runDir(b, 'p');
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  const S = '2026-01-01-0101-stub-aaaa1111.md';
  writeFileSync(join(b, 'work/p/log', S), 'session: sess-a1\nsignals:\n- noise\nuser:\n- hello\n');
  const c = (log, o) => ({ log, line: log === C ? 13 : 9, section: 's', claim: 'claim', label: 'fact', scope: 'p', keep: true, ...o });
  return { b, id, d, A, B, C, c };
}
const rj = (d, f) => readJson(join(d, f));

test('validate: keep false requires a real stub signals line', () => {
  const { b, id, d, A, B, C, c } = validateSetup(), S = '2026-01-01-0101-stub-aaaa1111.md';
  writeFileSync(join(b, 'work/p/log', S), 'session: sess-a1\nsignals:\n- noise\nuser:\n- hello\n');
  const check = (candidate, status) => {
    writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), candidate], [B]: [c(B)] }));
    writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
    const r = run(b, 'curate', 'validate', '--run', id);
    assert.equal(r.status, status, r.stdout);
  };
  check(c(A, { line: 9, section: 'signals', keep: false }), 1);
  check(c(S, { line: 5, section: 'signals', keep: false }), 1);
  check(c(S, { line: 3, section: 'Signals:', keep: false }), 0);
});

test('validate: no facts/, lessons.json written', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { claim: 'f1' }), c(A, { label: 'lesson', scope: 'global', claim: 'l1' }), c('2026-01-01-0101-stub-aaaa1111.md', { line: 3, section: 'signals', keep: false })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { claim: 'f2' })] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.ok(!existsSync(join(d, 'facts')), 'facts/ directory should not exist');
  assert.ok(!existsSync(join(d, 'lessons.json')), 'lessons.json should not exist');
  assert.ok(!existsSync(join(d, 'todos.json')), 'todos.json should not exist');
  assert.ok(existsSync(join(d, 'claims-fact.json')));
  assert.ok(existsSync(join(d, 'claims-lesson.json')));
  assert.ok(!existsSync(join(d, 'dedup-in-fact.json')) && !existsSync(join(d, 'dedup-in-lesson.json')), 'dedup-in files removed');
  assert.ok(existsSync(join(d, 'drops.json')));
});

test('validate: candidate with log = the unit stub is accepted and keeps the stub log', () => {
  const { b, id, d, A, B, C, c } = validateSetup(), S = '2026-01-01-0101-stub-aaaa1111.md';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 5 })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(rj(d, 'claims-fact.json').map(x => x.id.split(':')[0]), [A, S, B, C]);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(S, { line: 99 })], [B]: [c(B, { log: S })] }));
  const r2 = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r2.status, 1); assert.match(r2.stdout, /line 99 not an integer in 1\.\./); assert.match(r2.stdout, new RegExp(`${B}: #1: log '${S}' is not this unit's log or stub`));
});

test('validate: failures per batch with failed line, success writes grouped files', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: missing batch-1\.json/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A), c(A, { claim: 'f2' }), c('2026-01-01-0101-stub-aaaa1111.md', { line: 3, section: 'signals', keep: false })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { label: 'lesson', scope: 'global' }), c(C, { scope: 'p' }), c(C, { scope: 'global' })] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 5 facts in 2 scopes, 1 lessons, 1 drops/);
  assert.ok(!existsSync(join(d, 'facts')));
  assert.ok(!existsSync(join(d, 'lessons.json')));
  assert.ok(!existsSync(join(d, 'todos.json')));
  for (const f of ['claims-fact', 'claims-lesson', 'drops']) assert.ok(existsSync(join(d, `${f}.json`)));
  for (const x of [...rj(d, 'claims-lesson.json'), ...rj(d, 'drops.json')]) assert.ok(!('match' in x));
  writeFileSync(join(d, 'batch-2.json'), '{bad');
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { line: 999 })], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: .*a\.md: #1: line 999/); assert.match(r.stdout, /batch-2: invalid JSON/); assert.match(r.stdout, /^failed: 1,2$/m);
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id); assert.equal(r.status, 0);
  assert.equal(run(b, 'curate', 'validate', '--run', 'nope').status, 2);
});

test('validate: size-packed batches of uneven size (2 units then 1) validate against their own units', () => {
  const b = prepBank(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-stub-cccc3333.md';
  run(b, 'curate', 'prep', '--project', 'p', '--budget', '1');
  const sz = [1, 2, 3].map(k => readFileSync(join(runDir(b, 'p'), `batch-${k}.prompt.md`), 'utf8').length);
  const r0 = run(b, 'curate', 'prep', '--project', 'p', '--budget', String(sz[0] + sz[1]));
  assert.match(r0.stdout, /3 units in 2 batches/);
  const id = runId(r0.stdout), d = runDir(b, 'p');
  assert.deepEqual(rj(d, 'units.json').batches, [[0, 1], [2]]);
  const c = (log, o) => ({ log, line: log === C ? 13 : 9, section: 's', claim: 'claim', label: 'fact', scope: 'p', keep: true, ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)], [B]: [c(B)] }));
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-2: .*b\.md: key is not a unit of this batch/); assert.match(r.stdout, /^failed: 2$/m);
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 3 facts/);
});

test('validate: re-validate leaves no stale fact files (#11)', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { scope: 'global' })], [B]: [c(B, { scope: 'global' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { scope: 'global' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(!existsSync(join(d, 'facts')));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(!existsSync(join(d, 'facts')));
});

test('validate: writes claims-<kind>, drops excluded', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { claim: 'f1' }), c(A, { label: 'lesson', scope: 'global', claim: 'l1' }), c('2026-01-01-0101-stub-aaaa1111.md', { line: 3, section: 'signals', keep: false, claim: 'd1' })], [B]: [c(B, { scope: 'ghost', claim: 'gone' })] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C, { claim: 'f2' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.deepEqual(rj(d, 'claims-fact.json').map(x => [x.id, x.scope, x.claim]), [[`${A}:9:1`, 'p', 'f1'], [`${C}:13:1`, 'p', 'f2']]);
  assert.deepEqual(rj(d, 'claims-lesson.json').map(x => [x.id, x.scope, x.claim]), [[`${A}:9:2`, 'global', 'l1']]);
  assert.ok(!existsSync(join(d, 'dedup-in-fact.json')) && !existsSync(join(d, 'dedup-in-lesson.json')));
  assert.deepEqual(rj(d, 'drops.json').map(x => [x.id, x.reason]), [['2026-01-01-0101-stub-aaaa1111.md:3:1', 'not-durable'], [`${B}:9:1`, 'unknown-project:ghost']]);
});

test('validate: writes claims-fact.json and claims-lesson.json with {id, line, section, claim, scope, log}', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({
    [A]: [
      c(A, { line: 9, section: 'secA', claim: 'f1' }),
      c(A, { line: 9, section: 'secA', label: 'lesson', scope: 'global', claim: 'l1' }),
      c('2026-01-01-0101-stub-aaaa1111.md', { line: 3, section: 'signals', keep: false, claim: 'd1' }),
    ],
    [B]: [c(B, { line: 9, section: 'secB', scope: 'ghost', claim: 'gone' })],
  }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({
    [C]: [c(C, { line: 13, section: 'secC', claim: 'f2' })],
  }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(existsSync(join(d, 'claims-fact.json')));
  assert.ok(existsSync(join(d, 'claims-lesson.json')));
  assert.deepEqual(rj(d, 'claims-fact.json'), [
    { id: `${A}:9:1`, line: 9, section: 'secA', claim: 'f1', scope: 'p', log: A },
    { id: `${C}:13:1`, line: 13, section: 'secC', claim: 'f2', scope: 'p', log: C },
  ]);
  assert.deepEqual(rj(d, 'claims-lesson.json'), [
    { id: `${A}:9:2`, line: 9, section: 'secA', claim: 'l1', scope: 'global', log: A },
  ]);
});

test('validate: lesson quote is written to claims-lesson.json verbatim, key absent when none or blank', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const q1 = 'user 2026-11-01 "có hook log-close nữa"';          // unicode
  const q2 = 'user 2026-11-01 "say "hi" now"';                    // embedded double quote
  const L = (line, claim, o = {}) => c(A, { line, label: 'lesson', scope: 'global', claim, ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [L(9, 'l1', { quote: q1 }), L(9, 'l2', { quote: q2 }), L(9, 'l3'), L(9, 'l4', { quote: '  ' })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ls = rj(d, 'claims-lesson.json');
  assert.deepEqual(ls.map(x => x.quote), [q1, q2, undefined, undefined]);
  assert.ok(!('quote' in ls[2]) && !('quote' in ls[3]), 'no quote key when none or blank');
});

test('validateBatch: quote must be a string; a newline collapses to one space; blank is dropped', () => {
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', quote: 5 })] })[0], /quote must be a string/);
  const r = validateBatch({ 'l1.md': [cand({ label: 'lesson', quote: 'user 2026-11-01 "a\nb"' }), cand({ line: 4, label: 'lesson', quote: '' })] }, U, 'p', () => true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.cands[0].quote, 'user 2026-11-01 "a b"');
  assert.ok(!('quote' in r.cands[1]));
});

test('validate: quote reaches claims-lesson.json only; claims-fact.json entries never carry it', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const q = 'user 2026-11-01 "fetch first"';
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A, { line: 9, label: 'lesson', scope: 'global', claim: 'l1', quote: q }), c(A, { line: 9, label: 'fact', scope: 'p', claim: 'f1', quote: q })], [B]: [c(B)] }));
  writeFileSync(join(d, 'batch-2.json'), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.equal(rj(d, 'claims-lesson.json')[0].quote, q);
  const fs = rj(d, 'claims-fact.json');
  assert.equal(fs.length, 3);
  assert.ok(fs.every(x => !('quote' in x)), 'fact claims carry no quote');
});

test('validate rejects keep false on Facts, Lessons and Failures', () => {
  for (const section of ['Facts', 'Lessons', 'Failures']) {
    assert.notEqual(val({ 'l1.md': [cand({ section, keep: false })] }).length, 0, section);
  }
  assert.deepEqual(val({ 'l1.md': [cand({ log: 's1.md', section: 'signals', keep: false })] }), []);
});

test('validateBatch: a curatable log line with no candidate is an error (E2)', () => {
  const UT = [{ log: 'l1.md', lines: 8, logText: 'Done:\nx\nFacts:\n- fact one\n- none\nLessons:\n- lesson two\n', stub: 's1.md', stubLines: 4, stubText: 'header\nsignals:\n- noisy\nuser:\n' }];
  const r = validateBatch({ 'l1.md': [cand({ line: 4 })] }, UT, 'p', () => true);
  assert.deepEqual(r.errors, ['l1.md: line 7 of l1.md has no candidate']);
  const ok = validateBatch({ 'l1.md': [cand({ line: 4 }), cand({ line: 7, label: 'lesson' }), cand({ log: 's1.md', section: 'signals', keep: false })] }, UT, 'p', () => true);
  assert.deepEqual(ok.errors, []);
});

test('validateBatch: an orphan stub unit is not checked for lines without a candidate (E2)', () => {
  const text = 'session: s\nsignals:\n- tool errors: 3\n  - Bash failed\nuser:\n- hi\n';
  const UT = [{ log: 'stub-1.md', lines: 6, logText: text, stubText: text, orphan: true }];
  assert.deepEqual(validateBatch({ 'stub-1.md': [] }, UT, 'p', () => true).errors, []);
});
