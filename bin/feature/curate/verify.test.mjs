import { test } from 'node:test';
import { readJson } from '../../infra/util.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { appendTodo, outcomeLines, lessonGroups } from './reports.mjs';
import { repair } from './repair.mjs';
import { tmp, put, g, runT, runT as run, runId, runDir, prepBank, putIn, verify, flow, commitC } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readdirSync } from 'node:fs';

const lessonsOf = (/** @type {string} */ d) => JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
const lid = (/** @type {string} */ d) => lessonsOf(d)[0].id;
/** every lesson claim must sit in some draft; a skip draft covers the ids the case draft does not */
const coverRest = (/** @type {string} */ d, /** @type {string[]} */ claims) => {
  const rest = lessonsOf(d).map((/** @type {{ id: string }} */ x) => x.id).filter((/** @type {string} */ id) => !claims.includes(id));
  return rest.length ? [{ target: 'rules/global/zz-rest.md', skip: 'no-evidence', reason: 'covered by the case draft', decline_hint: 'rules/global/zz-rest.md', claims: rest }] : [];
};
const wDrafts = (/** @type {string} */ d, /** @type {unknown[]} */ arr) => putIn(runFiles(d).drafts, JSON.stringify(arr));

/** flow() with the run's lesson claims rescoped: A -> 'other' (a bank project), B -> 'p', C -> 'global' */
const scopeFlow = () => {
  const x = flow((/** @type {string} */ b) => put(b, 'work/other/log/2026-01-01-0900-o.md', 'x\n', 60));
  const c = (/** @type {string} */ log, /** @type {number} */ line, /** @type {string} */ scope) => ({ log, line, claim: 'claim text', label: 'lesson', scope, section: 's' });
  putIn(runFiles(x.d).extractOut(1), JSON.stringify({ [x.A]: [c(x.A, 2, 'other')], [x.B]: [c(x.B, 8, 'p')], [x.C]: [c(x.C, 8, 'global')] }));
  assert.equal(runT(x.b, 'curate', 'validate', '--run', x.id).status, 0);
  return x;
};
const skillDraft = (/** @type {string[]} */ claims) => ({ target: 'skills/other/n/SKILL.md', summary: 'skill n', quote: 'user 2026-01-01 "hello"', description: 'Use when n.', decline_hint: 'h', claims });

test('verify: a skill draft may target the scope of a claim in the draft when that project exists in the bank', () => {
  const { b, id, d, A } = scopeFlow();
  wDrafts(d, [skillDraft([`${A}:2:1`]), ...coverRest(d, [`${A}:2:1`])]);
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: a skill target under a bank-project scope held only by another draft\'s claims is refused', () => {
  const { b, id, d, A, B } = scopeFlow();
  wDrafts(d, [skillDraft([`${B}:8:1`]), ...coverRest(d, [`${B}:8:1`])]);
  assert.ok(coverRest(d, [`${B}:8:1`]).some(x => x.claims.includes(`${A}:2:1`)), 'the other-scope claim is covered by the rest draft');
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /target skills\/other\/n\/SKILL\.md not under rules\/ or skills\/<scope>\/<name>\/SKILL\.md/);
});

test('verify: success writes summary with input-drop warns, rerun ok', () => {
  const { b, id, d } = flow();
  put(b, 'unrelated.txt', 'dirty\n', 0);
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^verified drafts$/m);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: dropped unknown-project:ghost /m);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
  assert.equal(verify(b, id).status, 0);
  assert.doesNotMatch(g(b, 'diff', '--cached', '--name-only'), /unrelated/);
  writeFileSync(join(b, 'unrelated.txt'), 'dirty\n');
  assert.equal(verify(b, id).status, 0);
});

test('verify: drafts.json missing fails when lesson claims exist', () => {
  const { b, id, d } = flow();
  rmSync(runFiles(d).drafts);
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^drafts\.json missing$/m);
});

test('prep: two runs in one second get distinct run ids; runDir picks the newest run dir', () => {
  const b = prepBank();
  const r1 = run(b, 'curate', 'prep', '--project', 'p');
  for (const x of readdirSync(join(b, '.cache/curate')).filter(n => /^\d{8}-/.test(n))) putIn(join(b, '.cache/curate', x, 'status.json'), JSON.stringify({ state: 'failed', project: 'p', step: 'extract', at: Date.now() }));
  const r2 = run(b, 'curate', 'prep', '--project', 'p');
  const id1 = runId(r1.stdout), id2 = runId(r2.stdout);
  assert.notEqual(id2, id1, `run ids collide: ${id1}`);
  assert.equal(JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8')).run, id2);
});

test('verify: units.json without started fails (older run dir); malformed started too', () => {
  const { b, id, d } = flow(), f = join(d, 'units.json'), u = readJson(f);
  for (const bad of [undefined, 'x', null]) { writeFileSync(f, JSON.stringify({ ...u, started: bad })); const r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stderr, /run predates verify; rerun curate prep/); }
});

test('verify: rule target cannot use another project scope', () => {
  const { b, id, d } = flow();
  const target = 'rules/other/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /scope.*rules\/other\/my-rule\.md/);
  wDrafts(d, [{ target: 'rules/global/my-rule.md', summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  const global = verify(b, id);
  assert.equal(global.status, 0, global.stdout);
});

test('verify: checks the rule frontmatter apply will publish without blocking existing defects', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'Rule body\n');
  put(b, target, '---\nsource: https://example.com\nsource: commit 1234\ncreated: 2026-01-01\n---\nOld rule\n');
  let r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /lesson source must be external evidence/);
  put(b, target, '---\nsource: https://example.com\ncreated: 2026-01-01\n---\nOld rule\n');
  r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: rejects unsupported rule frontmatter', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), '---\npaths: [secret]\n---\nRule body\n');
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /frontmatter 'paths:' is not supported/);
});

test('verify: draft without staged file warns', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: draft rules\/p\/my-rule\.md: staged file missing$/m);
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: rule draft summary required; over 80 chars warns', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  const draft = (/** @type {Record<string, unknown>} */ o) => wDrafts(d, [{ target, quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', claims: [lid(d)], ...o }, ...coverRest(d, [lid(d)])]);
  for (const summary of ['', '  ', undefined]) {
    draft({ summary });
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/p\/my-rule\.md: summary missing/);
  }
  draft({ summary: 'x'.repeat(81) });
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^warn: draft rules\/p\/my-rule\.md: summary over 80 chars \(81\)$/m);
  draft({ summary: 'x'.repeat(80) });
  r = verify(b, id); assert.equal(r.status, 0, r.stdout); assert.doesNotMatch(r.stdout, /warn: (?!dropped unknown-project:ghost)/);
});

test('verify: skip requires valid skip value and non-empty reason; skip declined is rejected', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';

  wDrafts(d, [{ target, skip: 'invalid-reason', reason: 'x', decline_hint: 'h', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: bad skip reason 'invalid-reason'/);

  wDrafts(d, [{ target, skip: 'declined', reason: 'prior decline', decline_hint: 'h', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: bad skip reason 'declined'/);

  for (const skip of ['no-evidence', 'not-rule', 'user-ordered', 'covered']) {
    wDrafts(d, [{ target, skip, decline_hint: 'h', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, new RegExp(`draft rules/p/my-rule\\.md: skip ${skip} needs reason`));

    wDrafts(d, [{ target, skip, reason: '   ', decline_hint: 'h', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, new RegExp(`draft rules/p/my-rule\\.md: skip ${skip} needs reason`));

    wDrafts(d, [{ target, skip, reason: 'valid one-line reason', decline_hint: 'h', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
    r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  }
});

test('verify: declined_before validation and commit body has no (declined-skip)', () => {
  const { b, id, d } = flow();
  const target = 'rules/global/no-repeat.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'global'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule body\n');

  const validDb = { summary: 'earlier declined summary', src: '2026-10-01-a.md', run: '20261001-120000-p', date: '2026-10-01' };
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', declined_before: validDb, claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  let r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);

  for (const badDb of [
    null,
    'str',
    [],
    { ...validDb, summary: '' },
    { ...validDb, src: '  ' },
    { ...validDb, run: 123 },
    { summary: 's', src: 'a', run: 'r' },
  ]) {
    wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', declined_before: badDb, claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
    r = verify(b, id);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/global\/no-repeat\.md: bad declined_before/);
  }

  wDrafts(d, [{ target, skip: 'no-evidence', reason: 'no user quote or file:line in log', decline_hint: 'rules/global/x.md', claims: [lid(d)] }, ...coverRest(d, [lid(d)])]);
  assert.equal(verify(b, id).status, 0);
  const R = { ...JSON.parse(readFileSync(join(d, 'units.json'), 'utf8')), dir: d };
  const outs = outcomeLines(R, []);
  assert.ok(!outs.join('\n').includes('declined-skip'), outs.join('\n'));
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /declined-skip/);
});

test('verify: non-skip draft requires decline_hint and valid non-log evidence quote', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  /** @param {unknown[]} arr */
  const putDrafts = arr => wDrafts(d, [...arr, ...coverRest(d, [lid(d)])]);

  putDrafts([{ target, summary: 's', quote: 'user 2026-01-01 "hello"', claims: [lid(d)] }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  putDrafts([{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: '   ', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  putDrafts([{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 123, claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  putDrafts([{ target, summary: 's', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote missing/);

  putDrafts([{ target, summary: 's', quote: '  ', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote missing/);

  putDrafts([{ target, summary: 's', quote: 42, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote missing/);

  for (const badQuote of [
    'log work/p/log/2026-01-01-0100-a.md:12: user said something',
    'work/p/log/2026-01-01-0100-a.md:12',
    'work/proj/log/session.md:10',
    'log some/file.js:10',
    'just plain text quote',
  ]) {
    putDrafts([{ target, summary: 's', quote: badQuote, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote is a log line, not evidence/);
  }

  for (const goodQuote of [
    'user 2026-01-01 "hello"',
    'commit 1a2b3c4d',
    'bin/curate-verify.mjs:100',
    'src/index.ts:42',
  ]) {
    putDrafts([{ target, summary: 's', quote: goodQuote, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
    r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  }

  put(b, 'work/p/log/2026-01-01-0700-miss.md', `---\nsession: sess-m7\n---\nDone:\nnone\nFailures:\n- push went straight to main, 20 min lost (source: bin/git.mjs:42)\nLessons:\n- (user 2026-01-01 "always PR") push via PR\nFacts:\n- none\nOpen:\n- none\n`);
  putDrafts([{ target, summary: 's', quote: 'work/p/log/2026-01-01-0700-miss.md:7', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);

  put(b, 'work/p/log/archive/2026-01-01-0800-archmiss.md', `---\nsession: sess-arch\n---\nDone:\nnone\nFailures:\n- archived miss line (source: bin/foo.mjs:10)\nLessons:\n- none\nFacts:\n- none\nOpen:\n- none\n`);
  putDrafts([{ target, summary: 's', quote: 'work/p/log/archive/2026-01-01-0800-archmiss.md:7', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);

  const own = lid(d).split(':');
  putDrafts([{ target, summary: 's', quote: `work/p/log/${own[0]}:${own[1]}`, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /quote cites the claim's own log line/);

  putDrafts([{ target, summary: 's', quote: 'work/p/log/2026-01-01-0700-miss.md:9', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /cited log line has no \(source: /);

  put(b, 'work/other/docs/2026-01-01-plan.md', '# Plan\n\nstep one\nstep two\n');
  putDrafts([{ target, summary: 's', quote: 'work/other/docs/2026-01-01-plan.md:3', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  putDrafts([{ target, summary: 's', quote: 'work/other/docs/2026-01-01-plan.md:9', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /cited line out of range: work\/other\/docs\/2026-01-01-plan\.md:9/);
  putDrafts([{ target, summary: 's', quote: 'work/other/docs/missing.md:1', decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /cited line unreadable: work\/other\/docs\/missing\.md:1/);

  for (const q of [
    'work/p/docs/../log/2026-01-01-0700-miss.md:9',
    'work/p/./log/2026-01-01-0700-miss.md:9',
    'work//p/log/2026-01-01-0700-miss.md:9',
  ]) {
    putDrafts([{ target, summary: 's', quote: q, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
    r = verify(b, id); assert.equal(r.status, 1, `${q}\n${r.stdout}`);
    assert.match(r.stdout, /cited log line has no \(source: /, q);
  }
  putDrafts([{ target, summary: 's', quote: `work/p/docs/../log/${own[0]}:${own[1]}`, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /quote cites the claim's own log line/);

  const outside = join(b, '..', `verify-outside-${process.pid}.txt`);
  writeFileSync(outside, 'l1\nl2\n');
  try {
    const q = `work/../../verify-outside-${process.pid}.txt:1`;
    putDrafts([{ target, summary: 's', quote: q, decline_hint: 'rules/global/x.md', claims: [lid(d)] }]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /cited path outside the bank: work\/\.\.\/\.\.\/verify-outside-/);
  } finally {
    rmSync(outside, { force: true });
  }
});

test('verify --json: unparsable drafts.json is a drafter error line, not a crash', () => {
  const { b, id, d } = flow();
  putIn(runFiles(d).drafts, '[{"target": ');
  const r = runT(b, 'curate', 'verify', '--run', id, '--json');
  assert.equal(r.status, 1, r.stderr);
  const res = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(res.drafter.length, 1);
  assert.match(res.drafter[0], /^drafts\.json: not JSON/);
});

test('verify: draft claims invariant vs claims-lesson.json', () => {
  const { b, id, d } = flow();
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  const first = lid(d), rest = lessonsOf(d).map((/** @type {{ id: string }} */ x) => x.id).filter((/** @type {string} */ x) => x !== first);

  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h' }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: claims must be a non-empty array of strings/);

  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: claims must be a non-empty array of strings/);

  wDrafts(d, [{ target, skip: 'no-evidence', reason: 'no evidence', claims: [first] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: ['other.md:1:1'] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`claim ${first.replace(/\./g, '\\.')} not in any draft`));
  assert.match(r.stdout, /claim other\.md:1:1 not in claims-lesson\.json/);

  const t2 = 'rules/p/my-rule-2.md';
  putIn(runFiles(d).draftFile(t2), 'rule 2');
  wDrafts(d, [
    { target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [first] },
    { target: t2, summary: 's2', quote: 'user 2026-01-01 "y"', decline_hint: 'h2', claims: [first] },
  ]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`claim ${first.replace(/\./g, '\\.')} in more than one draft`));

  const lid2 = '2026-01-01-0100-a.md:5:1';
  const lessonsOrig = readFileSync(runFiles(d).claimsLesson, 'utf8');
  putIn(runFiles(d).claimsLesson, JSON.stringify([...JSON.parse(lessonsOrig), { id: lid2 }]));
  wDrafts(d, [
    { target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [first, ...rest] },
    { target, summary: 's2', quote: 'user 2026-01-01 "y"', decline_hint: 'h', claims: [lid2] },
  ]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`duplicate draft target ${target.replace(/\./g, '\\.')}`));
  const log = console.log;
  console.log = () => {};
  try { repair({ dir: d }); } finally { console.log = log; }
  const merged = JSON.parse(readFileSync(runFiles(d).drafts, 'utf8'));
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].claims, [first, ...rest, lid2]);
  assert.equal(merged[0].summary, 's');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  putIn(runFiles(d).claimsLesson, lessonsOrig);

  wDrafts(d, [
    { target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [first, ...rest] },
  ]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('lessonGroups: returns target -> ids from drafts.json and merges repeated target', () => {
  const dir = tmp('test-lesson-groups-');
  mkdirSync(dir, { recursive: true });
  putIn(runFiles(dir).drafts, JSON.stringify([
    { target: 'rules/a.md', claims: ['c1', 'c2'] },
    { target: 'rules/b.md', claims: ['c3'] },
    { target: 'rules/a.md', claims: ['c4'] },
  ]));
  const m = lessonGroups({ dir });
  assert.deepEqual(m.get('rules/a.md'), ['c1', 'c2', 'c4']);
  assert.deepEqual(m.get('rules/b.md'), ['c3']);
  assert.equal(lessonGroups({ dir: '/nonexistent-' + Date.now() }).size, 0);
  rmSync(dir, { recursive: true, force: true });
});

test('lessonGroups: reports malformed drafts.json on stderr and returns empty Map', () => {
  const dir = tmp('test-lesson-groups-malformed-');
  mkdirSync(dir, { recursive: true });
  const capture = (/** @type {() => any} */ fn) => {
    const orig = console.error;
    /** @type {string[]} */
    const lines = [];
    console.error = (...args) => lines.push(args.join(' '));
    try {
      const res = fn();
      return { res, err: lines.join('\n') };
    } finally {
      console.error = orig;
    }
  };

  const { res: rAbsent, err: errAbsent } = capture(() => lessonGroups({ dir: '/nonexistent-' + Date.now() }));
  assert.equal(rAbsent.size, 0);
  assert.equal(errAbsent, '');

  putIn(runFiles(dir).drafts, '');
  const { res: rEmpty, err: errEmpty } = capture(() => lessonGroups({ dir }));
  assert.equal(rEmpty.size, 0);
  assert.match(errEmpty, /^bank: curate: drafts\.json malformed: /);

  putIn(runFiles(dir).drafts, '[{"target": "a"');
  const { res: rTrunc, err: errTrunc } = capture(() => lessonGroups({ dir }));
  assert.equal(rTrunc.size, 0);
  assert.match(errTrunc, /^bank: curate: drafts\.json malformed: /);

  putIn(runFiles(dir).drafts, '{}');
  const { res: rObj, err: errObj } = capture(() => lessonGroups({ dir }));
  assert.equal(rObj.size, 0);
  assert.equal(errObj, 'bank: curate: drafts.json malformed: not a JSON array');

  rmSync(dir, { recursive: true, force: true });
});

test('appendTodo: existing line is not appended twice', () => {
  const c = appendTodo('# X\nTodo:\n', '- [ ] a (src: l.md)');
  assert.equal(appendTodo(c, '- [ ] a (src: l.md)'), c);
});
