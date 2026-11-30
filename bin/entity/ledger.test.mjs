import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_SKIPS, SKIP_REASONS, decisionKey, norm, validateDecision, mergeDecisions, readLedger, recordDecisions, parseLedgerLines, LEDGER_REL, sliceFor, SLICE_DAYS } from './ledger.mjs';
import { cfgDefault } from '../infra/config.mjs';
const SLICE_MAX = cfgDefault('context.ledger_slice_bytes');
import { existsSync, readFileSync, statSync, utimesSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put } from '../testkit.mjs';
import { cacheRoot, initCacheDir } from './cache.mjs';
import { takeLock, lockToken, releaseLock } from '../infra/lock.mjs';

const base = { src: 'work/p/log/a.md', run: '20261030-120000-p', date: '2026-10-30' };
/** @param {Record<string, unknown>} [o] */
const ruleDecline = (o = {}) => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'rule', target: 'rules/p/rule-x.md', kind: 'new', reason: 'backed by log', summary: 'Do the thing', claims: ['a.md:2:1'], ...base, ...o });
/** @param {Record<string, unknown>} [o] */
const ruleSkip = (o = {}) => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'rule', target: 'rules/p/c.md', kind: 'skip', skip: 'no-evidence', reason: 'lesson', summary: '', claims: [], ...base, ...o });
/** @param {Record<string, unknown>} [o] */
const noteSkip = (o = {}) => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'note', target: 'p/note-one', kind: 'skip', skip: 'thin', reason: 'thin', summary: 'a note', claims: ['a.md:2:1'], ...base, ...o });

/** @param {Record<string, unknown>} d @param {RegExp} re */
const problem = (d, re) => {
  const ps = validateDecision(d);
  return ps.find(p => re.test(p));
};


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


test('readLedger: missing file -> []', () => {
  assert.deepEqual(readLedger(mkbank()), []);
});

test('recordDecisions writes curate/decisions.jsonl, one JSON per line, creates curate/, return 1', () => {
  const b = mkbank();
  assert.equal(recordDecisions([ruleDecline()], b), 1);
  const f = join(b, LEDGER_REL);
  assert.ok(existsSync(f));
  const ls = readFileSync(f, 'utf8').split('\n');
  assert.deepEqual(ls.slice(-1), ['']);
  assert.deepEqual(JSON.parse(ls[0]), ruleDecline());
  assert.deepEqual(readLedger(b), [ruleDecline()]);
});

test('recordDecisions rerun with the same lines changes nothing: return 0, bytes identical, mtime untouched', () => {
  const b = mkbank();
  recordDecisions([ruleDecline()], b);
  const f = join(b, LEDGER_REL);
  utimesSync(f, 1000000, 1000000);
  const bytes = readFileSync(f, 'utf8');
  assert.equal(recordDecisions([ruleDecline()], b), 0);
  assert.equal(readFileSync(f, 'utf8'), bytes);
  assert.equal(statSync(f).mtimeMs, 1000000 * 1000);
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


const NOW = new Date('2026-10-30T12:00:00');
/** @param {string} layer */
const header = layer => `# decisions (layer=${layer}, last ${SLICE_DAYS} days, newest first; one line each)`;
/** @param {string} out */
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
  const long = 'word '.repeat(30);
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
  assert.ok(dataLines(out)[0].includes('p/note-4999'));
  assert.ok(out.endsWith('\n'));
  for (const l of dataLines(out)) assert.match(l, /^\d{4}-\d{2}-\d{2} skip:/);
});

test('sliceFor: empty or all-old ledger -> header line only', () => {
  assert.equal(sliceFor([], 'rule', NOW), header('rule') + '\n');
  assert.equal(sliceFor([noteSkip({ date: '2026-01-01' })], 'note', NOW), header('note') + '\n');
});

test('sliceFor: BANK_SLICE_DAYS shrinks the cutoff and the header; SLICE_DAYS stays the file default', () => {
  const ds = [noteSkip({ target: 'p/note-a', date: '2026-10-29' }), noteSkip({ target: 'p/note-b', date: '2026-10-28' })];
  const plain = sliceFor(ds, 'note', NOW);
  assert.equal(plain.split('\n')[0], header('note'));
  assert.ok(plain.includes('p/note-a') && plain.includes('p/note-b'));
  const prev = process.env.BANK_SLICE_DAYS;
  process.env.BANK_SLICE_DAYS = '1';
  try {
    const out = sliceFor(ds, 'note', NOW);
    assert.equal(out.split('\n')[0], '# decisions (layer=note, last 1 days, newest first; one line each)');
    assert.ok(out.includes('p/note-a'));
    assert.ok(!out.includes('p/note-b'));
  } finally {
    if (prev === undefined) delete process.env.BANK_SLICE_DAYS; else process.env.BANK_SLICE_DAYS = prev;
  }
});


/** @param {Record<string, unknown>} [o] */
const skillDecline = (o = {}) => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'skill', target: 'skills/global/x/SKILL.md', kind: 'new', reason: 'not needed', summary: 'Do the skill thing', claims: ['a.md:2:1'], ...base, ...o });
/** @param {Record<string, unknown>} [o] */
const skillSkip = (o = {}) => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'skill', target: 'skills/global/x/SKILL.md', kind: 'skip', skip: 'not-rule', reason: 'lesson', summary: '', claims: [], ...base, ...o });

test('validateDecision accepts skill new, edit and a drafter skip', () => {
  assert.deepEqual(validateDecision(skillDecline()), []);
  assert.deepEqual(validateDecision(skillDecline({ kind: 'edit' })), []);
  assert.deepEqual(validateDecision(skillSkip()), []);
});

test('validateDecision rejects a skill skip with a note-only reason', () => {
  assert.ok(problem(skillSkip({ skip: 'in-repo' }), /in-repo/));
});

test('validateDecision: kind new on a note names the rule and skill layers', () => {
  assert.ok(problem(noteSkip({ kind: 'new', skip: undefined }), /rule and skill/));
});

test('validateDecision: bad layer message lists rule|note|skill', () => {
  assert.ok(problem(ruleDecline({ layer: 'foo' }), /must be rule\|note\|skill/));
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

test('DRAFT_SKIPS has covered: rule and skill skips accept it, note skips reject it, old no-evidence stays valid', () => {
  assert.ok(DRAFT_SKIPS.includes('covered'));
  assert.deepEqual(validateDecision(ruleSkip({ skip: 'covered', reason: 'covered by rules/p/x.md' })), []);
  assert.deepEqual(validateDecision(ruleSkip({ layer: 'skill', target: 'skills/p/s/SKILL.md', skip: 'covered' })), []);
  assert.ok(problem(noteSkip({ skip: 'covered' }), /covered/));
  assert.deepEqual(validateDecision(ruleSkip({ skip: 'no-evidence' })), []);
});

test('recordDecisions X3: the ledger is replaced whole (temp file + rename), never rewritten in place', async () => {
  const { mkdtempSync, linkSync, readFileSync: rf, readdirSync: rd } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join: j } = await import('node:path');
  const bank = mkdtempSync(j(tmpdir(), 'ledger-x3-'));
  /** @param {string} s */
  const d = s => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'note', target: `p/${s}`, kind: 'skip', skip: 'thin', reason: 'r', summary: s, claims: ['c'], src: 'log/a.md', run: 'r1', date: '2026-01-01' });
  recordDecisions([d('one')], bank);
  const f = j(bank, 'curate/decisions.jsonl'), held = j(bank, 'held-reader');
  linkSync(f, held);
  const before = rf(held, 'utf8');
  recordDecisions([d('two')], bank);
  assert.equal(rf(held, 'utf8'), before, 'a reader holding the old ledger file sees it whole, unchanged');
  assert.equal(rf(f, 'utf8').trim().split('\n').length, 2);
  assert.deepEqual(rd(j(bank, 'curate')), ['decisions.jsonl'], 'no temp file left');
});

test('recordDecisions X3: a crash between write and rename leaves no temp file git would commit', async () => {
  const { createRequire, syncBuiltinESMExports } = await import('node:module');
  const fs = createRequire(import.meta.url)('node:fs');
  const { tmpdir } = await import('node:os');
  const { join: j } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const bank = fs.mkdtempSync(j(tmpdir(), 'ledger-x3-crash-'));
  execFileSync('git', ['init', '-q', bank]);
  /** @param {string} s */
  const d = s => /** @type {import('./ledger.mjs').Decision} */ ({ layer: 'note', target: `p/${s}`, kind: 'skip', skip: 'thin', reason: 'r', summary: s, claims: ['c'], src: 'log/a.md', run: 'r1', date: '2026-01-01' });
  recordDecisions([d('one')], bank);
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('crash before rename'); };
  syncBuiltinESMExports();
  try {
    assert.throws(() => recordDecisions([d('two')], bank), /crash before rename/);
  } finally {
    fs.renameSync = rename;
    syncBuiltinESMExports();
  }
  const status = execFileSync('git', ['status', '--porcelain', '-uall'], { cwd: bank, encoding: 'utf8' });
  assert.doesNotMatch(status, /tmp-/, `git sees a stray temp file:\n${status}`);
});

test('recordDecisions: concurrent writers in separate processes keep every decision', async () => {
  const b = mkbank(), procs = 4, each = 25;
  const mod = new URL('./ledger.mjs', import.meta.url).href;
  /** @param {number} i */
  const child = i => `import { recordDecisions } from ${JSON.stringify(mod)};
    for (let k = 0; k < ${each}; k++) recordDecisions([${JSON.stringify(ruleDecline())}].map(d => ({ ...d, target: 'rules/p/w${i}-' + k + '.md' })), ${JSON.stringify(b)});`;
  const { spawn } = await import('node:child_process');
  const codes = await Promise.all(Array.from({ length: procs }, (_, i) => new Promise(res => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', child(i)], { stdio: ['ignore', 'ignore', 'inherit'] });
    p.on('exit', res);
  })));
  assert.deepEqual(codes, Array(procs).fill(0));
  assert.equal(readLedger(b).length, procs * each);
});

test('recordDecisions: a live ledger lock makes the writer throw after the wait; a stale one (crashed writer) is reclaimed', () => {
  const b = mkbank(), lock = join(b, '.cache/ledger/bg.lock');
  mkdirSync(lock, { recursive: true });
  const env = { BANK_LOCK_WAIT_MS: process.env.BANK_LOCK_WAIT_MS, BANK_LOCK_STALE_MS: process.env.BANK_LOCK_STALE_MS };
  process.env.BANK_LOCK_WAIT_MS = '50';
  process.env.BANK_LOCK_STALE_MS = '60000';
  try {
    assert.throws(() => recordDecisions([ruleDecline()], b), /lock held by another writer/);
    assert.deepEqual(readLedger(b), []);
    const t = Date.now() / 1000 - 120; utimesSync(lock, t, t);
    assert.equal(recordDecisions([ruleDecline()], b), 1);
    assert.ok(!existsSync(lock), 'lock released after the write');
  } finally {
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('norm, decisionKey, validateDecision exact messages, and recordDecisions multi-error', () => {
  assert.deepEqual(validateDecision(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (null))), ['not an object']);
  assert.deepEqual(validateDecision(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ ([]))), ['not an object']);
  assert.deepEqual(validateDecision({}), [
    "layer 'undefined' must be rule|note|skill",
    'target must be a non-empty string',
    "kind 'undefined' must be new|edit|skip",
    'reason must be a non-empty string',
    'summary must be a string',
    'claims must be an array of non-empty strings',
    'src must be a non-empty string',
    'run must be a non-empty string',
    'date must match YYYY-MM-DD',
  ]);
  assert.deepEqual(validateDecision(ruleSkip({ skip: '' })), ['kind skip requires skip']);
  assert.deepEqual(validateDecision(ruleDecline({ kind: 'edit', skip: 'no-evidence' })), ['skip set but kind is not skip']);
  assert.deepEqual(validateDecision(ruleDecline({ claims: [''] })), ['claims must be an array of non-empty strings']);
  assert.deepEqual(validateDecision(ruleSkip({ skip: 'bad' })), [`skip 'bad' not in ${DRAFT_SKIPS.join('|')}`]);

  const d1 = ruleDecline({ summary: '  Hello   World  ' });
  const d2 = ruleDecline({ summary: 'hello world' });
  assert.equal(decisionKey(d1), decisionKey(d2));
  assert.notEqual(decisionKey({ ...d1, target: /** @type {string} */ (/** @type {unknown} */ (undefined)) }), decisionKey({ ...d1, target: 'x' }));

  const bank = mkbank();
  assert.throws(() => recordDecisions([/** @type {Parameters<typeof recordDecisions>[0][number]} */ (/** @type {unknown} */ ({}))], bank), /; /);
});

test('ledger enums: SKIP_REASONS and DRAFT_SKIPS are exactly the documented lists', () => {
  assert.deepEqual(SKIP_REASONS, ['in-repo', 'dup-note', 'thin', 'pointer', 'unstable', 'procedure', 'user-ordered']);
  assert.deepEqual(DRAFT_SKIPS, ['no-evidence', 'not-rule', 'user-ordered', 'covered']);
});

test('norm strips a (backlog item) tag, decisionKey joins on NUL, note edit rejected', () => {
  assert.equal(norm('Do The Thing! (backlog item-1)'), 'do the thing');
  assert.equal(decisionKey(/** @type {Parameters<typeof decisionKey>[0]} */ (/** @type {unknown} */ ({ layer: 'note', kind: 'skip', skip: 'thin', summary: 'A note!' }))), 'note\0\0thin\0a note');
  assert.ok(problem(noteSkip({ kind: 'edit', skip: undefined }), /only allowed on the rule and skill layers/));
});

test('recordDecisions: two problems join with "; " in the thrown message (exact)', () => {
  const bank = mkbank();
  const bad = { ...noteSkip(), kind: 'bogus', reason: '' };
  assert.throws(
    () => recordDecisions([bad], bank),
    e => e instanceof Error && e.message === `decision p/note-one: kind 'bogus' must be new|edit|skip; skip set but kind is not skip; reason must be a non-empty string`,
  );
});

test('sliceFor: clip80 boundaries — 80 chars kept whole, 81 clipped to 79 + ellipsis', () => {
  const s80 = 'x'.repeat(80);
  const out80 = sliceFor([noteSkip({ summary: s80 })], 'note', NOW);
  assert.equal(dataLines(out80)[0].split(' | ')[1], s80);
  const s81 = 'y'.repeat(81);
  const out81 = sliceFor([noteSkip({ summary: s81 })], 'note', NOW);
  assert.equal(dataLines(out81)[0].split(' | ')[1], 'y'.repeat(79) + '…');
});

test('sliceFor: byte budget counts the header and line newlines exactly', () => {
  const ds = [noteSkip({ target: 'p/note-a', date: '2026-10-29' }), noteSkip({ target: 'p/note-b', date: '2026-10-28' })];
  const h = header('note');
  const [lineA, lineB] = dataLines(sliceFor(ds, 'note', NOW));
  const budget = Buffer.byteLength(h + '\n' + lineA + '\n' + lineB + '\n');
  const prev = process.env.BANK_LEDGER_SLICE_BYTES;
  process.env.BANK_LEDGER_SLICE_BYTES = String(budget);
  try {
    const out = sliceFor(ds, 'note', NOW);
    assert.deepEqual(dataLines(out), [lineA, lineB]);
  } finally {
    if (prev === undefined) delete process.env.BANK_LEDGER_SLICE_BYTES; else process.env.BANK_LEDGER_SLICE_BYTES = prev;
  }
});

test('recordDecisions: a held lock throws naming bg.lock after the wait budget', () => {
  const bank = mkbank();
  initCacheDir(bank);
  const dir = join(cacheRoot(bank), 'ledger');
  assert.equal(takeLock(dir, Date.now(), process.pid, 60000), true);
  const prev = process.env.BANK_LOCK_WAIT_MS;
  process.env.BANK_LOCK_WAIT_MS = '10';
  try {
    assert.throws(() => recordDecisions([noteSkip()], bank), /lock held by another writer .*\/bg\.lock\)/);
  } finally {
    if (prev === undefined) delete process.env.BANK_LOCK_WAIT_MS; else process.env.BANK_LOCK_WAIT_MS = prev;
    const token = lockToken(dir);
    if (token) releaseLock(dir, token);
  }
});
