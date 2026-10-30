// Tests for the curate decision ledger: line format, validation, merge (Tasks 1-3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionKey, validateDecision, mergeDecisions, readLedger, recordDecisions, migrateDeclined, LEDGER_REL, OLD_DECLINED_REL } from './curate-ledger.mjs';
import { existsSync, readFileSync, writeFileSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put } from './testkit.mjs';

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

// ---- Task 2: IO and migration ----

test('readLedger: missing file -> []', () => {
  assert.deepEqual(readLedger(mkbank()), []);
});

test('recordDecisions writes curate/decisions.jsonl, one JSON per line, creates curate/, return 1', () => {
  const b = mkbank();
  assert.equal(recordDecisions([ruleDecline()], b), 1);
  const f = join(b, LEDGER_REL);
  assert.ok(existsSync(f));
  const ls = readFileSync(f, 'utf8').split('\n');
  assert.deepEqual(ls.slice(-1), ['']); // \n terminated
  assert.deepEqual(JSON.parse(ls[0]), ruleDecline());
  assert.deepEqual(readLedger(b), [ruleDecline()]);
});

test('recordDecisions rerun with the same lines changes nothing: return 0, bytes identical, mtime untouched', () => {
  const b = mkbank();
  recordDecisions([ruleDecline()], b);
  const f = join(b, LEDGER_REL);
  utimesSync(f, 1000000, 1000000); // pin a distinctive mtime
  const bytes = readFileSync(f, 'utf8');
  assert.equal(recordDecisions([ruleDecline()], b), 0);
  assert.equal(readFileSync(f, 'utf8'), bytes);
  assert.equal(statSync(f).mtimeMs, 1000000 * 1000); // seconds -> ms
});

test('recordDecisions: same key later run merges instead of appending', () => {
  const b = mkbank();
  recordDecisions([ruleDecline({ run: 'r1', date: '2026-10-01', claims: ['x:1:1'] })], b);
  assert.equal(recordDecisions([ruleDecline({ run: 'r2', date: '2026-10-30', claims: ['y:2:1'] })], b), 1);
  const out = readLedger(b);
  assert.equal(out.length, 1);
  assert.equal(out[0].run, 'r2');
  assert.deepEqual(out[0].claims, ['x:1:1', 'y:2:1']);
});

test('recordDecisions: invalid incoming line throws and writes nothing', () => {
  const b = mkbank();
  assert.throws(() => recordDecisions([ruleDecline({ reason: '' })], b), /decision .*reason/);
  assert.ok(!existsSync(join(b, 'curate')));
});

test('readLedger: malformed JSON line throws naming line 2', () => {
  const b = mkbank();
  put(b, LEDGER_REL, JSON.stringify(ruleDecline()) + '\n{not json\n');
  assert.throws(() => readLedger(b), /curate\/decisions\.jsonl:2:/);
});

test('readLedger: schema-invalid line throws naming the line', () => {
  const b = mkbank();
  const bad = ruleSkip({ skip: undefined });
  put(b, LEDGER_REL, JSON.stringify(ruleDecline()) + '\n' + JSON.stringify(bad) + '\n');
  assert.throws(() => readLedger(b), /curate\/decisions\.jsonl:2:.*skip/s);
});

const OLD = (o = {}) => JSON.stringify({ target: 'rules/p/rule-a.md', kind: 'edit', summary: 'Rule a', src: 'work/p/log/a.md', run: '20261029-100000-p', date: '2026-10-29', reason: 'user declined', ...o });

test('migrateDeclined: old lines become layer:rule decisions, old file removed', () => {
  const b = mkbank();
  put(b, OLD_DECLINED_REL, OLD() + '\n' + OLD({ target: 'rules/p/rule-b.md', kind: 'new', summary: 'Rule b', reason: undefined }) + '\n');
  assert.equal(migrateDeclined(b), true);
  const out = readLedger(b);
  assert.equal(out.length, 2);
  for (const d of out) {
    assert.equal(d.layer, 'rule');
    assert.deepEqual(d.claims, []);
  }
  assert.equal(out[0].reason, 'user declined');
  assert.equal(out[1].reason, '(no reason recorded)');
  assert.ok(!existsSync(join(b, OLD_DECLINED_REL)));
});

test('migrateDeclined merges into an existing ledger and is idempotent', () => {
  const b = mkbank();
  recordDecisions([ruleDecline({ target: 'rules/p/rule-a.md', summary: 'Rule a', kind: 'edit', run: 'r1' })], b);
  put(b, OLD_DECLINED_REL, OLD({ run: 'r2' }) + '\n' + OLD({ target: 'rules/p/rule-c.md', summary: 'Rule c' }) + '\n');
  assert.equal(migrateDeclined(b), true);
  const out = readLedger(b);
  assert.equal(out.length, 2);
  assert.equal(out.find(d => d.target === 'rules/p/rule-a.md').run, 'r2'); // merged, not appended
  const f = join(b, LEDGER_REL), bytes = readFileSync(f, 'utf8');
  assert.equal(migrateDeclined(b), false); // old file gone: no-op
  assert.equal(readFileSync(f, 'utf8'), bytes);
});

test('readLedger triggers the migration', () => {
  const b = mkbank();
  put(b, OLD_DECLINED_REL, OLD() + '\n');
  assert.equal(readLedger(b).length, 1);
  assert.ok(!existsSync(join(b, OLD_DECLINED_REL)));
});
