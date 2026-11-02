// Tests for the curate decision ledger: line format, validation, merge (Tasks 1-3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionKey, validateDecision, mergeDecisions, readLedger, recordDecisions, migrateDeclined, parseLedgerLines, LEDGER_REL, OLD_DECLINED_REL, sliceFor, SLICE_DAYS, SLICE_MAX, LAYER, isDraftLayer, DRAFT_SKIPS } from './ledger.mjs';
import { existsSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put } from '../testkit.mjs';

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

test('migrateDeclined: a malformed legacy line throws naming rules/declined.jsonl and its line', () => {
  const b = mkbank();
  put(b, OLD_DECLINED_REL, OLD() + '\n{not json\n');
  assert.throws(() => migrateDeclined(b), /rules\/declined\.jsonl:2: invalid JSON/);
});

test('migrateDeclined: a schema-invalid legacy line throws naming the line', () => {
  const b = mkbank();
  put(b, OLD_DECLINED_REL, OLD({ date: '2026-1-1' }) + '\n');
  assert.throws(() => readLedger(b), /rules\/declined\.jsonl:1:.*date/s);
});

// ---- parseLedgerLines: pure parse shared by readLedger and bank check ----

test('parseLedgerLines: decisions carry line numbers, blanks skipped', () => {
  const out = parseLedgerLines(JSON.stringify(ruleDecline()) + '\n\n' + JSON.stringify(noteSkip()) + '\n');
  assert.deepEqual(out, [
    { line: 1, decision: ruleDecline() },
    { line: 3, decision: noteSkip() },
  ]);
});

test('parseLedgerLines: problems carry line numbers, one entry per bad line', () => {
  const out = parseLedgerLines('{not json\n' + JSON.stringify(ruleSkip({ skip: undefined })) + '\n' + JSON.stringify(ruleDecline()) + '\n');
  assert.deepEqual(out, [
    { line: 1, problem: 'invalid JSON' },
    { line: 2, problem: validateDecision(ruleSkip({ skip: undefined }))[0] },
    { line: 3, decision: ruleDecline() },
  ]);
});

// ---- Task 3: bounded slices ----

const NOW = new Date('2026-10-30T12:00:00');
const header = layer => `# decisions (layer=${layer}, last ${SLICE_DAYS} days, newest first; one line each)`;
const dataLines = out => out.split('\n').slice(1).filter(Boolean);

test('sliceFor: only the requested layer', () => {
  const out = sliceFor([ruleDecline(), noteSkip({ target: 'p/note-x' })], 'rule', NOW);
  assert.ok(out.includes('rules/p/rule-x.md'));
  assert.ok(!out.includes('p/note-x'));
});

test('sliceFor: drops lines older than 90 days, keeps day 90 (cutoff 2026-08-01)', () => {
  const out = sliceFor([
    noteSkip({ target: 'p/old', date: '2026-07-31' }),
    noteSkip({ target: 'p/edge', date: '2026-08-01' }),
  ], 'note', NOW);
  assert.ok(!out.includes('p/old'));
  assert.ok(out.includes('p/edge'));
});

test('sliceFor: newest first', () => {
  const out = sliceFor([
    noteSkip({ target: 'p/older', date: '2026-10-01' }),
    noteSkip({ target: 'p/newer', date: '2026-10-29' }),
  ], 'note', NOW);
  assert.ok(dataLines(out)[0].includes('p/newer'));
  assert.ok(dataLines(out)[1].includes('p/older'));
});

test('sliceFor: rule decline line carries src, run, reason (exact string)', () => {
  assert.equal(sliceFor([ruleDecline()], 'rule', NOW),
    header('rule') + '\n2026-10-30 declined-new rules/p/rule-x.md | Do the thing | reason: backed by log | src: work/p/log/a.md | run: 20261030-120000-p\n');
});

test('sliceFor: rule skip falls back to reason when summary is empty (exact string)', () => {
  assert.equal(sliceFor([ruleSkip()], 'rule', NOW),
    header('rule') + '\n2026-10-30 skip:no-evidence rules/p/c.md | lesson\n');
});

test('sliceFor: note skip line (exact string)', () => {
  assert.equal(sliceFor([noteSkip()], 'note', NOW),
    header('note') + '\n2026-10-30 skip:thin p/note-one | a note | thin\n');
});

test('sliceFor: clips long summary/reason to 80 chars and collapses newlines', () => {
  const long = 'word '.repeat(30); // 150 chars, spaces only
  const out = sliceFor([noteSkip({ summary: long, reason: `multi\nline\n${long}` })], 'note', NOW);
  const line = dataLines(out)[0];
  const summary = line.split(' | ')[1], reason = line.split(' | ')[2];
  assert.ok(summary.length <= 80 && summary.endsWith('…'));
  assert.ok(reason.length <= 80 && reason.endsWith('…'));
  assert.ok(!line.includes('\n') || line.split('\n').length === 1);
});

test(`sliceFor: bounded to SLICE_MAX bytes, whole lines, newest first (SLICE_DAYS=${SLICE_DAYS})`, () => {
  const many = Array.from({ length: 5000 }, (_, i) => noteSkip({ target: `p/note-${i}`, date: '2026-10-15' }));
  const out = sliceFor(many, 'note', NOW);
  assert.ok(Buffer.byteLength(out) <= SLICE_MAX);
  assert.equal(out.split('\n')[0], header('note'));
  assert.ok(dataLines(out)[0].includes('p/note-4999')); // ties: later ledger line first
  assert.ok(out.endsWith('\n'));
  for (const l of dataLines(out)) assert.match(l, /^\d{4}-\d{2}-\d{2} skip:/);
});

test('sliceFor: empty or all-old ledger -> header line only', () => {
  assert.equal(sliceFor([], 'rule', NOW), header('rule') + '\n');
  assert.equal(sliceFor([noteSkip({ date: '2026-01-01' })], 'note', NOW), header('note') + '\n');
});

// ---- skill layer ----

const skillDecline = (o = {}) => ({ layer: 'skill', target: 'skills/global/x/SKILL.md', kind: 'new', reason: 'not needed', summary: 'Do the skill thing', claims: ['a.md:2:1'], ...base, ...o });
const skillSkip = (o = {}) => ({ layer: 'skill', target: 'skills/global/x/SKILL.md', kind: 'skip', skip: 'not-rule', reason: 'lesson', summary: '', claims: [], ...base, ...o });

test('validateDecision accepts skill new, edit and a drafter skip', () => {
  assert.deepEqual(validateDecision(skillDecline()), []);
  assert.deepEqual(validateDecision(skillDecline({ kind: 'edit' })), []);
  assert.deepEqual(validateDecision(skillSkip()), []);
});

test('validateDecision rejects a skill skip with a note-only reason', () => {
  assert.ok(problem(skillSkip({ skip: 'in-repo' }), /in-repo/));
});

test('validateDecision: kind new on a note names the rule and skill layers', () => {
  assert.ok(problem(noteSkip({ kind: 'new', skip: undefined }), /rule, skill and guard/));
});

test('validateDecision: bad layer message lists rule|note|skill|guard', () => {
  assert.ok(problem(ruleDecline({ layer: 'foo' }), /must be rule\|note\|skill\|guard/));
});

test('sliceFor: skill rows only, within 90 days, skip line in the rule shape', () => {
  const out = sliceFor([
    skillSkip({ target: 'skills/global/old/SKILL.md', date: '2026-07-31' }),
    skillSkip({ reason: 'lesson text' }),
    skillDecline({ target: 'skills/global/y/SKILL.md' }),
    ruleDecline(),
  ], 'skill', NOW);
  assert.ok(!out.includes('old/SKILL.md'));
  assert.ok(!out.includes('rules/p/rule-x.md'));
  assert.equal(dataLines(out).length, 2);
  assert.ok(out.includes('2026-10-30 skip:not-rule skills/global/x/SKILL.md | lesson text\n'));
});

// ---- guard layer ----

const guardTarget = 'guards/global/no-force-push/GUARD.md';
const guardDecline = (o = {}) => ({ layer: 'guard', target: guardTarget, kind: 'new', reason: 'user declined', summary: 'Block force push', claims: ['a.md:2:1'], ...base, ...o });
const guardSkip = (o = {}) => ({ layer: 'guard', target: guardTarget, kind: 'skip', skip: 'not-rule', reason: 'lesson', summary: '', claims: [], ...base, ...o });

test("LAYER.guard is 'guard', isDraftLayer covers rule, skill and guard only, DRAFT_SKIPS unchanged", () => {
  assert.equal(LAYER.guard, 'guard');
  for (const l of ['rule', 'skill', 'guard']) assert.equal(isDraftLayer(l), true);
  for (const l of ['note', 'guards', 'Guard', '', undefined]) assert.equal(isDraftLayer(l), false);
  assert.deepEqual(DRAFT_SKIPS, ['no-evidence', 'not-rule', 'user-ordered', 'covered']);
  assert.deepEqual(LAYER, { rule: 'rule', skill: 'skill', note: 'note', guard: 'guard' });
});

test('validateDecision accepts guard new, edit and a drafter skip', () => {
  assert.deepEqual(validateDecision(guardDecline()), []);
  assert.deepEqual(validateDecision(guardDecline({ kind: 'edit' })), []);
  assert.deepEqual(validateDecision(guardSkip()), []);
  for (const skip of DRAFT_SKIPS) assert.deepEqual(validateDecision(guardSkip({ skip })), []);
});

test('validateDecision rejects a guard skip with a note-only reason', () => {
  assert.ok(problem(guardSkip({ skip: 'in-repo' }), /in-repo/));
});

test('validateDecision still rejects an unknown layer, plural and wrong-case guard included', () => {
  for (const layer of ['foo', 'guards', 'Guard', '']) {
    assert.ok(problem(guardDecline({ layer }), /must be rule\|note\|skill\|guard/), `layer '${layer}'`);
  }
});

test('validateDecision: kind new or edit on a note is still rejected', () => {
  assert.ok(problem(noteSkip({ kind: 'new', skip: undefined }), /rule, skill and guard/));
  assert.ok(problem(noteSkip({ kind: 'edit', skip: undefined }), /rule, skill and guard/));
});

test('validateDecision: guard keeps the shared field rules', () => {
  assert.ok(problem(guardDecline({ reason: '' }), /reason/));
  assert.ok(problem(guardDecline({ target: '' }), /target/));
  assert.ok(problem(guardDecline({ date: '2026-1-1' }), /date/));
  assert.ok(problem(guardDecline({ claims: 'a' }), /claims/));
  assert.ok(problem(guardDecline({ skip: 'not-rule' }), /skip set but kind is not skip/));
});

test('decisionKey separates guard from rule and skill on the same target and summary', () => {
  const g = decisionKey(guardDecline({ target: 'x/T.md' }));
  const r = decisionKey(ruleDecline({ target: 'x/T.md', summary: 'Block force push' }));
  const s = decisionKey(skillDecline({ target: 'x/T.md', summary: 'Block force push' }));
  assert.notEqual(g, r);
  assert.notEqual(g, s);
  assert.notEqual(r, s);
});

test('recordDecisions and readLedger round-trip a guard line; parseLedgerLines accepts it', () => {
  const b = mkbank();
  const lines = [guardDecline(), guardSkip({ target: 'guards/p/x/GUARD.md' })];
  assert.equal(recordDecisions(lines, b), 2);
  assert.deepEqual(readLedger(b), lines);
  const [parsed] = parseLedgerLines(JSON.stringify(guardDecline()) + '\n');
  assert.ok(parsed.decision);
  assert.equal(parsed.problem, undefined);
});

test('sliceFor: guard rows only, within 90 days, skip line in the rule shape, decline line in the shared shape', () => {
  const out = sliceFor([
    guardSkip({ target: 'guards/global/old/GUARD.md', date: '2026-07-31' }),
    guardSkip({ reason: 'lesson text' }),
    guardDecline({ target: 'guards/global/y/GUARD.md' }),
    ruleDecline(),
    skillSkip(),
    noteSkip(),
  ], 'guard', NOW);
  assert.ok(!out.includes('old/GUARD.md'));
  assert.ok(!out.includes('rules/p/rule-x.md'));
  assert.ok(!out.includes('skills/global/x/SKILL.md'));
  assert.ok(!out.includes('p/note-one'));
  assert.equal(dataLines(out).length, 2);
  assert.ok(out.includes(`2026-10-30 skip:not-rule ${guardTarget} | lesson text\n`));
  assert.ok(out.includes('declined-new guards/global/y/GUARD.md | Block force push | reason: user declined | src: work/p/log/a.md | run: 20261030-120000-p\n'));
});

test('sliceFor: guard slice with no guard rows is the header line only', () => {
  assert.equal(sliceFor([ruleDecline(), skillSkip(), noteSkip()], 'guard', NOW), header('guard') + '\n');
  assert.equal(sliceFor([], 'guard', NOW), header('guard') + '\n');
});

test('sliceFor: rule, skill and note slices are unchanged when guard lines are present', () => {
  const led = [ruleDecline(), noteSkip(), guardDecline()];
  assert.equal(sliceFor(led, 'rule', NOW), sliceFor([ruleDecline()], 'rule', NOW));
  assert.equal(sliceFor(led, 'note', NOW), sliceFor([noteSkip()], 'note', NOW));
});

test('DRAFT_SKIPS has covered: rule and skill skips accept it, note skips reject it, old no-evidence stays valid', () => {
  assert.ok(DRAFT_SKIPS.includes('covered'));
  assert.deepEqual(validateDecision(ruleSkip({ skip: 'covered', reason: 'covered by rules/p/x.md' })), []);
  assert.deepEqual(validateDecision(ruleSkip({ layer: 'skill', target: 'skills/p/s/SKILL.md', skip: 'covered' })), []);
  assert.ok(problem(noteSkip({ skip: 'covered' }), /covered/));
  assert.deepEqual(validateDecision(ruleSkip({ skip: 'no-evidence' })), []);
});
