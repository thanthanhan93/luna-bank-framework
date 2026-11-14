import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { put, g, runT as run, mkbank, KN, rep, inHead, verify, commitC, flow } from '../../testkit.mjs';
import { skipDecisions } from './commit.mjs';
import { archivePrivName } from './archive.mjs';
import { recordDecisions } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';

const RULE = '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n';

test('commit: AD note (staged then deleted, never in HEAD) is skipped; run paths still commit', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  put(b, 'knowledge/p/ad.md', KN(), 0); g(b, 'add', 'knowledge/p/ad.md'); rmSync(join(b, 'knowledge/p/ad.md'));
  assert.match(g(b, 'status', '--porcelain'), /^AD knowledge\/p\/ad\.md$/m);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md')); assert.ok(!inHead(b).includes('knowledge/p/ad.md'));
});

test('curate restore: removed; unknown sub prints usage, exits 2', () => {
  const r = run(mkbank(), 'curate', 'restore', 'HEAD'); assert.equal(r.status, 2); assert.match(r.stderr, /usage: bank.mjs curate prep/);
});

const ready = () => { const x = flow(); put(x.b, 'knowledge/p/note-one.md', KN(), 0); rep(x.d, 'w1', {}); return x; };

const LF = f => `work/p/log/${f}`;

test('unit log deleted during the run: verify and commit exit 1, nothing staged/committed', () => {
  const { b, id, A } = ready();
  rmSync(join(b, LF(A))); g(b, 'add', '-A', LF(A)); g(b, 'reset', '-q');
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, new RegExp(`unit file missing: ${LF(A).replace(/\./g, '\\.')}`)); assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
  const y = ready(); assert.equal(verify(y.b, y.id).status, 0);
  rmSync(join(y.b, LF(y.B))); const head = g(y.b, 'rev-parse', 'HEAD');
  r = commitC(y.b, y.id); assert.equal(r.status, 1); assert.match(r.stderr, /unit file missing/); assert.equal(g(y.b, 'rev-parse', 'HEAD'), head);
});

test('unit log edited during the run: verify and commit exit 1; curated: line itself is ignored', () => {
  const { b, id, A } = ready();
  writeFileSync(join(b, LF(A)), readFileSync(join(b, LF(A)), 'utf8') + 'edited\n');
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /unit file edited during run: work\/p\/log\/2026-01-01-0100-a\.md/);
  const y = ready(); assert.equal(verify(y.b, y.id).status, 0);
  writeFileSync(join(y.b, LF(y.B)), readFileSync(join(y.b, LF(y.B)), 'utf8') + 'edited\n');
  r = commitC(y.b, y.id); assert.equal(r.status, 1); assert.match(r.stderr, /unit file edited during run/); assert.equal(g(y.b, 'status', '--porcelain').includes('curated'), false);
  const z = ready(); assert.equal(verify(z.b, z.id).status, 0); assert.equal(commitC(z.b, z.id).status, 0); // commit adds curated: and still passes
});

test('commit: non-ASCII file names (session-written and writer-reported) commit; git would C-quote them', () => {
  const { b, id, d } = flow(b => put(b, 'knowledge/p/ghi-chú.md', KN(), 0));
  put(b, 'knowledge/p/ghi-chú-hai.md', KN(), 0); rep(d, 'w1', { target: 'p/ghi-chú-hai' });
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ch = g(b, '-c', 'core.quotePath=false', 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of ['knowledge/p/ghi-chú.md', 'knowledge/p/ghi-chú-hai.md']) assert.ok(ch.includes(f), f);
  assert.equal(g(b, 'status', '--porcelain', '-z', '--', 'knowledge', 'rules'), '');
});

test('commit: parallel edit of a todo-target backlog item after stage does not fail #12; committed whole (D1)', () => {
  const { b, id } = ready();
  assert.equal(verify(b, id).status, 0);
  const f = join(b, 'work/p/backlog/item-x.md');
  mkdirSync(join(b, 'work/p/backlog'), { recursive: true });
  writeFileSync(f, '# Item X\n- [ ] do the thing\n');
  g(b, 'add', 'work/p/backlog/item-x.md');
  writeFileSync(f, readFileSync(f, 'utf8') + '- [x] parallel claim edit\n');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const t = g(b, 'show', 'HEAD:work/p/backlog/item-x.md'); assert.match(t, /- \[ \] do the thing/); assert.match(t, /parallel claim edit/);
  assert.equal(g(b, 'status', '--porcelain', '--', 'work/p/backlog'), '');
});

test('verify/commit: writer updating a note a session wrote before prep is no false receipt and is committed', () => {
  const { b, id, d } = flow(b => put(b, 'knowledge/p/note-one.md', KN('session version'), 0));
  put(b, 'knowledge/p/note-one.md', KN('writer version'), 0); rep(d, 'w1', { status: 'updated' });
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md'));
  assert.match(g(b, 'show', 'HEAD:knowledge/p/note-one.md'), /writer version/);
});

test('commit: session-written file with bad frontmatter (no run writer) is a warning and is committed', () => {
  const { b, id } = ready();
  assert.equal(verify(b, id).status, 0);
  put(b, 'knowledge/p/bad.md', 'no frontmatter\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn: knowledge\/p\/bad\.md: missing frontmatter$/m); assert.ok(inHead(b).includes('knowledge/p/bad.md'));
});


test('commit: body from writer manifest and apply.json; no todo or dedup artifacts', () => {
  const { b, id, d, A } = flow();
  // a second fact claim so a skip entry can hold its own claim id
  const batch = JSON.parse(readFileSync(join(d, 'batch-1.json'), 'utf8'));
  batch[A].push({ log: A, line: 4, claim: 'fact two', label: 'fact', scope: 'p', section: 's', keep: true });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify(batch));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ids = JSON.parse(readFileSync(join(d, 'claims-fact.json'), 'utf8')).map(x => x.id);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', { claims: [ids[0]] });
  rep(d, 'w2', { target: 'p/skipped', status: 'skip', reason: 'thin', summary: 'thin note', claims: [ids[1]] });
  assert.equal(verify(b, id).status, 0);
  put(b, 'rules/p/ok.md', RULE, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/ok.md', src: A }]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: [
      { target: 'rules/p/ok.md', kind: 'rule', status: 'new' },
      { target: 'p/note-one', kind: 'note', status: 'new' },
    ],
    declined: [{ target: 'rules/p/no.md', reason: 'user declined' }],
    vetoed: [{ target: 'p/skipped', status: 'new' }],
  }));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(g(b, 'log', '-1', '--format=%s'), /^curate: p: 1 knowledge, 1 rules, 5 logs$/m);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^new note-one: adds note one \(src: /m);
  assert.match(body, /^skip thin: 1$/m);
  assert.match(body, /^applied: 1 rules \(new: 1\)$/m);
  assert.match(body, /^applied: 1 notes \(new: 1\)$/m);
  assert.match(body, /^declined rules\/p\/no\.md: user declined$/m);
  assert.match(body, /^vetoed p\/skipped: new$/m);
  assert.doesNotMatch(body, /^todo /m);
  assert.doesNotMatch(body, /todo-closed/);
  assert.doesNotMatch(body, /dedup/);
});

test('commit: apply.json absent -> rule-decision sections omitted', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] }]));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /^applied:/m); assert.doesNotMatch(body, /^declined /m); assert.doesNotMatch(body, /^vetoed /m);
});

const decide = (d, rules) => {
  writeFileSync(join(d, 'drafts.json'), JSON.stringify(rules.map(([target]) => ({ target, src: '2026-01-01-0100-a.md' }))));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: rules.filter(([, o]) => o === 'approved').map(([target]) => ({ target, kind: 'rule', status: 'new' })),
    declined: rules.filter(([, o]) => o === 'declined').map(([target]) => ({ target, reason: 'user declined' })),
    vetoed: [],
  }));
};

test('commit D3: declined rule written by the session (dirty at prep, untouched by the run) is committed', () => {
  const { b, id, d } = flow(b => put(b, 'rules/p/no.md', RULE, 0));
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  decide(d, [['rules/p/no.md', 'declined']]);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('rules/p/no.md')); assert.match(g(b, 'log', '-1', '--format=%b'), /^declined rules\/p\/no\.md: user declined$/m);
});

test('commit D3: approved path outside rules/ or with .. halts, nothing committed', () => {
  for (const bad of ['../x.md', 'knowledge/global/x.md']) {
    const { b, id, d } = flow(b => put(b, 'knowledge/global/x.md', KN(), 0));
    put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
    assert.equal(verify(b, id).status, 0);
    decide(d, [[bad, 'approved']]);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(join(d, 'committed.txt')), false);
  }
});

test('commit: approved skill path accepted; agent-skills and traversal refused', () => {
  const SKILL_TARGET = 'skills/global/x/SKILL.md';
  const ok = flow(b => put(b, SKILL_TARGET, '---\nname: x\ndescription: d\nsource: s\ncreated: 2026-01-01\n---\nbody\n', 0));
  put(ok.b, 'knowledge/p/note-one.md', KN(), 0); rep(ok.d, 'w1', {});
  assert.equal(verify(ok.b, ok.id).status, 0);
  decide(ok.d, [[SKILL_TARGET, 'approved']]);
  const r0 = commitC(ok.b, ok.id); assert.equal(r0.status, 0, r0.stdout + r0.stderr);
  for (const bad of ['agent-skills/x/SKILL.md', 'skills/global/../x/SKILL.md']) {
    const { b, id, d } = flow(b => put(b, 'knowledge/global/x.md', KN(), 0));
    put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
    assert.equal(verify(b, id).status, 0);
    decide(d, [[bad, 'approved']]);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(join(d, 'committed.txt')), false);
  }
});

const skillRun = (applied) => {
  const x = flow(); const { b, d } = x;
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, x.id).status, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify(applied.map(([target]) => ({ target, src: '2026-01-01-0100-a.md' }))));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({ applied: applied.map(([target, kind, status]) => ({ target, kind, status })), declined: [], vetoed: [] }));
  for (const [t, k] of applied) put(b, t, k === 'skill' ? '---\nname: x\ndescription: d\nsource: s\ncreated: 2026-01-01\n---\nbody\n' : RULE, 0);
  const r = commitC(b, x.id); assert.equal(r.status, 0, r.stdout + r.stderr);
  return { b, subject: g(b, 'log', '-1', '--format=%s').trim(), body: g(b, 'log', '-1', '--format=%b') };
};

test('commit: applied skill -> applied line, skills:<name>(approved) outcome, head counts skills', () => {
  const { subject, body } = skillRun([['skills/global/x/SKILL.md', 'skill', 'new']]);
  assert.match(subject, /^curate: p: 0 knowledge, 0 rules, 1 skills, 5 logs$/);
  assert.match(body, /^applied: skills\/global\/x\/SKILL\.md \(new\)$/m);
  assert.match(body, /^- 2026-01-01-0100-a\.md -> .*skills:x\(approved\)/m);
});

test('commit: applied skill edit -> applied line says edit', () => {
  const { body } = skillRun([['skills/global/x/SKILL.md', 'skill', 'updated']]);
  assert.match(body, /^applied: skills\/global\/x\/SKILL\.md \(edit\)$/m);
});

test('commit: one rule and one skill -> head 1 rules, 1 skills', () => {
  const { subject, body } = skillRun([['rules/p/ok.md', 'rule', 'new'], ['skills/global/x/SKILL.md', 'skill', 'new']]);
  assert.match(subject, /^curate: p: 0 knowledge, 1 rules, 1 skills, 5 logs$/);
  assert.match(body, /^applied: 1 rules \(new: 1\)$/m);
});

test('commit: rules only -> head unchanged, no skills count', () => {
  const { subject } = skillRun([['rules/p/ok.md', 'rule', 'new']]);
  assert.equal(subject, 'curate: p: 0 knowledge, 1 rules, 5 logs');
});

test('commit: drafter skip on a project skill target is a ledger row layer skill', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const ids = JSON.parse(readFileSync(join(d, 'claims-lesson.json'), 'utf8')).map(x => x.id);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'skills/p/x/SKILL.md', skip: 'not-rule', reason: 'not a rule', decline_hint: 'h', claims: ids },
  ]));
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const w = rows.find(x => x.target === 'skills/p/x/SKILL.md');
  assert.equal(w.layer, 'skill'); assert.equal(w.kind, 'skip'); assert.equal(w.skip, 'not-rule');
});

test('commit: outcomes from apply.json', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);

  const t1 = 'rules/p/written.md';
  const t2 = 'rules/p/moved.md';
  const t3 = 'rules/p/declined.md';
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: t1, quote: 'quote 1', src: '2026-01-01-0100-a.md' },
    { target: t2, quote: 'quote 2', src: '2026-01-01-0200-b.md' },
    { target: t3, quote: 'quote 3', src: '2026-01-01-0300-stub-cccc3333.md' },
  ]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: [
      { target: t1, kind: 'rule', status: 'new' },
      { target: t2, kind: 'rule', status: 'updated' },
    ],
    declined: [{ target: t3, reason: 'no evidence' }],
    vetoed: [],
  }));
  put(b, t1, RULE, 0);
  put(b, t2, RULE, 0);

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^applied: 2 rules \(new: 1, updated: 1\)$/m);
  assert.match(body, /^declined rules\/p\/declined\.md: no evidence$/m);
  assert.match(body, /^- 2026-01-01-0100-a\.md -> .*rules:written\.md\(approved\)/m);
  assert.match(body, /^- 2026-01-01-0200-b\.md -> .*rules:moved\.md\(approved\)/m);
  assert.match(g(b, 'log', '-1', '--format=%s'), /2 rules/);
});

for (const stage of ['afterPriv', 'afterLink']) {
  test(`commit: retry after ${stage} crash with older same-name file in archive succeeds`, () => {
    const { b, id, A } = ready();
    assert.equal(verify(b, id).status, 0);
    const logDir = join(b, 'work/p/log'), arch = join(logDir, 'archive');
    mkdirSync(arch, { recursive: true });
    writeFileSync(join(arch, A), 'older run, same name, different bytes\n');
    const priv = join(arch, archivePrivName(id, A));
    renameSync(join(logDir, A), priv);
    if (stage === 'afterLink') linkSync(priv, join(arch, A.replace(/\.md$/, '-1.md')));
    const r = commitC(b, id);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readFileSync(join(arch, A), 'utf8'), 'older run, same name, different bytes\n');
  });
}

test('commit: missing apply.json exit 1 when a draft is non-skip', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);

  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'rules/p/r1.md', quote: 'q1' },
  ]));

  const r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^bank: curate commit: missing apply\.json; run curate apply first$/m);
});

test('commit: staged run with no drafts requires apply', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const units = JSON.parse(readFileSync(join(d, 'units.json'), 'utf8'));
  units.staged = true;
  writeFileSync(join(d, 'units.json'), JSON.stringify(units));
  writeFileSync(join(d, 'drafts.json'), '[]');
  const r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /missing apply\.json/);
});

test('commit: refuses an undecided draft after partial apply', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/r1.md', quote: 'q1' }]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({ applied: [], declined: [], vetoed: [] }));
  const r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /undecided draft/);
});

test('commit: no apply.json needed when all skipped', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);

  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] },
    { target: 'rules/p/r2.md', skip: 'user-ordered', reason: 'user ordered', claims: [] },
  ]));

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('commit: vetoed new note absent from body lines and head knowledge count', () => {
  const { b, id, d, A } = flow();
  // a second fact claim so the vetoed note can hold its own claim id
  const batch = JSON.parse(readFileSync(join(d, 'batch-1.json'), 'utf8'));
  batch[A].push({ log: A, line: 4, claim: 'fact two', label: 'fact', scope: 'p', section: 's', keep: true });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify(batch));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ids = JSON.parse(readFileSync(join(d, 'claims-fact.json'), 'utf8')).map(x => x.id);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', { claims: [ids[0]] });
  put(b, 'knowledge/p/note-two.md', KN(), 0); rep(d, 'w2', { target: 'p/note-two', summary: 'adds note two', claims: [ids[1]] });
  assert.equal(verify(b, id).status, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/sk.md', skip: 'no-evidence', reason: 'thin', claims: [] }]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: [{ target: 'p/note-one', kind: 'note', status: 'new' }],
    declined: [],
    vetoed: [{ target: 'p/note-two', status: 'new' }],
  }));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(g(b, 'log', '-1', '--format=%s'), /^curate: p: 1 knowledge, 0 rules, 3 logs$/m);
  assert.equal(existsSync(join(b, 'work/p/log', A)), true);
  assert.equal(existsSync(join(b, 'work/p/log', '2026-01-01-0101-stub-aaaa1111.md')), true);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^new note-one: adds note one \(src: /m);
  assert.doesNotMatch(body, /^new note-two:/m);
  assert.match(body, /^vetoed p\/note-two: new$/m);
});

test('commit: drops are not in the body (body from manifest + apply.json only)', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /dropped:/);
  assert.match(body, /^- 2026-01-01-0200-b\.md -> none$/m);
});

test('commit: rule src derived from drafts.json claims', () => {
  const { b, id, d, A } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);

  const t1 = 'rules/p/derived.md';
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: t1, summary: 'some summary', quote: 'quote 1', claims: [`${A}:14:1`, 'other.md:20:2'] },
  ]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: [{ target: t1, kind: 'rule', status: 'new' }],
    declined: [],
    vetoed: [],
  }));
  put(b, t1, RULE, 0);

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^applied: 1 rules \(new: 1\)$/m);
  assert.match(body, new RegExp(`- ${A.replace(/\./g, '\\.')} -> .*rules:derived\\.md\\(approved\\)`, 'm'));
});



test('commit: writer skip lands in curate/decisions.jsonl and in the commit', () => {
  const { b, id, d, A } = flow();
  rep(d, 'w1', { status: 'skip', reason: 'dup-note', summary: 'dup note', note: 'covered by knowledge/p/x.md', claims: [`${A}:2:1`] });
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('curate/decisions.jsonl'), 'ledger committed');
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const w = rows.find(x => x.target === 'knowledge/p/note-one.md');
  assert.equal(w.layer, 'note');
  assert.equal(w.skip, 'dup-note');
  assert.equal(w.kind, 'skip');
  assert.equal(w.reason, 'covered by knowledge/p/x.md');
  assert.equal(w.run, id);
  assert.equal(w.src, A);
});

test('commit: drafter skip with no apply.json is recorded', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const ids = JSON.parse(readFileSync(join(d, 'claims-lesson.json'), 'utf8')).map(x => x.id);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', decline_hint: 'h', claims: ids },
  ]));
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const w = rows.find(x => x.target === 'rules/p/r1.md');
  assert.equal(w.layer, 'rule');
  assert.equal(w.kind, 'skip');
  assert.equal(w.skip, 'no-evidence');
});

test('commit: drafter covered skip is recorded', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const ids = JSON.parse(readFileSync(join(d, 'claims-lesson.json'), 'utf8')).map(x => x.id);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'rules/p/r1.md', skip: 'covered', reason: 'covered by rules/p/other.md', decline_hint: 'h', claims: ids },
  ]));
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const w = rows.find(x => x.target === 'rules/p/r1.md');
  assert.equal(w.layer, 'rule');
  assert.equal(w.kind, 'skip');
  assert.equal(w.skip, 'covered');
});

test('commit: rerun after a failed sync does not duplicate ledger lines', () => {
  const { b } = flow();
  const drafts = [{ target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] }];
  const sk = skipDecisions({ run: 'r1' }, drafts, [], new Map());
  recordDecisions(sk, b);
  recordDecisions(sk, b); // the rerun after a failed sync
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').filter(Boolean);
  assert.equal(rows.length, 1);
});

test('commit: a skip repeated in a later run merges (run/date updated, one line)', () => {
  const { b } = flow();
  const drafts = [{ target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] }];
  recordDecisions(skipDecisions({ run: 'r1' }, drafts, [], new Map()), b);
  recordDecisions(skipDecisions({ run: 'r2' }, drafts, [], new Map()), b);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].run, 'r2');
  assert.equal(rows[0].date, today());
});

test('commit: non-skip drafts and written notes add no ledger lines', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/ok.md', src: '2026-01-01-0100-a.md' }]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({ applied: [{ target: 'rules/p/ok.md', kind: 'rule', status: 'new' }], declined: [], vetoed: [] }));
  put(b, 'rules/p/ok.md', RULE, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')), 'no ledger file');
});

test('commit: an invalid skip decision exits 1 naming the ledger problem, nothing written', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/r1.md', skip: 'no-evidence' }]));
  const r = commitC(b, id);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bank: curate commit: ledger: decision rules\/p\/r1\.md: claims must be an array of non-empty strings/);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')), 'no ledger file');
});

test('skipDecisions: pure mapping', () => {
  const R = { run: 'r1' }, lg = new Map();
  const drafts = [{ target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', summary: '', claims: ['c1'], decline_hint: 'h' }];
  const reports = [{ target: 'p/n-one', status: 'skip', reason: 'thin', note: 'covered elsewhere', summary: 'sn', claims: ['L:1:1'] }];
  assert.deepEqual(skipDecisions(R, drafts, reports, lg), [
    { layer: 'rule', target: 'rules/p/r1.md', skip: 'no-evidence', kind: 'skip', reason: 'no evidence', summary: '', claims: ['c1'], src: '?', run: 'r1', date: today() },
    { layer: 'note', target: 'knowledge/p/n-one.md', skip: 'thin', kind: 'skip', reason: 'covered elsewhere', summary: 'sn', claims: ['L:1:1'], src: 'L', run: 'r1', date: today() },
  ]);
  assert.equal(skipDecisions(R, [{ target: 'skills/global/x/SKILL.md', skip: 'not-rule', reason: 'r', claims: ['c1'] }], [], lg)[0].layer, 'skill');
  assert.deepEqual(skipDecisions(R, [{ target: 'rules/p/x.md', src: 'a.md' }], [{ target: 'p/y', status: 'new' }], lg), []);
});

test('commit: prints the check output: a rules size warn and a frontmatter error', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'rules/global/long.md', RULE + 'x'.repeat(10001), 0);
  put(b, 'rules/global/plain.md', 'just text\n', 0);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warn: rules\/global: \d+ chars, warn at 10000/);
  assert.match(r.stdout, /warn: rules\/global\/plain\.md: rule needs frontmatter/);
});

test('commit gate: retry after archive crash afterPriv succeeds and archives', () => {
  const { b, id, d, A } = ready();
  assert.equal(verify(b, id).status, 0);
  const logDir = join(b, 'work/p/log'), archDir = join(logDir, 'archive');
  mkdirSync(archDir, { recursive: true });
  const priv = join(archDir, archivePrivName(id, A));
  renameSync(join(logDir, A), priv);
  assert.equal(existsSync(join(d, 'archived.json')), false);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(priv), false, 'private moving file unlinked');
  assert.equal(existsSync(join(archDir, A)), true, 'file archived');
  assert.equal(existsSync(join(logDir, A)), false, 'source log moved');
});

test('commit gate: retry after archive crash afterLink succeeds and archives', () => {
  const { b, id, d, A } = ready();
  assert.equal(verify(b, id).status, 0);
  const logDir = join(b, 'work/p/log'), archDir = join(logDir, 'archive');
  mkdirSync(archDir, { recursive: true });
  const priv = join(archDir, archivePrivName(id, A));
  renameSync(join(logDir, A), priv);
  linkSync(priv, join(archDir, A));
  assert.equal(existsSync(join(d, 'archived.json')), false);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(priv), false, 'private moving file unlinked');
  assert.equal(existsSync(join(archDir, A)), true, 'file archived');
  assert.equal(existsSync(join(logDir, A)), false, 'source log moved');
});

test('commit gate: rejects private moving file from a different run as missing', () => {
  const { b, id, A } = ready();
  assert.equal(verify(b, id).status, 0);
  const logDir = join(b, 'work/p/log'), archDir = join(logDir, 'archive');
  mkdirSync(archDir, { recursive: true });
  const otherPriv = join(archDir, archivePrivName('other-run', A));
  renameSync(join(logDir, A), otherPriv);
  const r = commitC(b, id);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unit file missing/);
});
