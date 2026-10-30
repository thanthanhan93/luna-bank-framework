// Tests for the curate decision ledger: line format, validation, merge (Tasks 1-3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionKey, validateDecision, mergeDecisions } from './curate-ledger.mjs';

// Fixtures: one valid example per producer shape.
const base = { src: 'work/p/log/a.md', run: '20261030-120000-p', date: '2026-10-30' };
const ruleDecline = (o = {}) => ({ layer: 'rule', target: 'rules/p/rule-x.md', kind: 'new', reason: 'backed by log', summary: 'Do the thing', claims: ['a.md:2:1'], ...base, ...o });
const ruleSkip = (o = {}) => ({ layer: 'rule', target: 'rules/p/c.md', kind: 'skip', skip: 'no-evidence', reason: 'lesson', summary: '', claims: [], ...base, ...o });
const noteSkip = (o = {}) => ({ layer: 'note', target: 'p/note-one', kind: 'skip', skip: 'thin', reason: 'thin', summary: 'a note', claims: ['a.md:2:1'], ...base, ...o });

const problem = (d, re) => {
  const ps = validateDecision(d);
  return ps.find(p => re.test(p));
};

// ---- Task 1: validation ----

test('validateDecision accepts a rule decline, a drafter skip and a note skip', () => {
  assert.deepEqual(validateDecision(ruleDecline()), []);
  assert.deepEqual(validateDecision(ruleSkip()), []);
  assert.deepEqual(validateDecision(noteSkip()), []);
});

test('validateDecision rejects kind new on a note', () => {
  assert.ok(problem(noteSkip({ kind: 'new', skip: undefined }), /kind/));
});

test('validateDecision rejects skip set with kind new', () => {
  assert.ok(problem(ruleDecline({ skip: 'no-evidence' }), /skip/));
});

test('validateDecision rejects kind skip without skip', () => {
  assert.ok(problem(ruleSkip({ skip: undefined }), /skip/));
});

test('validateDecision rejects a rule skip with a note enum value', () => {
  assert.ok(problem(ruleSkip({ skip: 'thin' }), /thin/));
});

test('validateDecision rejects a note skip with a drafter enum value', () => {
  assert.ok(problem(noteSkip({ skip: 'no-evidence' }), /no-evidence/));
});

test('validateDecision rejects an empty reason', () => {
  assert.ok(problem(ruleDecline({ reason: '' }), /reason/));
});

test('validateDecision rejects a bad date', () => {
  assert.ok(problem(ruleDecline({ date: '2026-1-1' }), /date/));
});

test('validateDecision rejects claims as a string', () => {
  assert.ok(problem(ruleDecline({ claims: 'a' }), /claims/));
});

test('validateDecision rejects a missing target', () => {
  assert.ok(problem(ruleDecline({ target: undefined }), /target/));
});

// ---- Task 1: merge key ----

test('decisionKey ignores case and punctuation in summary', () => {
  assert.equal(decisionKey(ruleDecline({ summary: 'Do the Thing!' })), decisionKey(ruleDecline({ summary: 'do the thing' })));
});

test('decisionKey differs by layer', () => {
  const a = noteSkip();
  const b = { ...a, layer: 'rule', skip: 'no-evidence' };
  assert.notEqual(decisionKey(a), decisionKey(b));
});

test('decisionKey differs by target', () => {
  assert.notEqual(decisionKey(ruleDecline()), decisionKey(ruleDecline({ target: 'rules/p/other.md' })));
});

test('decisionKey differs by skip', () => {
  assert.notEqual(decisionKey(ruleSkip()), decisionKey(ruleSkip({ skip: 'user-ordered' })));
});

// ---- Task 1: merge ----

test('mergeDecisions: same key updates run/date/src/reason, unions claims, keeps position', () => {
  const A = ruleDecline({ claims: ['x:1:1'], run: 'r1', date: '2026-10-01' });
  const B = noteSkip({ target: 'p/other' });
  const A2 = { ...A, run: 'r2', date: '2026-10-30', claims: ['y:2:1'], src: 'work/p/log/b.md', reason: 'newer reason', summary: 'Do the thing!' };
  const out = mergeDecisions([A, B], [A2]);
  assert.equal(out.length, 2);
  assert.equal(out[0].run, 'r2');
  assert.equal(out[0].date, '2026-10-30');
  assert.deepEqual(out[0].claims, ['x:1:1', 'y:2:1']);
  assert.deepEqual(out[1], B);
});

test('mergeDecisions: new key appends', () => {
  const out = mergeDecisions([ruleDecline()], [noteSkip()]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], noteSkip());
});

test('mergeDecisions: identical incoming is a no-op', () => {
  const ex = [ruleDecline(), ruleSkip()];
  assert.deepEqual(mergeDecisions(ex, [ruleDecline(), ruleSkip()]), ex);
});

test('mergeDecisions: duplicate keys inside incoming merge into one', () => {
  const a1 = ruleDecline({ claims: ['x:1:1'], run: 'r1' });
  const a2 = ruleDecline({ claims: ['y:2:1'], run: 'r2', date: '2026-10-29' });
  const out = mergeDecisions([], [a1, a2]);
  assert.equal(out.length, 1);
  assert.equal(out[0].run, 'r2');
  assert.deepEqual(out[0].claims, ['x:1:1', 'y:2:1']);
});

test('mergeDecisions does not mutate its inputs', () => {
  const ex = [ruleDecline()];
  const inc = [ruleDecline({ run: 'r2', claims: ['y:2:1'] })];
  const exCopy = structuredClone(ex), incCopy = structuredClone(inc);
  mergeDecisions(ex, inc);
  assert.deepEqual(ex, exCopy);
  assert.deepEqual(inc, incCopy);
});
