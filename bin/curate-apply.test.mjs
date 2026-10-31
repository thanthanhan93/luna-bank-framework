import test from 'node:test';
import { readJson } from './util.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runT, put, flow, rep, g, commitC } from './testkit.mjs';
import { today } from './time.mjs';

const wDrafts = (d, arr) => writeFileSync(join(d, 'drafts.json'), JSON.stringify(arr));
const wStaged = (d, target, content) => {
  const f = join(d, target);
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
  put(b, target, 'line 1\nline 2\n');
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

  // Review focus: after editing staged file, rerun --show shows edited staged file and bank is unchanged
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

test('apply --show: MANIFEST line carries skipped-before', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'adds my rule', quote: 'quote from session' }]);
  wStaged(d, target, 'new rule content\n');
  rep(d, 'w1', { status: 'updated', skipped_before: { date: '2026-10-01', reason: 'thin: one-off' } });

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /p\/note-one  updated  claims=.*  adds note one  skipped-before=2026-10-01 thin: one-off/);
});

test('apply --show: no manifest block when writer/manifest.json absent', () => {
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

  const applyLog = readFileSync(join(d, 'apply.json'), 'utf8');
  assert.deepEqual(JSON.parse(applyLog), {
    applied: [{ target, kind: 'rule', status: 'new' }],
    declined: [],
    vetoed: [],
  });
});

test('apply --yes: from deleted', () => {
  const { b, id, d } = flow();
  const fromTarget = 'rules/p/old-rule.md';
  const toTarget = 'rules/p/moved-rule.md';
  put(b, fromTarget, 'old content\n');
  assert.ok(existsSync(join(b, fromTarget)));

  wDrafts(d, [
    { target: toTarget, from: fromTarget, summary: 'moved rule', quote: 'quote move' },
  ]);
  wStaged(d, toTarget, '# Moved Rule\n\nnew content\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);

  assert.ok(!existsSync(join(b, fromTarget)));
  assert.ok(existsSync(join(b, toTarget)));
  const content = readFileSync(join(b, toTarget), 'utf8');
  assert.match(content, /\nsource: quote move\n/);

  const applyLog = readFileSync(join(d, 'apply.json'), 'utf8');
  assert.deepEqual(JSON.parse(applyLog), {
    applied: [{ target: toTarget, kind: 'rule', status: 'new' }],
    declined: [],
    vetoed: [],
  });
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

  const applyLog = JSON.parse(readFileSync(join(d, 'apply.json'), 'utf8'));
  assert.deepEqual(applyLog, {
    applied: [
      { target: t1, kind: 'rule', status: 'new' },
      { target: t3, kind: 'rule', status: 'new' },
    ],
    declined: [{ target: t2, reason: 'user declined rule two' }],
    vetoed: [],
  });
});

test('apply --yes: path outside rules/ rejected', () => {
  const { b, id, d } = flow();
  const badTarget1 = 'knowledge/p/bad.md';
  wDrafts(d, [
    { target: badTarget1, summary: 'bad target', quote: 'quote bad' },
  ]);
  wStaged(d, badTarget1, 'content\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r1.status, 1);
  assert.ok(!existsSync(join(b, badTarget1)));
  assert.ok(!existsSync(join(d, 'apply.json')));

  const badTarget2 = 'rules/../escaped.md';
  wDrafts(d, [
    { target: badTarget2, summary: 'dotdot target', quote: 'quote dotdot' },
  ]);
  wStaged(d, badTarget2, 'content\n');

  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r2.status, 1);
  assert.ok(!existsSync(join(d, 'apply.json')));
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
  put(b, t1, '---\nsource: user 2026-10-01 "a"\ncreated: 2026-10-01\n---\nold\n');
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
  put(b, t1, '---\ncreated: 2026-10-01\n---\nold\n');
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
  put(b, tEdit, '---\nsource: user 2026-10-01 "x"\ncreated: 2026-10-01\nsummary: old\n---\nbody\n');
  put(b, tFrom, '---\nsource: user 2026-10-01 "y"\ncreated: 2026-10-01\nsummary: old move\n---\nbody\n');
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
  // Rerun same command: the merge key makes it idempotent, the file is unchanged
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

test('apply --veto-notes: new note file removed, vetoed section in apply.json, unvetoed note in applied', () => {
  const { b, id, d } = flow();
  rep(d, 'note-one', { target: 'p/note-one', status: 'new', summary: 'adds note one', claims: ['x:1:1'] });
  rep(d, 'note-two', { target: 'p/note-two', status: 'new', summary: 'adds note two', claims: ['x:2:1'] });
  put(b, 'knowledge/p/note-one.md', 'writer output\n');
  put(b, 'knowledge/p/note-two.md', 'writer output two\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-one');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'knowledge/p/note-one.md')));
  assert.ok(existsSync(join(b, 'knowledge/p/note-two.md')));
  const aj = JSON.parse(readFileSync(join(d, 'apply.json'), 'utf8'));
  assert.deepEqual(aj, {
    applied: [{ target: 'p/note-two', kind: 'note', status: 'new' }],
    declined: [],
    vetoed: [{ target: 'p/note-one', status: 'new' }],
  });
});

test('apply --veto-notes: updated note restored to startCommit content', () => {
  const { b, id, d } = flow(bb => {
    put(bb, 'knowledge/p/note-two.md', 'old\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'note');
  });
  rep(d, 'note-two', { target: 'p/note-two', status: 'updated', summary: 'updates note two', claims: ['x:2:1'] });
  // writeFileSync, not put(): put() backdates mtime, which hides the edit from git's stat cache
  writeFileSync(join(b, 'knowledge/p/note-two.md'), 'new\n');
  assert.equal(readFileSync(join(b, 'knowledge/p/note-two.md'), 'utf8'), 'new\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-two');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/p/note-two.md'), 'utf8'), 'old\n');
  const aj = JSON.parse(readFileSync(join(d, 'apply.json'), 'utf8'));
  assert.deepEqual(aj, { applied: [], declined: [], vetoed: [{ target: 'p/note-two', status: 'updated' }] });
});

test('apply --veto-notes: updated note veto refused when note committed after run start', () => {
  const { b, id, d } = flow(bb => {
    put(bb, 'knowledge/p/note-three.md', 'old\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'note');
  });
  rep(d, 'note-three', { target: 'p/note-three', status: 'updated', summary: 'updates note three', claims: ['x:3:1'] });
  writeFileSync(join(b, 'knowledge/p/note-three.md'), 'new\n');
  g(b, 'add', 'knowledge/p/note-three.md');
  g(b, 'commit', '-q', '-m', 'unrelated note change');

  const r = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-three');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/p/note-three.md'), 'utf8'), 'new\n');
  assert.ok(!existsSync(join(d, 'apply.json')));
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

  const today = new Date().toISOString().slice(0, 10);
  const ledgerFile = join(b, 'curate', 'decisions.jsonl');
  const text = readFileSync(ledgerFile, 'utf8');
  const rows = text.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(rows, [
    { layer: 'rule', target: t1, kind: 'new', summary: 's1', src: A, run: id, date: today, reason: 'user declined one', claims: [`${A}:2:1`] },
    { layer: 'rule', target: t2, kind: 'new', summary: 's2', src: B, run: id, date: today, reason: 'user declined two', claims: [`${B}:3:1`] },
  ]);
  assert.doesNotMatch(text, /hint one|hint two/);
  const aj = JSON.parse(readFileSync(join(d, 'apply.json'), 'utf8'));
  assert.deepEqual(aj, {
    applied: [],
    declined: [{ target: t1, reason: 'user declined one' }, { target: t2, reason: 'user declined two' }],
    vetoed: [],
  });
});

test('apply --yes: legacy rules/declined.jsonl is migrated when a decline is recorded', () => {
  const { b, id, d, A } = flow();
  put(b, 'rules/declined.jsonl', JSON.stringify({ target: 'rules/p/legacy.md', kind: 'new', summary: 'legacy s', reason: 'legacy reason', src: A, run: '20260101-000000-p', date: '2026-01-01' }) + '\n');
  wDrafts(d, [{ target: 'rules/p/new-dec.md', summary: 's', quote: 'q', claims: [`${A}:2:1`] }]);
  wStaged(d, 'rules/p/new-dec.md', 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0', '--decline-reasons', JSON.stringify({ 1: 'user declined' }));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'rules', 'declined.jsonl')), 'legacy file migrated away');
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(x => x.target).sort(), ['rules/p/legacy.md', 'rules/p/new-dec.md']);
  assert.ok(rows.every(x => x.layer === 'rule'));
  const legacy = rows.find(x => x.target === 'rules/p/legacy.md');
  assert.equal(legacy.reason, 'legacy reason');
});

test('apply --yes: declined draft with no reason exits 1, nothing appended', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/no-reason.md';
  wDrafts(d, [{ target: t, summary: 's', quote: 'q', decline_hint: '', claims: [] }]);
  wStaged(d, t, 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
  assert.ok(!existsSync(join(d, 'apply.json')));
});

test('apply --yes: declined with only decline_hint (no user reason) exits 1, nothing appended', () => {
  const { b, id, d } = flow();
  const t = 'rules/p/hint-only.md';
  wDrafts(d, [{ target: t, summary: 's', quote: 'q', decline_hint: 'merge with rules/p/other.md', claims: [] }]);
  wStaged(d, t, 'c\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
  assert.ok(!existsSync(join(d, 'apply.json')));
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

// Task 10: staged run fixture - 2 units (A, B), 2 notes, 2 drafts, one of each sourced by each unit.
function stagedFlow() {
  const f = flow();
  const { d, A, B } = f;
  const uf = join(d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...readJson(uf), staged: true }));
  for (const t of ['demo/n-a', 'demo/n-b']) wStaged(d, `stage/knowledge/${t}.md`, 'body\n');
  mkdirSync(join(d, 'writer'), { recursive: true });
  writeFileSync(join(d, 'writer', 'manifest.json'), JSON.stringify([
    { target: 'demo/n-a', status: 'new', summary: 's', claims: [`${A}:2:1`] },
    { target: 'demo/n-b', status: 'new', summary: 's', claims: [`${B}:2:1`] },
  ]));
  const ta = 'rules/p/from-a.md', tb = 'rules/p/from-b.md';
  wDrafts(d, [
    { target: ta, summary: 'sa', quote: 'qa', claims: [`${A}:4:1`] },
    { target: tb, summary: 'sb', quote: 'qb', claims: [`${B}:4:1`] },
  ]);
  wStaged(d, ta, 'draft a\n');
  wStaged(d, tb, 'draft b\n');
  return { ...f, ta, tb };
}

test('apply --show: staged run drops a stale unit with its note and draft', () => {
  const { b, id, d, A, B, ta, tb } = stagedFlow();
  appendFileSync(join(b, 'work/p/log', A), '- edited after prep\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`^dropped stale: ${A.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(r.stdout, /^dropped note: demo\/n-a$/m);
  assert.match(r.stdout, new RegExp(`^dropped draft: ${ta.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(r.stdout, new RegExp(`^1\\. NEW ${tb.replace(/\./g, '\\.')}$`, 'm'));
  assert.doesNotMatch(r.stdout, /\d\. NEW rules\/p\/from-a\.md/);
  assert.ok(!readJson(join(d, 'units.json')).units.some(u => u.log === A));
  assert.ok(readJson(join(d, 'units.json')).units.some(u => u.log === B));
});

test('apply --yes: staged run refuses when a unit went stale since --show', () => {
  const { b, id, A } = stagedFlow();
  const show = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(show.status, 0, show.stdout + show.stderr);
  assert.doesNotMatch(show.stdout, /dropped/);
  appendFileSync(join(b, 'work/p/log', A), '- edited after show\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /bank: curate apply: units went stale since --show; rerun --show/);
  assert.ok(!existsSync(join(b, 'rules/p/from-a.md')));
  assert.ok(!existsSync(join(b, 'rules/p/from-b.md')));
});

test('apply --show: non-staged run with an edited unit prints no dropped line', () => {
  const { b, id, d, A } = flow();
  wDrafts(d, [{ target: 'rules/p/r.md', summary: 's', quote: 'q', claims: [`${A}:4:1`] }]);
  wStaged(d, 'rules/p/r.md', 'content\n');
  appendFileSync(join(b, 'work/p/log', A), '- edited after prep\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /dropped/);
  assert.match(r.stdout, /1\. NEW rules\/p\/r\.md/);
});

// Task 11: staged-notes fixture - bank repo with committed knowledge/demo/old.md, staged new demo/fresh (src A) and updated demo/old (src B).
function stagedNotes() {
  const f = flow(bb => {
    put(bb, 'knowledge/demo/old.md', 'old\n');
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'old note');
  });
  const { d, A, B } = f;
  const uf = join(d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...readJson(uf), staged: true }));
  wStaged(d, 'stage/knowledge/demo/fresh.md', 'staged fresh\n');
  wStaged(d, 'stage/knowledge/demo/old.md', 'staged old edit\n');
  mkdirSync(join(d, 'writer'), { recursive: true });
  writeFileSync(join(d, 'writer', 'manifest.json'), JSON.stringify([
    { target: 'demo/fresh', status: 'new', summary: 'sf', claims: [`${A}:2:1`] },
    { target: 'demo/old', status: 'updated', summary: 'so', claims: [`${B}:2:1`] },
  ]));
  return f;
}
const applyJson = d => readJson(join(d, 'apply.json'));

test('apply --yes: staged run promotes new and updated notes into the bank', () => {
  const { b, id, d } = stagedNotes();
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/fresh.md'), 'utf8'), 'staged fresh\n');
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'staged old edit\n');
  const aj = applyJson(d);
  assert.deepEqual(aj.applied, [
    { target: 'demo/fresh', kind: 'note', status: 'new' },
    { target: 'demo/old', kind: 'note', status: 'updated' },
  ]);
  assert.ok(!('refused' in aj));
});

test('apply --yes: staged new note refused when the bank file exists, its unit is dropped', () => {
  const { b, id, d, A } = stagedNotes();
  put(b, 'knowledge/demo/fresh.md', 'bank text\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/fresh.md'), 'utf8'), 'bank text\n');
  assert.match(r.stdout, /refused demo\/fresh: exists; units re-staged by a later run/);
  const aj = applyJson(d);
  assert.deepEqual(aj.refused, [{ target: 'demo/fresh', reason: 'exists' }]);
  assert.deepEqual(aj.applied.map(a => a.target), ['demo/old']);
  assert.deepEqual(readJson(join(d, 'writer', 'manifest.json')).map(e => e.target), ['demo/old']);
  assert.ok(!existsSync(join(d, 'stage/knowledge/demo/fresh.md')));
  assert.ok(!readJson(join(d, 'units.json')).units.some(u => u.log === A));
});

test('apply --yes: staged updated note refused when the bank copy was committed after startCommit', () => {
  const { b, id, d } = stagedNotes();
  writeFileSync(join(b, 'knowledge/demo/old.md'), 'newer\n');
  g(b, 'add', 'knowledge/demo/old.md'); g(b, 'commit', '-q', '-m', 'newer old');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'newer\n');
  assert.deepEqual(applyJson(d).refused, [{ target: 'demo/old', reason: 'target-changed' }]);
});

test('apply --yes: staged updated note refused when the bank copy has an uncommitted edit', () => {
  const { b, id, d } = stagedNotes();
  writeFileSync(join(b, 'knowledge/demo/old.md'), 'dirty\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'dirty\n');
  assert.deepEqual(applyJson(d).refused, [{ target: 'demo/old', reason: 'target-changed' }]);
});

test('apply --yes: non-staged run leaves the bank note alone and has no refused key', () => {
  const { b, id, d } = flow();
  rep(d, 'note-one', { target: 'p/note-one', status: 'new', summary: 's', claims: ['x:1:1'] });
  put(b, 'knowledge/p/note-one.md', 'writer output\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/p/note-one.md'), 'utf8'), 'writer output\n');
  const aj = applyJson(d);
  assert.deepEqual(aj.applied, [{ target: 'p/note-one', kind: 'note', status: 'new' }]);
  assert.ok(!('refused' in aj));
});

// Task 12: veto of a staged note discards the staged file only; the bank is never touched.
test('apply --veto-notes: staged new note discards the staged file, bank stays untouched', () => {
  const { b, id, d } = stagedNotes();
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--veto-notes', 'demo/fresh');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(d, 'stage/knowledge/demo/fresh.md')));
  assert.ok(!existsSync(join(b, 'knowledge/demo/fresh.md')));
  const aj = applyJson(d);
  assert.deepEqual(aj.vetoed, [{ target: 'demo/fresh', status: 'new' }]);
  assert.ok(!aj.applied.some(a => a.target === 'demo/fresh'));
  assert.deepEqual(aj.applied.map(a => a.target), ['demo/old']);
});

test('apply --veto-notes: staged updated note vetoed after the bank copy moved is not refused and the bank is untouched', () => {
  const { b, id, d } = stagedNotes();
  writeFileSync(join(b, 'knowledge/demo/old.md'), 'newer\n');
  g(b, 'add', 'knowledge/demo/old.md'); g(b, 'commit', '-q', '-m', 'newer old');
  const before = g(b, 'status', '--short');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--veto-notes', 'demo/old,demo/fresh');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(b, 'knowledge/demo/old.md'), 'utf8'), 'newer\n');
  assert.equal(g(b, 'status', '--short'), before);
  assert.ok(!existsSync(join(d, 'stage/knowledge/demo/old.md')));
  const aj = applyJson(d);
  assert.deepEqual(aj.vetoed, [{ target: 'demo/old', status: 'updated' }, { target: 'demo/fresh', status: 'new' }]);
  assert.ok(!('refused' in aj));
});

test('apply --veto-notes: staged run, target not in the manifest exits 1', () => {
  const { b, id } = stagedNotes();
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--veto-notes', 'demo/nope');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no vetoable note "demo\/nope" in writer manifest/);
});

test('apply --yes: staged run without drafts.json still promotes notes, writes apply.json, commit succeeds', () => {
  const { b, id, d } = stagedNotes();
  rmSync(join(d, 'drafts.json'), { force: true });
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(d, 'apply.json')), 'apply.json written');
  assert.equal(readFileSync(join(b, 'knowledge/demo/fresh.md'), 'utf8'), 'staged fresh\n');
  assert.deepEqual(applyJson(d).applied.map(e => e.target), ['demo/fresh', 'demo/old']);
  writeFileSync(join(d, 'summary.txt'), 'verified\n'); // verify's own checks (note frontmatter, claim ids) are out of scope for this fixture
  const c = commitC(b, id);
  assert.doesNotMatch(c.stderr, /missing apply\.json/);
  assert.equal(c.status, 0, c.stdout + c.stderr);
});

test('apply --yes: staged manifest target escaping the bank is refused, nothing written outside', () => {
  const { b, id, d } = stagedNotes();
  const mf = join(d, 'writer', 'manifest.json');
  const esc = '../../esc-promote';
  rmSync(join(b, '..', 'esc-promote.md'), { force: true }); // leftover of an earlier run in the shared tmpdir
  writeFileSync(mf, JSON.stringify([...readJson(mf), { target: esc, status: 'new', summary: 'x', claims: [] }]));
  wStaged(d, 'stage/knowledge/../../esc-promote.md', 'evil\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, '..', 'esc-promote.md')), 'wrote outside the bank');
  assert.ok(!existsSync(join(b, 'knowledge', '..', '..', 'esc-promote.md')));
  assert.deepEqual(applyJson(d).refused, [{ target: esc, reason: 'bad-target' }]);
});

test('apply --yes: staged note already in the bank byte for byte (rerun after a partial failure) is applied, not refused', () => {
  const { b, id, d } = stagedNotes();
  put(b, 'knowledge/demo/fresh.md', 'staged fresh\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /refused/);
  const aj = applyJson(d);
  assert.ok(!('refused' in aj));
  assert.deepEqual(aj.applied.map(a => a.target), ['demo/fresh', 'demo/old']);
});

test('apply --yes: a refused note keeps the units that also source a promoted note', () => {
  const { b, id, d, A, B } = stagedNotes();
  const mf = join(d, 'writer', 'manifest.json');
  writeFileSync(mf, JSON.stringify([
    { target: 'demo/fresh', status: 'new', summary: 'sf', claims: [`${A}:2:1`, `${B}:2:1`] },
    { target: 'demo/old', status: 'updated', summary: 'so', claims: [`${B}:2:1`] },
  ]));
  put(b, 'knowledge/demo/fresh.md', 'bank text\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const units = readJson(join(d, 'units.json')).units.map(u => u.log);
  assert.ok(!units.includes(A), 'unit sourcing only the refused note must drop');
  assert.ok(units.includes(B), 'unit that also sources a promoted note must stay');
});
