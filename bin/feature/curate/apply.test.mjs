import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runT, put, flow, rep, g } from '../../testkit.mjs';
import { readJson } from '../../infra/util.mjs';
import { today } from '../../infra/time.mjs';
import { parse } from '../../infra/frontmatter.mjs';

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

  const ledgerFile = join(b, 'curate', 'decisions.jsonl');
  const text = readFileSync(ledgerFile, 'utf8');
  const rows = text.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(rows, [
    { layer: 'rule', target: t1, kind: 'new', summary: 's1', src: A, run: id, date: today(), reason: 'user declined one', claims: [`${A}:2:1`] },
    { layer: 'rule', target: t2, kind: 'new', summary: 's2', src: B, run: id, date: today(), reason: 'user declined two', claims: [`${B}:3:1`] },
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
  assert.equal(fm.name, 'x');
  assert.equal(fm.description, 'Use when x.');
  assert.ok(fm.source.includes('q "new"'));
  assert.equal(fm.created, today());
  assert.equal(body, 'body line\n');
  assert.doesNotMatch(txt, /^summary:/m);
});

test('apply --yes: skill edit keeps created and appends source; apply.json kind skill', () => {
  const { b, id, d } = flow();
  put(b, SKILL_TARGET, '---\nname: x\ndescription: old\nsource: user 2026-01-01 "a"\ncreated: 2026-01-01\n---\nold body\n');
  wDrafts(d, [skillDraft({ quote: 'user 2026-02-02 "b"' })]);
  wStaged(d, SKILL_TARGET, 'new body\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const { fm, body } = parse(readFileSync(join(b, SKILL_TARGET), 'utf8'));
  assert.equal(fm.created, '2026-01-01');
  assert.ok(fm.source.includes('user 2026-01-01 "a"') && fm.source.includes('user 2026-02-02 "b"'), fm.source);
  assert.equal(body, 'new body\n');
  const aj = readJson(join(d, 'apply.json'));
  assert.deepEqual(aj.applied, [{ target: SKILL_TARGET, kind: 'skill', status: 'updated' }]);
});

test('apply --yes: skill descriptions with ": ", leading quote chars read back equal', () => {
  for (const desc of ['Use when: parsing x files', '"Quoted" start, then more', "'single' lead", 'has \\ backslash: "q"']) {
    const { b, id, d } = flow();
    wDrafts(d, [skillDraft({ description: desc })]);
    wStaged(d, SKILL_TARGET, 'body\n');
    const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(parse(readFileSync(join(b, SKILL_TARGET), 'utf8')).fm.description, desc);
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
    assert.ok(!existsSync(join(d, 'apply.json')));
    assert.ok(!existsSync(join(b, 'x.md')) && !existsSync(join(b, 'rules/x')) && !existsSync(join(b, 'agent-skills')));
  }
});

test('apply --show: skill edit prints description line and diff hunk', () => {
  const { b, id, d } = flow();
  put(b, SKILL_TARGET, '---\nname: x\ndescription: old\nsource: s\ncreated: 2026-01-01\n---\nold body\n');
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

    put(b, target, 'existing\n');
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
  const { b, id, d } = flow();
  const t1 = 'rules/p/ok-one.md', t2 = 'rules/p/declined-two.md';
  rep(d, 'note-one', { target: 'p/note-one', status: 'new', summary: 'adds note one', claims: ['x:1:1'] });
  put(b, 'knowledge/p/note-one.md', 'writer output\n');
  wDrafts(d, [
    { target: t1, summary: 's1', quote: 'q1' },
    { target: t2, summary: 's2', quote: 'q2' },
  ]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--veto-notes', 'p/note-one');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.ok(!existsSync(join(b, t1)), 'rule written before validation');
  assert.ok(existsSync(join(b, 'knowledge/p/note-one.md')), 'note vetoed before validation');
  assert.ok(!existsSync(join(d, 'apply.json')));
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));

  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1', '--veto-notes', 'p/note-one', '--decline-reasons', JSON.stringify({ 2: 'not wanted' }));
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(existsSync(join(b, t1)));
  assert.ok(!existsSync(join(b, 'knowledge/p/note-one.md')));
  assert.deepEqual(readJson(join(d, 'apply.json')), {
    applied: [{ target: t1, kind: 'rule', status: 'new' }],
    declined: [{ target: t2, reason: 'not wanted' }],
    vetoed: [{ target: 'p/note-one', status: 'new' }],
  });
});

test('apply: a later call merges into apply.json, vetoed from the earlier call is kept', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/r1.md';
  rep(d, 'note-one', { target: 'p/note-one', status: 'new', summary: 'adds note one', claims: ['x:1:1'] });
  rep(d, 'note-two', { target: 'p/note-two', status: 'new', summary: 'adds note two', claims: ['x:2:1'] });
  put(b, 'knowledge/p/note-one.md', 'one\n');
  put(b, 'knowledge/p/note-two.md', 'two\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--veto-notes', 'p/note-one');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.deepEqual(readJson(join(d, 'apply.json')), {
    applied: [{ target: 'p/note-two', kind: 'note', status: 'new' }],
    declined: [],
    vetoed: [{ target: 'p/note-one', status: 'new' }],
  });

  // a later decision for the same draft replaces the earlier one
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }]);
  wStaged(d, t1, 'c1\n');
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--yes', '1').status, 0);
  const r3 = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'changed mind' }));
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.deepEqual(readJson(join(d, 'apply.json')), {
    applied: [{ target: 'p/note-two', kind: 'note', status: 'new' }],
    declined: [{ target: t1, reason: 'changed mind' }],
    vetoed: [{ target: 'p/note-one', status: 'new' }],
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
    assert.ok(!existsSync(join(d, 'apply.json')), args.join(' '));
  }
});

// --- guard drafts in apply ---
const GUARD_TARGET = 'guards/global/g-one/decl.json';
const guardDraft = (o = {}) => ({ target: GUARD_TARGET, summary: 'guard s', quote: 'q "new"', decline_hint: 'h', claims: [], ...o });
const GUARD_DECL = JSON.stringify({ scope: 'global', id: 'g-one', fm: { id: 'g-one' }, body: 'm', fixtures: [{}] }) + '\n';

test('apply --show: guard draft prints NEW, the quote and no description line', () => {
  const { b, id, d } = flow();
  wDrafts(d, [guardDraft()]);
  wStaged(d, GUARD_TARGET, GUARD_DECL);
  const r = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1\. NEW guards\/global\/g-one\/decl\.json/);
  assert.match(r.stdout, /quote: q "new"/);
  assert.doesNotMatch(r.stdout, /^description:/m);
});

test('apply --yes: accepted guard draft is handed to guard add, not written, no applied entry', () => {
  const { b, id, d } = flow();
  wDrafts(d, [guardDraft()]);
  wStaged(d, GUARD_TARGET, GUARD_DECL);
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`guard draft ${GUARD_TARGET.replace(/\./g, '\\.')}: run bank guard add --file ${join(d, GUARD_TARGET).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.ok(!existsSync(join(b, 'guards')), 'nothing written under guards/');
  const ap = readJson(join(d, 'apply.json'));
  assert.deepEqual(ap.applied, []);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')));
});

test('apply --yes: declined guard draft is recorded with layer guard, kind new', () => {
  const { b, id, d } = flow();
  wDrafts(d, [guardDraft()]);
  wStaged(d, GUARD_TARGET, GUARD_DECL);
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '0', '--decline-reasons', JSON.stringify({ 1: 'not wanted' }));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].layer, 'guard');
  assert.equal(rows[0].kind, 'new');
  assert.equal(rows[0].target, GUARD_TARGET);
  assert.ok(!existsSync(join(b, 'guards')));
});
