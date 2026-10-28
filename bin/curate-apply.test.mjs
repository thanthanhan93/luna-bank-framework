import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { runT, put, flow, rep } from './testkit.mjs';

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
  assert.match(content, new RegExp(`\ncreated: ${new Date().toISOString().slice(0, 10)}\n`));
  assert.match(content, /---\n# My Rule\n\nrule body\n$/);

  const applyLog = readFileSync(join(d, 'apply.json'), 'utf8');
  assert.deepEqual(JSON.parse(applyLog), [{ target, outcome: 'written' }]);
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
  assert.deepEqual(JSON.parse(applyLog), [{ target: toTarget, outcome: 'moved' }]);
});

test('apply --yes: unselected not written', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/rule-1.md';
  const t2 = 'rules/p/rule-2.md';
  const t3 = 'rules/p/rule-3.md';
  wDrafts(d, [
    { target: t1, summary: 'rule 1', quote: 'quote 1' },
    { target: t2, summary: 'rule 2', quote: 'quote 2' },
    { target: t3, summary: 'rule 3', quote: 'quote 3' },
  ]);
  wStaged(d, t1, 'c1\n');
  wStaged(d, t2, 'c2\n');
  wStaged(d, t3, 'c3\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1,3');
  assert.equal(r.status, 0, r.stdout + r.stderr);

  assert.ok(existsSync(join(b, t1)));
  assert.ok(!existsSync(join(b, t2)));
  assert.ok(existsSync(join(b, t3)));

  const applyLog = JSON.parse(readFileSync(join(d, 'apply.json'), 'utf8'));
  assert.deepEqual(applyLog, [
    { target: t1, outcome: 'written' },
    { target: t2, outcome: 'declined' },
    { target: t3, outcome: 'written' },
  ]);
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
  assert.match(n, new RegExp(`^created: ${new Date().toISOString().slice(0, 10)}$`, 'm'));
});

test('apply --yes: declined drafts append new and edit lines to rules/declined.jsonl, idempotent on rerun', () => {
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
    { target: tNew, summary: 'new declined summary', quote: 'q2', claims: [`${A}:4:1`] },
    { target: tEdit, summary: 'edit declined summary', quote: 'q3', claims: [`${B}:3:1`] },
    { target: tMove, from: tFrom, summary: 'move declined summary', quote: 'q4', claims: [`${B}:5:1`] },
  ]);
  wStaged(d, tKeep, 'keep\n');
  wStaged(d, tNew, 'new\n');
  wStaged(d, tEdit, 'edit\n');
  wStaged(d, tMove, 'move\n');

  const r1 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  // Rerun same command: must not duplicate lines for (run, target)
  const r2 = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);

  const ledgerFile = join(b, 'rules', 'declined.jsonl');
  assert.ok(existsSync(ledgerFile));
  const today = new Date().toISOString().slice(0, 10);
  const rows = readFileSync(ledgerFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(rows, [
    { target: tNew, kind: 'new', summary: 'new declined summary', src: A, run: id, date: today },
    { target: tEdit, kind: 'edit', summary: 'edit declined summary', src: B, run: id, date: today },
    { target: tMove, kind: 'edit', summary: 'move declined summary', src: B, run: id, date: today },
  ]);
});

test('apply --yes: all approved creates no rules/declined.jsonl', () => {
  const { b, id, d } = flow();
  const t1 = 'rules/p/r1.md';
  wDrafts(d, [{ target: t1, summary: 's1', quote: 'q1' }]);
  wStaged(d, t1, 'c1\n');

  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'rules', 'declined.jsonl')));
});
