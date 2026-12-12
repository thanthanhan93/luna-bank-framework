import { test } from 'node:test';
import { readJson } from '../../infra/util.mjs';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateBatch, validateReport, WRITES } from './schema.mjs';
import { runT as run, runDir, runId, prepBank } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { putIn } from '../../testkit.mjs';

const U = [{ log: 'l1.md', lines: 10 }];

const cand = (o = {}) => ({ line: 3, section: 's', claim: 'c', label: 'fact', scope: 'p', ...o });

/**
 * @param {Record<string, unknown>} obj
 * @param {(p: string) => boolean} [has]
 */
const val = (obj, has = () => true) => validateBatch(obj, U, 'p', has).errors.map(e => e.message);

test('validateBatch: each error class', () => {
  assert.deepEqual(val({ 'l1.md': [cand()] }), []);
  assert.match(val({})[0], /l1\.md: no key or candidate list is not an array/);
  assert.match(val({ 'l1.md': 'nope' })[0], /l1\.md: no key or candidate list is not an array/);
  assert.deepEqual(val({ 'l1.md': [] }), []);
  assert.deepEqual(validateBatch({ 'l1.md': [] }, U, 'p', () => true).cands, []);
  assert.match(val({ 'l1.md': [cand()], 'x.md': [cand()] })[0], /x\.md: key is not a unit/);
  assert.match(val({ 'l1.md': [cand({ label: 'nope' })] })[0], /label 'nope' not in fact\|lesson/);
  for (const line of [0, 11, 1.5, '3', null]) assert.match(val({ 'l1.md': [cand({ line })] })[0], /line .* not an integer in 1\.\.10/);
  assert.match(val({ 'l1.md': [cand({ claim: ' ' })] })[0], /empty claim/);
  for (const s of [null, undefined, '', '   ', 123]) assert.match(val({ 'l1.md': [cand({ section: s })] })[0], /empty or non-string section/);
  for (const k of [undefined, true, false, 'x']) assert.deepEqual(val({ 'l1.md': [cand({ keep: k })] }), [], 'an old keep field is ignored');
  assert.equal(validateBatch({ 'l1.md': [cand({ keep: false })] }, U, 'p', () => true).cands[0].label, 'fact', 'keep false no longer drops');
  assert.ok(!('keep' in validateBatch({ 'l1.md': [cand({ keep: true })] }, U, 'p', () => true).cands[0]));
  assert.match(val({ 'l1.md': [cand({ label: 'drop' })] })[0], /label 'drop' not in fact\|lesson/);
  assert.match(val({ 'l1.md': [cand({ log: 's1.md' })] })[0], /log 's1\.md' is not this unit's log/);
  for (const s of ['has space', 'p/x', 'My_Repo/x', 'foo.js/x', null, undefined, '']) assert.match(val({ 'l1.md': [cand({ scope: s })] })[0], /fact scope .* must be <project>\|global/);
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', scope: 'has space' })] })[0], /lesson scope/);
  assert.deepEqual(val({ 'l1.md': [cand({ label: 'lesson', scope: 'global' })] }), []);
  assert.match(val({ 'l1.md': [cand({ label: 'todo', scope: 'p', intent: 'do it' })] })[0], /label 'todo' not in fact\|lesson/);
});

test('validate: match key rejected', () => {
  assert.deepEqual(val({ 'l1.md': [cand({ match: 'new' })] }), ["l1.md: #1: 'match' is not allowed"]);
  assert.deepEqual(val({ 'l1.md': [cand({ target: 'p/x' })] }), ["l1.md: #1: 'target' is not allowed"]);
  assert.deepEqual(val({ 'l1.md': [cand({ target: null, match: null })] }), ["l1.md: #1: 'target' is not allowed", "l1.md: #1: 'match' is not allowed"]);
});

test('validate: ids <log>:<line>:<k>, k counts per line', () => {
  const r = validateBatch({ 'l1.md': [cand({ line: 3 }), cand({ line: 5, label: 'lesson' }), cand({ line: 3 }), cand({ line: 5 })] }, U, 'p', () => true);
  assert.deepEqual(r.errors.map(e => e.message), []);
  assert.deepEqual(r.cands.map(x => x.id), ['l1.md:3:1', 'l1.md:5:1', 'l1.md:3:2', 'l1.md:5:2']);
});

test('validate: scope of a missing project becomes drop unknown-project:<p>, run goes on', () => {
  /**
   * @param {Record<string, unknown>} c
   * @param {(p: string) => boolean} has
   */
  const run1 = (c, has) => validateBatch({ 'l1.md': [c] }, U, 'p', has);
  let r = run1(cand({ scope: 'other' }), rel => rel === 'knowledge/other');
  assert.deepEqual(r.errors.map(e => e.message), []); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, 'other');
  r = run1(cand({ label: 'lesson', scope: 'other' }), rel => rel === 'work/other');
  assert.deepEqual(r.errors.map(e => e.message), []); assert.equal(r.cands[0].label, 'lesson');
  r = run1(cand({ scope: 'ghost' }), () => false);
  assert.deepEqual(r.errors.map(e => e.message), []); assert.equal(r.cands.length, 1);
  assert.deepEqual([r.cands[0].label, r.cands[0].reason, r.cands[0].log, r.cands[0].id], ['drop', 'unknown-project:ghost', 'l1.md', 'l1.md:3:1']);
  assert.equal(run1(cand({ label: 'lesson', scope: 'ghost' }), () => false).cands[0].reason, 'unknown-project:ghost');
  assert.equal(run1(cand({ scope: 'global' }), () => false).cands[0].label, 'fact');
});

test('validateBatch: own project with non-slug chars (My_Repo, foo.js) accepted', () => {
  for (const proj of ['My_Repo', 'foo.js']) {
    const r = validateBatch({ 'l1.md': [cand({ scope: proj })] }, U, proj, () => false);
    assert.deepEqual(r.errors.map(e => e.message), []); assert.equal(r.cands.length, 1); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, proj);
  }
  assert.equal(validateBatch({ 'l1.md': [cand({ scope: 'fooxjs' })] }, U, 'foo.js', () => false).cands[0].reason, 'unknown-project:fooxjs');
});

test('validateBatch: another project named with _, . or capitals is keep or drop, never a batch failure', () => {
  for (const other of ['My_Repo', 'foo.js']) {
    let r = validateBatch({ 'l1.md': [cand({ scope: other })] }, U, 'p', rel => rel === `knowledge/${other}`);
    assert.deepEqual(r.errors.map(e => e.message), []); assert.equal(r.cands[0].label, 'fact'); assert.equal(r.cands[0].scope, other);
    r = validateBatch({ 'l1.md': [cand({ label: 'lesson', scope: other })] }, U, 'p', () => false);
    assert.deepEqual(r.errors.map(e => e.message), []); assert.deepEqual([r.cands[0].label, r.cands[0].reason], ['drop', `unknown-project:${other}`]);
  }
});

test('validateReport: path with . or .. segment rejected', () => {
  /** @param {string} target */
  const rep = target => ({ target, status: 'updated', summary: 's', claims: ['c1'] });
  for (const p of ['../x', './x', 'a/..']) assert.deepEqual(validateReport(rep(p)), [`target '${p}' must be <scope>/<slug>`]);
  for (const p of ['My_Repo/a', 'foo.js/a']) assert.deepEqual(validateReport(rep(p)), []);
});

test('validateReport: rejects status new (writer only updates or skips)', () => {
  assert.deepEqual(validateReport({ target: 'p/n', status: 'new', summary: 's', claims: ['c1'] }), ["status 'new' not in updated|skip"]);
  assert.deepEqual(WRITES, ['updated']);
});

test('validateBatch: a candidate log is the unit log; a stub or other file is rejected', () => {
  const UP = [{ log: 'l1.md', lines: 5 }];
  /** @param {Record<string, unknown>} c */
  const v = c => validateBatch({ 'l1.md': [c] }, UP, 'p', () => true);
  assert.match(v(cand({ line: 9 })).errors[0].message, /line 9 not an integer in 1\.\.5/);
  const r = v(cand({ log: 'l1.md', line: 5 })); assert.deepEqual(r.errors.map(e => e.message), []); assert.equal(r.cands[0].log, 'l1.md');
  assert.equal(v(cand({ line: 2 })).cands[0].log, 'l1.md');
  assert.match(v(cand({ log: 's1.md', line: 2 })).errors[0].message, /log 's1\.md' is not this unit's log/);
});

function validateSetup() {
  const b = prepBank(); const r = run(b, 'curate', 'prep', '--project', 'p', '--batch', '2');
  assert.equal(r.status, 0, r.stderr);
  const id = runId(r.stdout), d = runDir(b, 'p');
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-c.md';
  /**
   * @param {string} log
   * @param {Record<string, unknown>} [o]
   */
  const c = (log, o) => ({ log, line: 9, section: 's', claim: 'claim', label: 'fact', scope: 'p', ...o });
  return { b, id, d, A, B, C, c };
}
/**
 * @param {string} d
 * @param {string} f
 */
const rj = (d, f) => readJson(join(d, f));

test('validate: a candidate whose log is the paired stub fails the batch', () => {
  const { b, id, d, A, B, C, c } = validateSetup(), S = '2026-01-01-0101-stub-aaaa1111.md';
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A), c(S, { line: 3 })], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, new RegExp(`${A}: #2: log '${S}' is not this unit's log`));
});

test('validate: no facts/, lessons.json written', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { claim: 'f1' }), c(A, { label: 'lesson', scope: 'global', claim: 'l1' })], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C, { claim: 'f2' })] }));
  const r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout);
  assert.ok(!existsSync(join(d, 'facts')), 'facts/ directory should not exist');
  assert.ok(!existsSync(join(d, 'lessons.json')), 'lessons.json should not exist');
  assert.ok(!existsSync(join(d, 'todos.json')), 'todos.json should not exist');
  assert.ok(existsSync(runFiles(d).claimsFact));
  assert.ok(existsSync(runFiles(d).claimsLesson));
  assert.ok(!existsSync(join(d, 'dedup-in-fact.json')) && !existsSync(join(d, 'dedup-in-lesson.json')), 'dedup-in files removed');
  assert.ok(existsSync(runFiles(d).drops));
});

test('validate: failures per batch with failed line, success writes grouped files', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: missing batch-1\.json/); assert.match(r.stdout, /^failed: 1,2$/m);
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A), c(A, { claim: 'f2' })], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C, { label: 'lesson', scope: 'global' }), c(C, { scope: 'p' }), c(C, { scope: 'global' })] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 5 facts in 2 scopes, 1 lessons, 0 drops/);
  assert.ok(!existsSync(join(d, 'facts')));
  assert.ok(!existsSync(join(d, 'lessons.json')));
  assert.ok(!existsSync(join(d, 'todos.json')));
  for (const f of /** @type {const} */ (['claims-fact', 'claims-lesson', 'drops'])) assert.ok(existsSync(join(runFiles(d).dir, { 'claims-fact': 'validate', 'claims-lesson': 'validate', drops: 'validate' }[f], `${f}.json`)));
  for (const x of [...readJson(runFiles(d).claimsLesson), ...readJson(runFiles(d).drops)]) assert.ok(!('match' in x));
  putIn(runFiles(d).extractOut(2), '{bad');
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { line: 999 })], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-1: .*a\.md: #1: line 999/); assert.match(r.stdout, /batch-2: invalid JSON/); assert.match(r.stdout, /^failed: 1,2$/m);
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  r = run(b, 'curate', 'validate', '--run', id); assert.equal(r.status, 0);
  assert.equal(run(b, 'curate', 'validate', '--run', 'nope').status, 2);
});

test('validate: size-packed batches of uneven size (2 units then 1) validate against their own units', () => {
  const b = prepBank(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-c.md';
  run(b, 'curate', 'prep', '--project', 'p', '--budget', '1');
  const sz = [1, 2, 3].map(k => readFileSync(runFiles(runDir(b, 'p')).prepPrompt(k), 'utf8').length);
  for (const x of readdirSync(join(b, '.cache/curate')).filter(n => /^\d{8}-/.test(n))) putIn(join(b, '.cache/curate', x, 'status.json'), JSON.stringify({ state: 'failed', project: 'p', step: 'extract', at: Date.now() }));
  const r0 = run(b, 'curate', 'prep', '--project', 'p', '--budget', String(sz[0] + sz[1]));
  assert.match(r0.stdout, /3 units in 2 batches/);
  const id = runId(r0.stdout), d = runDir(b, 'p');
  assert.deepEqual(rj(d, 'units.json').batches, [[0, 1], [2]]);
  /**
   * @param {string} log
   * @param {Record<string, unknown>} [o]
   */
  const c = (log, o) => ({ log, line: 9, section: 's', claim: 'claim', label: 'fact', scope: 'p', ...o });
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)], [B]: [c(B)] }));
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1); assert.match(r.stdout, /batch-2: .*b\.md: key is not a unit of this batch/); assert.match(r.stdout, /^failed: 2$/m);
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /validated 2 batches: 3 facts/);
});

test('validate: re-validate leaves no stale fact files (#11)', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { scope: 'global' })], [B]: [c(B, { scope: 'global' })] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C, { scope: 'global' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(!existsSync(join(d, 'facts')));
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A)], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(!existsSync(join(d, 'facts')));
});

test('validate: writes claims-<kind>, drops excluded', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { claim: 'f1' }), c(A, { label: 'lesson', scope: 'global', claim: 'l1' })], [B]: [c(B, { scope: 'ghost', claim: 'gone' })] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C, { claim: 'f2' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  /** @type {Array<{ id: string, scope: string, claim: string }>} */
  const facts = readJson(runFiles(d).claimsFact);
  assert.deepEqual(facts.map(x => [x.id, x.scope, x.claim]), [[`${A}:9:1`, 'p', 'f1'], [`${C}:9:1`, 'p', 'f2']]);
  /** @type {Array<{ id: string, scope: string, claim: string }>} */
  const lessons = readJson(runFiles(d).claimsLesson);
  assert.deepEqual(lessons.map(x => [x.id, x.scope, x.claim]), [[`${A}:9:2`, 'global', 'l1']]);
  assert.ok(!existsSync(join(d, 'dedup-in-fact.json')) && !existsSync(join(d, 'dedup-in-lesson.json')));
  /** @type {Array<{ id: string, reason: string }>} */
  const drops = readJson(runFiles(d).drops);
  assert.deepEqual(drops.map(x => [x.id, x.reason]), [[`${B}:9:1`, 'unknown-project:ghost']]);
});

test('validate: writes claims-fact.json and claims-lesson.json with {id, line, section, claim, scope, log}', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  putIn(runFiles(d).extractOut(1), JSON.stringify({
    [A]: [
      c(A, { line: 9, section: 'secA', claim: 'f1' }),
      c(A, { line: 9, section: 'secA', label: 'lesson', scope: 'global', claim: 'l1' }),
    ],
    [B]: [c(B, { line: 9, section: 'secB', scope: 'ghost', claim: 'gone' })],
  }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({
    [C]: [c(C, { line: 9, section: 'secC', claim: 'f2' })],
  }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.ok(existsSync(runFiles(d).claimsFact));
  assert.ok(existsSync(runFiles(d).claimsLesson));
  assert.deepEqual(readJson(runFiles(d).claimsFact), [
    { id: `${A}:9:1`, line: 9, section: 'secA', claim: 'f1', scope: 'p', log: A },
    { id: `${C}:9:1`, line: 9, section: 'secC', claim: 'f2', scope: 'p', log: C },
  ]);
  assert.deepEqual(readJson(runFiles(d).claimsLesson), [
    { id: `${A}:9:2`, line: 9, section: 'secA', claim: 'l1', scope: 'global', log: A },
  ]);
});

test('validate: lesson quote is written to claims-lesson.json verbatim, key absent when none or blank', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const q1 = 'user 2026-11-01 "có hook log-close nữa"';
  const q2 = 'user 2026-11-01 "say "hi" now"';
  /**
   * @param {number} line
   * @param {string} claim
   * @param {Record<string, unknown>} [o]
   */
  const L = (line, claim, o = {}) => c(A, { line, label: 'lesson', scope: 'global', claim, ...o });
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [L(9, 'l1', { quote: q1 }), L(9, 'l2', { quote: q2 }), L(9, 'l3'), L(9, 'l4', { quote: '  ' })], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  /** @type {Array<{ quote?: string }>} */
  const ls = readJson(runFiles(d).claimsLesson);
  assert.deepEqual(ls.map(x => x.quote), [q1, q2, undefined, undefined]);
  assert.ok(!('quote' in ls[2]) && !('quote' in ls[3]), 'no quote key when none or blank');
});

test('validateBatch: quote must be a string; a newline collapses to one space; blank is dropped', () => {
  assert.match(val({ 'l1.md': [cand({ label: 'lesson', quote: 5 })] })[0], /quote must be a string/);
  const r = validateBatch({ 'l1.md': [cand({ label: 'lesson', quote: 'user 2026-11-01 "a\nb"' }), cand({ line: 4, label: 'lesson', quote: '' })] }, U, 'p', () => true);
  assert.deepEqual(r.errors.map(e => e.message), []);
  assert.equal(r.cands[0].quote, 'user 2026-11-01 "a b"');
  assert.ok(!('quote' in r.cands[1]));
});

test('validate: quote reaches claims-lesson.json only; claims-fact.json entries never carry it', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const q = 'user 2026-11-01 "fetch first"';
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { line: 9, label: 'lesson', scope: 'global', claim: 'l1', quote: q }), c(A, { line: 9, label: 'fact', scope: 'p', claim: 'f1', quote: q })], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  assert.equal(readJson(runFiles(d).claimsLesson)[0].quote, q);
  /** @type {Array<Record<string, unknown>>} */
  const fs = readJson(runFiles(d).claimsFact);
  assert.equal(fs.length, 3);
  assert.ok(fs.every(x => !('quote' in x)), 'fact claims carry no quote');
});

test('validateBatch: a curatable log line with no candidate is an error (E2)', () => {
  const UT = [{ log: 'l1.md', lines: 8, logText: 'Done:\nx\nFacts:\n- fact one\n- none\nLessons:\n- lesson two\n' }];
  const r = validateBatch({ 'l1.md': [cand({ line: 4 })] }, UT, 'p', () => true);
  assert.deepEqual(r.errors.map(e => e.message), ['l1.md: line 7 of l1.md has no candidate']);
  const ok = validateBatch({ 'l1.md': [cand({ line: 4 }), cand({ line: 7, label: 'lesson' })] }, UT, 'p', () => true);
  assert.deepEqual(ok.errors.map(e => e.message), []);
});

test('findings: validate records every batch error line on each call, with src for an out-of-range line', () => {
  const { b, id, d, A, B, c } = validateSetup();
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A, { line: 999 })], [B]: [c(B)] }));
  let r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(r.status, 1);
  const first = readFindings(d);
  assert.ok(first.length >= 2 && first.every(f => f.severity === 'error' && f.step === 'validate'), JSON.stringify(first));
  const outLine = first.find(f => /line 999/.test(f.message));
  assert.equal(outLine.src, `${A}:999`);
  assert.match(outLine.message, /^batch-1: /);
  const missing = first.find(f => f.message === 'batch-2: missing batch-2.json');
  assert.ok(missing && !('src' in missing));
  r = run(b, 'curate', 'validate', '--run', id);
  assert.equal(readFindings(d).length, 2 * first.length, 're-validate appends its lines again');
});

test('findings: validate records each dropped claim with its log line', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A), c(A, { scope: 'ghost' })], [B]: [c(B)] }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const D = readFindings(d).filter(f => f.severity === 'dropped');
  assert.deepEqual(D.map(f => [f.step, f.src]), [['validate', `${A}:9`]]);
  assert.match(D[0].message, /unknown-project:ghost/);
});

test('validate: unit loadedSkills flows to claims-lesson.json loaded_skills only, omitted when absent and never on claims-fact.json', () => {
  const { b, id, d, A, B, C, c } = validateSetup();
  const unitsPath = join(d, 'units.json');
  const u = readJson(unitsPath);
  u.units[0].loadedSkills = ['skills/global/g-sk/SKILL.md', 'skills/p/p-sk/SKILL.md'];
  putIn(unitsPath, JSON.stringify(u));
  putIn(runFiles(d).extractOut(1), JSON.stringify({
    [A]: [c(A, { label: 'lesson', scope: 'global', claim: 'l-loaded' }), c(A, { label: 'fact', scope: 'p', claim: 'f-loaded' })],
    [B]: [c(B, { label: 'lesson', scope: 'p', claim: 'l-plain' })],
  }));
  putIn(runFiles(d).extractOut(2), JSON.stringify({ [C]: [c(C)] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  /** @type {Array<{ log: string, loaded_skills?: string[] }>} */
  const lessons = readJson(runFiles(d).claimsLesson);
  const loadedA = lessons.find(x => x.log === A);
  assert.ok(loadedA);
  assert.deepEqual(loadedA.loaded_skills, ['skills/global/g-sk/SKILL.md', 'skills/p/p-sk/SKILL.md']);
  const plainB = lessons.find(x => x.log === B);
  assert.ok(plainB);
  assert.ok(!('loaded_skills' in plainB), 'unit without loadedSkills omits loaded_skills');
  /** @type {Array<Record<string, unknown>>} */
  const facts = readJson(runFiles(d).claimsFact);
  assert.ok(facts.every(x => !('loaded_skills' in x)), 'fact claims never carry loaded_skills');
});
