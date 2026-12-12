import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, copyTree, runT, put, flow, rep, g, commitC, putIn } from '../../testkit.mjs';
import { readJson } from '../../infra/util.mjs';
import { today } from '../../infra/time.mjs';
import { parse } from '../../infra/frontmatter.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';

const apNoSha = (/** @type {string} */ d) => {
  const aj = readJson(runFiles(d).apply);
  return {
    ...aj,
    applied: aj.applied.map((/** @type {Record<string, unknown>} */ e) => { const x = { ...e }; delete x.sha256; delete x.shownAt; delete x.appliedAt; return x; }),
    declined: aj.declined.map((/** @type {Record<string, unknown>} */ e) => { const x = { ...e }; delete x.shownAt; delete x.appliedAt; return x; }),
  };
};
/** put a bank file that existed when the run started: commit it and move the run's startCommit onto it */
const putAtStart = (/** @type {string} */ b, /** @type {string} */ d, /** @type {string} */ rel, /** @type {string} */ content) => {
  put(b, rel, content);
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'existing');
  const uf = join(d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...readJson(uf), startCommit: g(b, 'rev-parse', 'HEAD').trim() }));
};
const wDrafts = (/** @type {string} */ d, /** @type {unknown[]} */ arr) => putIn(runFiles(d).drafts, JSON.stringify(arr));
const wStaged = (/** @type {string} */ d, /** @type {string} */ target, /** @type {string} */ content) => {
  const f = runFiles(d).draftFile(target);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, content);
};

test('apply --show: NEW for absent target', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [
    { target, summary: 'adds my rule', quote: 'quote from session' },
  ]);
  wStaged(d, target, 'new rule content\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1\. NEW rules\/p\/my-rule\.md/);
  assert.match(r.stdout, /quote: quote from session/);
  assert.match(r.stdout, /\+new rule content/);
  assert.doesNotMatch(r.stdout, /^SKIPPED /m);
  assert.ok(!existsSync(join(b, target)));
});

test('apply --show: EDIT shows diff', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/existing-rule.md';
  putAtStart(b, d, target, 'line 1\nline 2\n');
  wDrafts(d, [
    { target, summary: 'updates existing rule', quote: 'quote for edit' },
  ]);
  wStaged(d, target, 'line 1\nline 2 modified\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1\. EDIT rules\/p\/existing-rule\.md/);
  assert.match(r.stdout, /quote: quote for edit/);
  assert.match(r.stdout, /-line 2/);
  assert.match(r.stdout, /\+line 2 modified/);
  assert.equal(readFileSync(join(b, target), 'utf8'), 'line 1\nline 2\n');

  wStaged(d, target, 'line 1\nline 2 updated again\n');
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /\+line 2 updated again/);
  assert.equal(readFileSync(join(b, target), 'utf8'), 'line 1\nline 2\n');
});

test('apply --show: SKIPPED header and lines come first, numbering ignores skips, no SKIPPED without skips', () => {
  const { b, id, d, A } = flow();
  const t1 = 'rules/p/rule-1.md';
  const tSkip1 = 'rules/p/rule-skip-ev.md';
  const tSkip2 = 'rules/global/rule-skip-uo.md';
  const t2 = 'rules/p/rule-2.md';
  wDrafts(d, [
    { target: t1, summary: 'rule 1', quote: 'quote 1', claims: [`${A}:2:1`] },
    { target: tSkip1, skip: 'no-evidence', reason: 'no quote or file:line', claims: [`${A}:5:1`] },
    { target: tSkip2, skip: 'user-ordered', reason: '2026-10-27 user order in log', claims: [] },
    { target: t2, summary: 'rule 2', quote: 'quote 2', claims: [`${A}:8:1`], declined_before: { summary: 'old sum', src: 'old.md', run: '20261001-000000-p', date: '2026-10-01' } },
  ]);
  wStaged(d, t1, 'content 1\n');
  wStaged(d, t2, 'content 2\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const expectedPrefix = [
    'DRAFTS 2',
    'SKIPPED 2',
    `- no-evidence ${tSkip1}: no quote or file:line (src: ${A})`,
    `- user-ordered ${tSkip2}: 2026-10-27 user order in log (src: -)`,
    '---',
    `1. NEW ${t1}`,
  ].join('\n');
  assert.ok(r.stdout.startsWith(expectedPrefix + '\n'), r.stdout);
  assert.match(r.stdout, new RegExp(`2\\. NEW ${t2}\\nquote: quote 2\\nsrc: ${A.replace(/\./g, '\\.')}\\ndeclined-before: 2026-10-01 run=20261001-000000-p src=old\\.md summary=old sum\\n`));
  assert.doesNotMatch(r.stdout, /^3\./m);
});

test('apply --show: DRAFTS 0 when drafts.json is absent or holds only skips', () => {
  const { b, id, d, A } = flow();
  rmSync(runFiles(d).drafts, { force: true });
  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.split('\n')[0], 'DRAFTS 0', r.stdout);

  wDrafts(d, [{ target: 'rules/p/rule-skip.md', skip: 'no-evidence', reason: 'no quote', claims: [`${A}:5:1`] }]);
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r2.stdout.split('\n')[0], 'DRAFTS 0', r2.stdout);
});

test('apply --show: writer manifest block first, one line per entry with reason', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [
    { target, summary: 'adds my rule', quote: 'quote from session', decline_hint: 'hint for my rule' },
  ]);
  wStaged(d, target, 'new rule content\n');
  rep(d, 'note-one', { target: 'p/note-one', status: 'new', summary: 'adds note one', claims: ['x:1:1'] });
  rep(d, 'note-two', { target: 'p/note-two', status: 'skip', summary: 'thin', claims: ['y:2:1'], reason: 'thin' });

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('p/note-one  new  claims=x:1:1  adds note one'), r.stdout);
  assert.ok(r.stdout.includes('p/note-two  skip  claims=y:2:1  thin  reason=thin'), r.stdout);
  assert.ok(r.stdout.indexOf('p/note-one') < r.stdout.indexOf('1. NEW'), r.stdout);
});

test('apply --show: MANIFEST block prints when drafts.json is absent', () => {
  const { b, id, d } = flow();
  rmSync(runFiles(d).drafts, { force: true });
  rep(d, 'note-one', { target: 'p/note-one', status: 'new', summary: 'adds note one', claims: ['x:1:1'] });
  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^DRAFTS 0\nMANIFEST\np\/note-one {2}new {2}claims=x:1:1 {2}adds note one/, r.stdout);
});

test('apply --show: MANIFEST line carries skipped-before', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'adds my rule', quote: 'quote from session' }]);
  wStaged(d, target, 'new rule content\n');
  rep(d, 'w1', { status: 'updated', skipped_before: { date: '2026-10-01', reason: 'thin: one-off' } });

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /p\/note-one {2}updated {2}claims=.* {2}adds note one {2}skipped-before=2026-10-01 thin: one-off/);
});

test('apply --show: no manifest block when write/manifest.json absent', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'adds my rule', quote: 'quote from session' }]);
  wStaged(d, target, 'new rule content\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!r.stdout.includes('claims=') && !r.stdout.includes('MANIFEST'), r.stdout);
});

test('apply --show: decline-hint printed for rule drafts, skip below its line, non-skip below diff', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/hint-rule.md';
  const tSkip = 'rules/p/hint-skip.md';
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1', decline_hint: 'merge with rules/p/other.md', claims: ['a:1:1'] },
    { target: tSkip, skip: 'dup-note', reason: 'dup', decline_hint: 'already covered by rules/p/other.md', claims: [] },
  ]);
  wStaged(d, t1, 'content 1\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(
    r.stdout.includes(`- dup-note ${tSkip}: dup (src: -)\ndecline-hint: already covered by rules/p/other.md`),
    r.stdout,
  );
  assert.ok(r.stdout.includes('quote: q1'), r.stdout);
  assert.ok(r.stdout.includes('+content 1\ndecline-hint: merge with rules/p/other.md'), r.stdout);
});

test('apply --yes: frontmatter added', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [
    { target, summary: 'my rule summary', quote: 'quote from session' },
  ]);
  wStaged(d, target, '# My Rule\n\nrule body\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);

  const bankFile = join(b, target);
  assert.ok(existsSync(bankFile));
  const content = readFileSync(bankFile, 'utf8');
  assert.match(content, /^---\n/);
  assert.match(content, /\nsource: quote from session\n/);
  assert.match(content, /\nsummary: my rule summary\n/);
  assert.match(content, new RegExp(`\ncreated: ${today()}\n`));
  assert.match(content, /---\n# My Rule\n\nrule body\n$/);

  assert.deepEqual(apNoSha(d), {
    applied: [{ target, kind: 'rule', status: 'new' }],
    declined: [],
    vetoed: [],
  });
});

test('apply --yes: applied and declined rows carry shownAt and appliedAt (epoch ms)', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/rule-1.md';
  const t2 = 'rules/p/rule-2.md';
  wDrafts(d, [{ target: t1, summary: 'rule 1', quote: 'q1' }, { target: t2, summary: 'rule 2', quote: 'q2' }]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');
  const t0 = Date.now();
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--show').status, 0);
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--decline-reasons', JSON.stringify({ 2: 'no' }));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const t1End = Date.now();
  const aj = readJson(runFiles(d).apply);
  for (const row of [aj.applied[0], aj.declined[0]]) {
    assert.ok(Number.isInteger(row.shownAt) && row.shownAt >= t0 && row.shownAt <= row.appliedAt, JSON.stringify(row));
    assert.ok(row.appliedAt <= t1End, JSON.stringify(row));
  }
});

test('apply rerun with the same decline keeps the first appliedAt and shownAt', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/rule-1.md';
  wDrafts(d, [{ target: t, summary: 'rule 1', quote: 'q1' }]);
  wStaged(d, t, 'c1\n');
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--show').status, 0);
  const decline = () => runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'no' }));
  assert.equal(decline().status, 0);
  const first = readJson(runFiles(d).apply).declined[0];
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--show').status, 0);
  assert.equal(decline().status, 0);
  const again = readJson(runFiles(d).apply).declined[0];
  assert.equal(again.appliedAt, first.appliedAt);
  assert.equal(again.shownAt, first.shownAt);
});

test('apply --yes without a prior --show: rows carry appliedAt and no shownAt', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/rule-1.md';
  wDrafts(d, [{ target: t, summary: 'rule 1', quote: 'q1' }]);
  wStaged(d, t, 'c1\n');
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--yes', '1').status, 0);
  const row = readJson(runFiles(d).apply).applied[0];
  assert.ok(Number.isInteger(row.appliedAt));
  assert.equal(row.shownAt, undefined);
});

test('apply --yes: unselected not written', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/rule-1.md';
  const t2 = 'rules/p/rule-2.md';
  const t3 = 'rules/p/rule-3.md';
  wDrafts(d, [
    { target: t1, summary: 'rule 1', quote: 'quote 1' },
    { target: t2, summary: 'rule 2', quote: 'quote 2', decline_hint: 'covered by rules/p/rule-1.md' },
    { target: t3, summary: 'rule 3', quote: 'quote 3' },
  ]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');
  wStaged(d, t3, 'c3\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1,3', '--decline-reasons', JSON.stringify({ 2: 'user declined rule two' }));
  assert.equal(r.status, 0, r.stdout + r.stderr);

  assert.ok(existsSync(join(b, t1)));
  assert.ok(!existsSync(join(b, t2)));
  assert.ok(existsSync(join(b, t3)));

  assert.deepEqual(apNoSha(d), {
    applied: [
      { target: t1, kind: 'rule', status: 'new' },
      { target: t3, kind: 'rule', status: 'new' },
    ],
    declined: [{ target: t2, reason: 'user declined rule two' }],
    vetoed: [],
  });
});

test('apply --yes: path outside rules/ and skills/ rejected', () => {
  const { b, id, d } = flow();
  const badTarget1 = 'knowledge/p/bad.md';
  wDrafts(d, [
    { target: badTarget1, summary: 'bad target', quote: 'quote bad' },
  ]);
  wStaged(d, badTarget1, 'content\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r1.status, 1);
  assert.ok(!existsSync(join(b, badTarget1)));
  assert.ok(!existsSync(runFiles(d).apply));

  const badTarget2 = 'rules/../escaped.md';
  wDrafts(d, [
    { target: badTarget2, summary: 'dotdot target', quote: 'quote dotdot' },
  ]);
  wStaged(d, badTarget2, 'content\n');

  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r2.status, 1);
  assert.ok(!existsSync(runFiles(d).apply));
});

test('apply --show: src line from draft claims, none without claims', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/with-group.md', t2 = 'rules/p/no-group.md';
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1', claims: ['2026-10-01-a.md:3:1', '2026-10-02-b.md:4:2'] },
    { target: t2, summary: 's2', quote: 'q2', claims: [] },
  ]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /quote: q1\nsrc: 2026-10-01-a\.md\n/);
  assert.equal((r.stdout.match(/^src: /gm) || []).length, 1);
});

test('apply --yes: EDIT appends quote to existing source, NEW uses quote, rerun idempotent', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/old.md', t2 = 'rules/p/fresh.md';
  putAtStart(b, d, t1, '---\nsource: user 2026-10-01 "a"\ncreated: 2026-10-01\n---\nold\n');
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'user 2026-10-23 "b"' },
    { target: t2, summary: 's2', quote: 'user 2026-10-23 "c"' },
  ]);
  wStaged(d, t1, 'edited\n');
  wStaged(d, t2, 'new\n');

  for (let i = 0; i < 2; i++) {
    const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1,2');
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  const a = readFileSync(join(b, t1), 'utf8'), n = readFileSync(join(b, t2), 'utf8');
  assert.match(a, /^source: user 2026-10-01 "a"; user 2026-10-23 "b"$/m);
  assert.equal(a.split('"b"').length - 1, 1);
  assert.match(n, /^source: user 2026-10-23 "c"$/m);
});

test('apply --yes: EDIT keeps existing created, NEW gets today', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/old.md', t2 = 'rules/p/fresh.md';
  putAtStart(b, d, t1, '---\ncreated: 2026-10-01\n---\nold\n');
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1' },
    { target: t2, summary: 's2', quote: 'q2' },
  ]);
  wStaged(d, t1, 'edited\n');
  wStaged(d, t2, 'new\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1,2');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const a = readFileSync(join(b, t1), 'utf8'), n = readFileSync(join(b, t2), 'utf8');
  assert.match(a, /^created: 2026-10-01$/m);
  assert.match(a, /^source: q1$/m);
  assert.match(n, new RegExp(`^created: ${today()}$`, 'm'));
});

test('apply --yes: declined drafts append new and edit lines to curate/decisions.jsonl, idempotent on rerun', () => {
  const { b, id, d, A, B } = flow();
  const tKeep = 'rules/p/keep.md';
  const tNew = 'rules/global/new-declined.md';
  const tEdit = 'rules/p/edit-declined.md';
  const tMove = 'rules/global/moved-declined.md';
  const tFrom = 'rules/p/old-move.md';
  putAtStart(b, d, tEdit, '---\nsource: user 2026-10-01 "x"\ncreated: 2026-10-01\nsummary: old\n---\nbody\n');
  putAtStart(b, d, tFrom, '---\nsource: user 2026-10-01 "y"\ncreated: 2026-10-01\nsummary: old move\n---\nbody\n');
  wDrafts(d, [
    { target: tKeep, summary: 'keep summary', quote: 'q1', claims: [`${A}:2:1`] },
    { target: tNew, summary: 'new declined summary', quote: 'q2', claims: [`${A}:4:1`], decline_hint: 'already covered by rules/p/keep.md' },
    { target: tEdit, summary: 'edit declined summary', quote: 'q3', claims: [`${B}:3:1`], decline_hint: 'merge into rules/p/keep.md' },
    { target: tMove, from: tFrom, summary: 'move declined summary', quote: 'q4', claims: [`${B}:5:1`], decline_hint: 'superseded by rules/p/keep.md' },
  ]);
  wStaged(d, tKeep, 'keep\n');
  wStaged(d, tNew, 'new\n');
  wStaged(d, tEdit, 'edit\n');
  wStaged(d, tMove, 'move\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--decline-reasons', JSON.stringify({ 2: 'user declined new', 3: 'user declined edit', 4: 'user declined move' }));
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);

  const ledgerFile = join(b, 'curate', 'decisions.jsonl');
  assert.ok(existsSync(ledgerFile));
  const tDay = today();
  const text1 = readFileSync(ledgerFile, 'utf8');
  const rows = text1.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(rows, [
    { layer: 'rule', target: tNew, kind: 'new', summary: 'new declined summary', src: A, run: id, date: tDay, reason: 'user declined new', claims: [`${A}:4:1`] },
    { layer: 'rule', target: tEdit, kind: 'edit', summary: 'edit declined summary', src: B, run: id, date: tDay, reason: 'user declined edit', claims: [`${B}:3:1`] },
    { layer: 'rule', target: tMove, kind: 'edit', summary: 'move declined summary', src: B, run: id, date: tDay, reason: 'user declined move', claims: [`${B}:5:1`] },
  ]);
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--decline-reasons', JSON.stringify({ 2: 'user declined new', 3: 'user declined edit', 4: 'user declined move' }));
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(readFileSync(ledgerFile, 'utf8'), text1, 'no duplicates on rerun');
});

test('apply --yes: a decline of the same target+summary in a later run merges into one line (run/date updated)', () => {
  const { b, id, d, A } = flow();
  const t = 'rules/p/mer.md';
  put(b, 'curate/decisions.jsonl', JSON.stringify({ layer: 'rule', target: t, kind: 'new', summary: 'same summary', reason: 'old reason', claims: ['old:1:1'], src: A, run: '20260101-000000-p', date: '2026-01-01' }) + '\n');
  wDrafts(d, [{ target: t, summary: 'same summary', quote: 'q', claims: [`${A}:2:1`] }]);
  wStaged(d, t, 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0', '--decline-reasons', JSON.stringify({ 1: 'user declined now' }));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].run, id);
  assert.equal(rows[0].date, today());
  assert.equal(rows[0].reason, 'user declined now');
  assert.deepEqual(rows[0].claims, ['old:1:1', `${A}:2:1`]);
});

test('apply --yes: all approved creates no curate/decisions.jsonl', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/r1.md';
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }]);
  wStaged(d, t1, 'c1\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
});

test('apply --veto-notes: the vetoed staged note file is deleted and the bank note stays untouched, vetoed section in apply.json, unvetoed note in applied', () => {
  const { b, id, d } = flow((/** @type {string} */ bb) => {
    put(bb, 'knowledge/p/note-one.md', 'orig one\n');
    put(bb, 'knowledge/p/note-two.md', 'orig two\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'notes');
  });
  rep(d, 'note-one', { target: 'p/note-one', status: 'updated', summary: 'adds note one', claims: ['x:1:1'] });
  rep(d, 'note-two', { target: 'p/note-two', status: 'updated', summary: 'adds note two', claims: ['x:2:1'] });
  putIn(join(runFiles(d).stage, 'knowledge/p/note-one.md'), 'writer output\n');
  putIn(join(runFiles(d).stage, 'knowledge/p/note-two.md'), 'writer output two\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-one');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/p/note-one.md'), 'utf8'), 'orig one\n');
  assert.equal(readFileSync(join(b, 'knowledge/p/note-two.md'), 'utf8'), 'writer output two\n');
  const aj = apNoSha(d);
  assert.deepEqual(aj, {
    applied: [{ target: 'p/note-two', kind: 'note', status: 'updated' }],
    declined: [],
    vetoed: [{ target: 'p/note-one', status: 'updated' }],
  });
});

test('apply --veto-notes: vetoed updated note leaves the bank note at its startCommit content', () => {
  const { b, id, d } = flow((/** @type {string} */ bb) => {
    put(bb, 'knowledge/p/note-two.md', 'old\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'note');
  });
  rep(d, 'note-two', { target: 'p/note-two', status: 'updated', summary: 'updates note two', claims: ['x:2:1'] });
  putIn(join(runFiles(d).stage, 'knowledge/p/note-two.md'), 'new\n');
  assert.equal(readFileSync(join(b, 'knowledge/p/note-two.md'), 'utf8'), 'old\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-two');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/p/note-two.md'), 'utf8'), 'old\n');
  assert.ok(!existsSync(join(runFiles(d).stage, 'knowledge/p/note-two.md')));
  const aj = apNoSha(d);
  assert.deepEqual(aj, { applied: [], declined: [], vetoed: [{ target: 'p/note-two', status: 'updated' }] });
});

test('apply --yes: declined rows carry the user reason only, decline_hint ignored', () => {
  const { b, id, d, A, B } = flow();
  const t1 = 'rules/p/dec-one.md', t2 = 'rules/p/dec-two.md';
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1', decline_hint: 'hint one', claims: [`${A}:2:1`] },
    { target: t2, summary: 's2', quote: 'q2', decline_hint: 'hint two', claims: [`${B}:3:1`] },
  ]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0', '--decline-reasons', JSON.stringify({ 1: 'user declined one', 2: 'user declined two' }));
  assert.equal(r.status, 0, r.stdout + r.stderr);

  const ledgerFile = join(b, 'curate', 'decisions.jsonl');
  const text = readFileSync(ledgerFile, 'utf8');
  const rows = text.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(rows, [
    { layer: 'rule', target: t1, kind: 'new', summary: 's1', src: A, run: id, date: today(), reason: 'user declined one', claims: [`${A}:2:1`] },
    { layer: 'rule', target: t2, kind: 'new', summary: 's2', src: B, run: id, date: today(), reason: 'user declined two', claims: [`${B}:3:1`] },
  ]);
  assert.doesNotMatch(text, /hint one|hint two/);
  const aj = apNoSha(d);
  assert.deepEqual(aj, {
    applied: [],
    declined: [{ target: t1, reason: 'user declined one' }, { target: t2, reason: 'user declined two' }],
    vetoed: [],
  });
});

test('apply --yes: declined draft with no reason exits 1, nothing appended', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/no-reason.md';
  wDrafts(d, [{ target: t, summary: 's', quote: 'q', decline_hint: '', claims: [] }]);
  wStaged(d, t, 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
  assert.ok(!existsSync(runFiles(d).apply));
});

test('apply --yes: declined with only decline_hint (no user reason) exits 1, nothing appended', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/hint-only.md';
  wDrafts(d, [{ target: t, summary: 's', quote: 'q', decline_hint: 'merge with rules/p/other.md', claims: [] }]);
  wStaged(d, t, 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
  assert.ok(!existsSync(runFiles(d).apply));
});

test('apply --yes: malformed --decline-reasons exits 2', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/malformed.md';
  wDrafts(d, [{ target: t, summary: 's', quote: 'q', decline_hint: 'h', claims: [] }]);
  wStaged(d, t, 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0', '--decline-reasons', '{not json');
  assert.equal(r.status, 2);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
});

const SKILL_TARGET = 'skills/global/x/SKILL.md';
const skillDraft = (o = {}) => ({ target: SKILL_TARGET, summary: 'skill x', quote: 'q "new"', description: 'Use when x.', decline_hint: 'h', claims: [], ...o });

test('apply --yes: new skill into bank without skills/ dir gets frontmatter, no summary', () => {
  const { b, id, d } = flow();
  wDrafts(d, [skillDraft()]);
  wStaged(d, SKILL_TARGET, 'body line\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const txt = readFileSync(join(b, SKILL_TARGET), 'utf8');
  const { fm, body } = parse(txt);
  assert.ok(fm);
  assert.equal(fm.name, 'x');
  assert.equal(fm.description, 'Use when x.');
  assert.ok(fm.source.includes('q "new"'));
  assert.equal(fm.created, today());
  assert.equal(body, 'body line\n');
  assert.doesNotMatch(txt, /^summary:/m);
});

test('apply --yes: skill edit keeps created and appends source; apply.json kind skill', () => {
  const { b, id, d } = flow();
  putAtStart(b, d, SKILL_TARGET, '---\nname: x\ndescription: old\nsource: user 2026-01-01 "a"\ncreated: 2026-01-01\n---\nold body\n');
  wDrafts(d, [skillDraft({ quote: 'user 2026-02-02 "b"' })]);
  wStaged(d, SKILL_TARGET, 'new body\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const { fm, body } = parse(readFileSync(join(b, SKILL_TARGET), 'utf8'));
  assert.ok(fm);
  assert.equal(fm.created, '2026-01-01');
  assert.ok(fm.source.includes('user 2026-01-01 "a"') && fm.source.includes('user 2026-02-02 "b"'), fm.source);
  assert.equal(body, 'new body\n');
  assert.deepEqual(apNoSha(d).applied, [{ target: SKILL_TARGET, kind: 'skill', status: 'updated' }]);
});

test('apply --yes: skill edit keeps existing match-command when draft omits it, replaces when draft sets one', () => {
  const { b, id, d } = flow();
  putAtStart(b, d, SKILL_TARGET, "---\nname: x\ndescription: \"old\"\nsource: user 2026-01-01 \"a\"\ncreated: 2026-01-01\nmatch-command: '\\bbacklog add\\b'\n---\nold body\n");
  wDrafts(d, [skillDraft({ quote: 'user 2026-02-02 "b"' })]);
  wStaged(d, SKILL_TARGET, 'new body\n');
  let r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  let txt = readFileSync(join(b, SKILL_TARGET), 'utf8');
  let { fm } = parse(txt);
  assert.ok(fm);
  assert.equal(fm['match-command'], '\\bbacklog add\\b');
  assert.ok(new RegExp(fm['match-command'], 'm').test('node ".../bank.mjs" backlog add'));

  const f2 = flow();
  putAtStart(f2.b, f2.d, SKILL_TARGET, "---\nname: x\ndescription: \"old\"\nsource: user 2026-01-01 \"a\"\ncreated: 2026-01-01\nmatch-command: '\\bold cmd\\b'\n---\nold body\n");
  wDrafts(f2.d, [skillDraft({ quote: 'user 2026-02-02 "b"', match_command: '\\bnew cmd\\b' })]);
  wStaged(f2.d, SKILL_TARGET, 'new body\n');
  r = runT(f2.b, 'curate', 'apply', '--run', f2.id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  txt = readFileSync(join(f2.b, SKILL_TARGET), 'utf8');
  ({ fm } = parse(txt));
  assert.ok(fm);
  assert.equal(fm['match-command'], '\\bnew cmd\\b');
  assert.ok(new RegExp(fm['match-command'], 'm').test('run new cmd now'));
});

test('apply --yes: new skill draft with match_command writes it into frontmatter', () => {
  const { b, id, d } = flow();
  wDrafts(d, [skillDraft({ match_command: '\\bbacklog add\\b' })]);
  wStaged(d, SKILL_TARGET, 'body line\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const txt = readFileSync(join(b, SKILL_TARGET), 'utf8');
  const { fm } = parse(txt);
  assert.ok(fm);
  assert.equal(fm['match-command'], '\\bbacklog add\\b');
  assert.doesNotMatch(txt, /\\\\b/);
  assert.ok(new RegExp(fm['match-command'], 'm').test('node ".../bank.mjs" backlog add'));
});

test('apply --yes: skill descriptions with ": ", leading quote chars read back equal', () => {
  for (const desc of ['Use when: parsing x files', '"Quoted" start, then more', "'single' lead", 'has \\ backslash: "q"']) {
    const { b, id, d } = flow();
    wDrafts(d, [skillDraft({ description: desc })]);
    wStaged(d, SKILL_TARGET, 'body\n');
    const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { fm } = parse(readFileSync(join(b, SKILL_TARGET), 'utf8'));
    assert.ok(fm);
    assert.equal(fm.description, desc);
  }
});

test('apply --yes: declined skill needs a reason, row has layer skill', () => {
  const { b, id, d } = flow();
  wDrafts(d, [skillDraft()]);
  wStaged(d, SKILL_TARGET, 'body\n');
  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '0');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '0', '--decline-reasons', JSON.stringify({ 1: 'not wanted' }));
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].layer, 'skill');
  assert.equal(rows[0].kind, 'new');
  assert.equal(rows[0].reason, 'not wanted');
  assert.ok(!existsSync(join(b, SKILL_TARGET)));
});

test('apply --yes: skill target escaping the layer rejected, nothing written', () => {
  for (const t of ['skills/global/../../rules/x/SKILL.md', 'agent-skills/x/SKILL.md', 'rules/../x.md']) {
    const { b, id, d } = flow();
    wDrafts(d, [skillDraft({ target: t })]);
    wStaged(d, t, 'body\n');
    const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 1, t);
    assert.match(r.stderr, /outside rules\/ or skills\/<scope>\/<name>\/SKILL\.md: /);
    assert.ok(!existsSync(runFiles(d).apply));
    assert.ok(!existsSync(join(b, 'x.md')) && !existsSync(join(b, 'rules/x')) && !existsSync(join(b, 'agent-skills')));
  }
});

test('apply --show: skill edit prints description line and diff hunk', () => {
  const { b, id, d } = flow();
  putAtStart(b, d, SKILL_TARGET, '---\nname: x\ndescription: old\nsource: s\ncreated: 2026-01-01\n---\nold body\n');
  wDrafts(d, [skillDraft({ description: 'Use when: shown' })]);
  wStaged(d, SKILL_TARGET, 'new body\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`1\\. EDIT ${SKILL_TARGET.replace(/\./g, '\\.')}\\ndescription: Use when: shown\\n`));
  assert.match(r.stdout, /-old body/);
  assert.match(r.stdout, /\+new body/);
});

test('apply --yes: from outside the bank or equal to target is refused, nothing deleted', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/moved-rule.md';
  wStaged(d, target, '# Moved Rule\n\nnew content\n');
  const victim = join(b, '..', `victim-${id}.txt`);
  writeFileSync(victim, 'keep me\n');
  try {
    wDrafts(d, [{ target, from: `../victim-${id}.txt`, summary: 'moved rule', quote: 'quote move' }]);
    let r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, new RegExp(`${target.replace(/\./g, '\\.')}.*from`));
    assert.ok(existsSync(victim));

    wDrafts(d, [{ target, from: victim, summary: 'moved rule', quote: 'quote move' }]);
    r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(existsSync(victim));

    putAtStart(b, d, target, 'existing\n');
    wDrafts(d, [{ target, from: target, summary: 'moved rule', quote: 'quote move' }]);
    r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(readFileSync(join(b, target), 'utf8'), 'existing\n');
  } finally {
    rmSync(victim, { force: true });
  }
});

test('apply --show: prints the from path of a move draft', () => {
  const { b, id, d } = flow();
  const fromTarget = 'rules/p/old-rule.md';
  const target = 'rules/p/moved-rule.md';
  put(b, fromTarget, 'old content\n');
  wDrafts(d, [{ target, from: fromTarget, summary: 'moved rule', quote: 'quote move' }]);
  wStaged(d, target, 'new content\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^from: rules\/p\/old-rule\.md$/m);
});

test('apply --yes: missing decline reason changes nothing before exit 1, corrected retry succeeds', () => {
  const { b, id, d } = flow((/** @type {string} */ bb) => {
    put(bb, 'knowledge/p/note-one.md', 'orig one\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'note');
  });
  const t1 = 'rules/p/ok-one.md', t2 = 'rules/p/declined-two.md';
  rep(d, 'note-one', { target: 'p/note-one', status: 'updated', summary: 'adds note one', claims: ['x:1:1'] });
  putIn(join(runFiles(d).stage, 'knowledge/p/note-one.md'), 'writer output\n');
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1' },
    { target: t2, summary: 's2', quote: 'q2' },
  ]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--veto-notes', 'p/note-one');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.ok(!existsSync(join(b, t1)), 'rule written before validation');
  assert.ok(existsSync(join(runFiles(d).stage, 'knowledge/p/note-one.md')), 'note vetoed before validation');
  assert.ok(!existsSync(runFiles(d).apply));
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));

  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--veto-notes', 'p/note-one', '--decline-reasons', JSON.stringify({ 2: 'not wanted' }));
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(existsSync(join(b, t1)));
  assert.equal(readFileSync(join(b, 'knowledge/p/note-one.md'), 'utf8'), 'orig one\n');
  assert.deepEqual(apNoSha(d), {
    applied: [{ target: t1, kind: 'rule', status: 'new' }],
    declined: [{ target: t2, reason: 'not wanted' }],
    vetoed: [{ target: 'p/note-one', status: 'updated' }],
  });
});

test('apply: a later call merges into apply.json, vetoed from the earlier call is kept', () => {
  const { b, id, d } = flow((/** @type {string} */ bb) => {
    put(bb, 'knowledge/p/note-one.md', 'orig one\n');
    put(bb, 'knowledge/p/note-two.md', 'orig two\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'notes');
  });
  const t1 = 'rules/p/r1.md';
  rep(d, 'note-one', { target: 'p/note-one', status: 'updated', summary: 'adds note one', claims: ['x:1:1'] });
  rep(d, 'note-two', { target: 'p/note-two', status: 'updated', summary: 'adds note two', claims: ['x:2:1'] });
  putIn(join(runFiles(d).stage, 'knowledge/p/note-one.md'), 'one\n');
  putIn(join(runFiles(d).stage, 'knowledge/p/note-two.md'), 'two\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-one');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.deepEqual(apNoSha(d), {
    applied: [{ target: 'p/note-two', kind: 'note', status: 'updated' }],
    declined: [],
    vetoed: [{ target: 'p/note-one', status: 'updated' }],
  });

  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }]);
  wStaged(d, t1, 'c1\n');
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--yes', '1').status, 0);
  const r3 = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'changed mind' }));
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.deepEqual(apNoSha(d), {
    applied: [{ target: 'p/note-two', kind: 'note', status: 'updated' }],
    declined: [{ target: t1, reason: 'changed mind' }],
    vetoed: [{ target: 'p/note-one', status: 'updated' }],
  });
});

test('apply: no mode flag, non-numeric, out-of-range and valueless --yes exit 2 with usage', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/r1.md';
  wDrafts(d, [{ target: t, summary: 's', quote: 'q' }]);
  wStaged(d, t, 'c\n');
  for (const args of [[], ['--yes', 'abc'], ['--yes', '9'], ['--yes'], ['--yes', '1,,'], ['--yes', '1,x']]) {
    const r = runT(b, 'curate', 'apply', '--run', id, ...args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /usage|--yes/, args.join(' '));
    assert.ok(!existsSync(join(b, t)), args.join(' '));
    assert.ok(!existsSync(runFiles(d).apply), args.join(' '));
  }
});

/** @type {ReturnType<typeof flow> | null} */
let stagedTmpl = null;
function stagedNotes() {
  if (!stagedTmpl) {
    const f = flow((/** @type {string} */ bb) => {
      put(bb, 'knowledge/demo/old.md', 'old\n');
      g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'old note');
    });
    const { d, A, B } = f;
    putIn(join(runFiles(d).stage, 'knowledge/demo/fresh.md'), 'staged fresh\n');
    putIn(join(runFiles(d).stage, 'knowledge/demo/old.md'), 'staged old edit\n');
    mkdirSync(runFiles(d).dir + '/write', { recursive: true });
    putIn(runFiles(d).manifest, JSON.stringify([
      { target: 'demo/fresh', status: 'updated', summary: 'sf', claims: [`${A}:2:1`] },
      { target: 'demo/old', status: 'updated', summary: 'so', claims: [`${B}:2:1`] },
    ]));
    stagedTmpl = f;
  }
  const b = tmp();
  copyTree(stagedTmpl.b, b);
  return { b, id: stagedTmpl.id, d: join(b, '.cache/curate', stagedTmpl.id), A: stagedTmpl.A, B: stagedTmpl.B, C: stagedTmpl.C };
}
const applyJson = (/** @type {string} */ d) => readJson(runFiles(d).apply);
const yes0 = (/** @type {string} */ b, /** @type {string} */ id, /** @type {string[]} */ ...a) => runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', ...a);

test('apply --yes: manifest notes are promoted from stage/ into the bank', () => {
  const { b, id, d } = stagedNotes();
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/fresh.md'), 'utf8'), 'staged fresh\n');
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'staged old edit\n');
  const aj = applyJson(d);
  assert.deepEqual(aj.applied, [
    { target: 'demo/fresh', kind: 'note', status: 'updated' },
    { target: 'demo/old', kind: 'note', status: 'updated' },
  ]);
  assert.ok(!('refused' in aj));
});

test('apply --yes: staged updated note refused when the bank file appeared since startCommit, its source log stays in log/', () => {
  const { b, id, d, A, B } = stagedNotes();
  put(b, 'knowledge/demo/fresh.md', 'bank text\n');
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/fresh.md'), 'utf8'), 'bank text\n');
  assert.match(r.stdout, /refused demo\/fresh: target-changed; units re-staged by a later run/);
  const aj = applyJson(d);
  assert.deepEqual(aj.refused, [{ target: 'demo/fresh', reason: 'target-changed' }]);
  assert.deepEqual(aj.applied.map((/** @type {{ target: string }} */ a) => a.target), ['demo/old']);
  assert.deepEqual(readJson(runFiles(d).manifest).map((/** @type {{ target: string }} */ e) => e.target), ['demo/old']);
  assert.ok(!existsSync(join(runFiles(d).stage, 'knowledge/demo/fresh.md')));
  assert.ok(readJson(join(d, 'units.json')).units.some((/** @type {{ log: string }} */ u) => u.log === A), 'apply does not edit units.json');
  putIn(runFiles(d).summary, 'verified\n');
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.ok(existsSync(join(b, 'work/p/log', A)), 'refused outcome keeps its source in log/');
  assert.ok(existsSync(join(b, 'work/p/log/archive', B)), 'fully applied file is archived');
});

test('apply --yes: staged updated note refused when the bank copy changed since startCommit', () => {
  const { b, id, d } = stagedNotes();
  writeFileSync(join(b, 'knowledge/demo/old.md'), 'newer\n');
  g(b, 'add', 'knowledge/demo/old.md'); g(b, 'commit', '-q', '-m', 'newer old');
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'newer\n');
  assert.deepEqual(applyJson(d).refused, [{ target: 'demo/old', reason: 'target-changed' }]);
});

test('apply --yes: staged note already in the bank byte for byte (rerun after partial promotion) is applied, not refused', () => {
  const { b, id, d } = stagedNotes();
  put(b, 'knowledge/demo/fresh.md', 'staged fresh\n');
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /refused/);
  assert.ok(!('refused' in applyJson(d)));
  assert.deepEqual(applyJson(d).applied.map((/** @type {{ target: string }} */ a) => a.target), ['demo/fresh', 'demo/old']);
});

test('apply --yes: staged manifest target escaping the bank is refused, nothing written outside', () => {
  const { b, id, d } = stagedNotes();
  const mf = runFiles(d).manifest;
  const esc = '../../esc-promote11';
  rmSync(join(b, '..', 'esc-promote11.md'), { force: true });
  writeFileSync(mf, JSON.stringify([...readJson(mf), { target: esc, status: 'updated', summary: 'x', claims: [] }]));
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, '..', 'esc-promote11.md')), 'wrote outside the bank');
  assert.deepEqual(applyJson(d).refused, [{ target: esc, reason: 'bad-target' }]);
});

test('apply --veto-notes: staged new note veto exits 0, removes the staged file, bank knowledge/ untouched', () => {
  const { b, id, d } = stagedNotes();
  const r = yes0(b, id, '--veto-notes', 'demo/fresh');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(runFiles(d).stage, 'knowledge/demo/fresh.md')));
  assert.ok(!existsSync(join(b, 'knowledge/demo/fresh.md')));
  const aj = applyJson(d);
  assert.deepEqual(aj.vetoed, [{ target: 'demo/fresh', status: 'updated' }]);
  assert.deepEqual(aj.applied.map((/** @type {{ target: string }} */ a) => a.target), ['demo/old']);
});

test('apply --veto-notes: staged updated note veto leaves the bank note byte-identical, bank not restored', () => {
  const { b, id, d } = stagedNotes();
  writeFileSync(join(b, 'knowledge/demo/old.md'), 'dirty uncommitted\n');
  const r = yes0(b, id, '--veto-notes', 'demo/old,demo/fresh');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'dirty uncommitted\n');
  assert.ok(!existsSync(join(runFiles(d).stage, 'knowledge/demo/old.md')));
  assert.deepEqual(applyJson(d).vetoed, [{ target: 'demo/old', status: 'updated' }, { target: 'demo/fresh', status: 'updated' }]);
});

test('apply --veto-notes then separate --yes: staged vetoed note is not promoted in second call', () => {
  const { b, id, d } = stagedNotes();
  const r1 = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'demo/fresh');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.ok(!existsSync(join(runFiles(d).stage, 'knowledge/demo/fresh.md')));
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(!existsSync(join(b, 'knowledge/demo/fresh.md')));
  const aj = applyJson(d);
  assert.deepEqual(aj.vetoed, [{ target: 'demo/fresh', status: 'updated' }]);
  assert.deepEqual(aj.applied.map((/** @type {{ target: string }} */ a) => a.target), ['demo/old']);
});

test('apply --yes: staged noise-only run (no drafts.json) promotes and writes apply.json, commit succeeds', () => {
  const { b, id, d } = stagedNotes();
  rmSync(runFiles(d).drafts, { force: true });
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(applyJson(d).applied.map((/** @type {{ target: string }} */ e) => e.target), ['demo/fresh', 'demo/old']);
  putIn(runFiles(d).summary, 'verified\n');
  const c = commitC(b, id);
  assert.doesNotMatch(c.stderr, /missing apply\.json/);
  assert.equal(c.status, 0, c.stdout + c.stderr);
});

test('apply --yes: a log edited after prep no longer fails apply or commit; its note promotes and the file is archived', () => {
  const { b, id, d, A, B } = stagedNotes();
  appendFileSync(join(b, 'work/p/log', A), '- edited after prep\n');
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /log-changed/);
  assert.ok(existsSync(join(b, 'knowledge/demo/fresh.md')));
  assert.deepEqual(applyJson(d).applied.map((/** @type {{ target: string }} */ a) => a.target), ['demo/fresh', 'demo/old']);
  putIn(runFiles(d).summary, 'verified\n');
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  for (const f of [A, B]) {
    assert.ok(!existsSync(join(b, 'work/p/log', f)), `${f} moved from log/`);
    assert.ok(existsSync(join(b, 'work/p/log/archive', f)), `${f} in archive/`);
  }
});

test('apply --yes: a vetoed note keeps its source log in log/; the other file is archived', () => {
  const { b, id, d, A, B } = stagedNotes();
  const r = yes0(b, id, '--veto-notes', 'demo/fresh');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'knowledge/demo/fresh.md')));
  putIn(runFiles(d).summary, 'verified\n');
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.ok(existsSync(join(b, 'work/p/log', A)), 'vetoed source stays in log/');
  assert.ok(existsSync(join(b, 'work/p/log/archive', B)));
});

test('apply --yes: a draft target edited after startCommit is dropped, its source log stays in log/, the applied draft archives its own', () => {
  const { b, id, d, A, B } = stagedNotes();
  const t1 = 'rules/p/changed.md', t2 = 'rules/p/fine.md';
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1', claims: [`${A}:4:1`] },
    { target: t2, summary: 's2', quote: 'q2', claims: [`${B}:4:1`] },
  ]);
  wStaged(d, t1, 'draft 1\n');
  wStaged(d, t2, 'draft 2\n');
  put(b, t1, 'appeared after start\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^dropped rules\/p\/changed\.md: target-changed$/m);
  assert.equal(readFileSync(join(b, t1), 'utf8'), 'appeared after start\n');
  assert.ok(existsSync(join(b, t2)));
  putIn(runFiles(d).summary, 'verified\n');
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.ok(existsSync(join(b, 'work/p/log', A)), 'dropped outcome keeps its source in log/');
  assert.ok(existsSync(join(b, 'work/p/log/archive', B)), 'applied outcome archives its source');
});

test('apply and commit: a run staged with the old units.json shape (files hash map) still applies and commits', () => {
  const { b, id, d, A, B } = stagedNotes();
  const uf = join(d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...readJson(uf), files: { [A]: 'stale-hash', [B]: 'stale-hash' } }));
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  putIn(runFiles(d).summary, 'verified\n');
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.ok(existsSync(join(b, 'work/p/log/archive', A)) && existsSync(join(b, 'work/p/log/archive', B)));
});

test('apply --show: staged rule draft whose bank target changed since startCommit is dropped and not numbered', () => {
  const { b, id, d, A, B } = stagedNotes();
  const t1 = 'rules/p/changed.md', t2 = 'rules/p/fine.md';
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1', claims: [`${A}:4:1`] },
    { target: t2, summary: 's2', quote: 'q2', claims: [`${B}:4:1`] },
  ]);
  wStaged(d, t1, 'draft 1\n');
  wStaged(d, t2, 'draft 2\n');
  put(b, t1, 'appeared after start\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^dropped rules\/p\/changed\.md: target-changed$/m);
  assert.match(r.stdout, /^1\. NEW rules\/p\/fine\.md$/m);
  assert.doesNotMatch(r.stdout, /\d\. (NEW|EDIT) rules\/p\/changed\.md/);
  assert.ok(!readJson(runFiles(d).drafts).some((/** @type {{ target: string }} */ x) => x.target === t1));
  assert.ok(!existsSync(join(d, t1)));
});

test('apply --yes: staged draft target escaping rules/ and skills/ is refused', () => {
  const { b, id, d } = stagedNotes();
  wDrafts(d, [{ target: 'knowledge/p/x.md', summary: 's', quote: 'q' }]);
  wStaged(d, 'knowledge/p/x.md', 'x\n');
  const r = yes0(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /outside rules\/ or skills\//);
  assert.ok(!existsSync(join(b, 'knowledge/p/x.md')));
});

test('apply --yes: a ready run 40 days old still applies (no expiry)', () => {
  const { b, id, d } = stagedNotes();
  const old = new Date(Date.now() - 40 * 86400e3);
  for (const f of ['units.json', 'write/manifest.json']) utimesSync(join(d, f), old, old);
  const uf = join(d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...readJson(uf), started: old.toISOString() }));
  utimesSync(d, old, old);
  const r = yes0(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(b, 'knowledge/demo/fresh.md')));
});

test('findings: apply records a refused note and a dropped draft as dropped lines with their targets', () => {
  const { b, id, d, A } = stagedNotes();
  put(b, 'knowledge/demo/fresh.md', 'bank text\n');
  const t1 = 'rules/p/changed.md';
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1', claims: [`${A}:4:1`] }]);
  wStaged(d, t1, 'draft 1\n');
  put(b, t1, 'appeared after start\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(readFindings(d).filter(f => f.step === 'apply').map(f => [f.severity, f.step, f.target, f.message]).sort(), [
    ['dropped', 'apply', 'demo/fresh', 'refused demo/fresh: target-changed'],
    ['dropped', 'apply', t1, `dropped ${t1}: target-changed`],
  ]);
});
