import { test } from 'node:test';
import { readJson } from './curate-lib.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { put, g, runT as run, mkbank, KN, rep, dedupFact, inHead, verify, commitC, flow, todos } from './testkit.mjs';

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

test('commit: todo target created by stage then moved away (backlog done) before commit: skipped, exit 0', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(todos(b, id, d).status, 0); assert.equal(verify(b, id).status, 0);
  const old = join(b, 'work/p/backlog/item-x.md'); assert.ok(existsSync(old));
  mkdirSync(join(b, 'work/p/backlog/done'), { recursive: true }); renameSync(old, join(b, 'work/p/backlog/done/item-x.md'));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md')); assert.ok(!inHead(b).includes('work/p/backlog/item-x.md'));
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
  const { b, id, A, B } = ready();
  writeFileSync(join(b, LF(A)), readFileSync(join(b, LF(A)), 'utf8') + 'edited\n');
  let r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /unit file edited during run: work\/p\/log\/2026-01-01-0100-a\.md/);
  const y = ready(); assert.equal(verify(y.b, y.id).status, 0);
  writeFileSync(join(y.b, LF(y.B)), readFileSync(join(y.b, LF(y.B)), 'utf8') + 'edited\n');
  r = commitC(y.b, y.id); assert.equal(r.status, 1); assert.match(r.stderr, /unit file edited during run/); assert.equal(g(y.b, 'status', '--porcelain').includes('curated'), false);
  const z = ready(); assert.equal(verify(z.b, z.id).status, 0); assert.equal(commitC(z.b, z.id).status, 0); // commit adds curated: and still passes
});

test('commit: non-ASCII file names (session-written and writer-reported) commit; git would C-quote them', () => {
  const { b, id, d } = flow(b => put(b, 'knowledge/p/ghi-chú.md', KN(), 0));
  put(b, 'knowledge/p/ghi-chú-hai.md', KN(), 0); dedupFact(d, [{ target: 'p/ghi-chú-hai', claims: JSON.parse(readFileSync(join(d, 'dedup-in-fact.json'), 'utf8')).map(x => x.id) }]); rep(d, 'w1', { target: 'p/ghi-chú-hai' });
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ch = g(b, '-c', 'core.quotePath=false', 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of ['knowledge/p/ghi-chú.md', 'knowledge/p/ghi-chú-hai.md']) assert.ok(ch.includes(f), f);
  assert.equal(g(b, 'status', '--porcelain', '-z', '--', 'knowledge', 'rules'), '');
});

test('verify/commit: todo target dirty before prep (session edit) gets the todo appended and the whole file committed', () => {
  const { b, id, d } = flow(b => {
    put(b, 'work/p/backlog/item-x.md', '---\nstatus: open\n---\nsession note\n', 0); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'item');
    put(b, 'work/p/backlog/item-x.md', '---\nstatus: open\n---\nsession note\nsession edit\n', 0);
  });
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const t = todos(b, id, d, { target: 'item-x' }); assert.equal(t.status, 0, t.stdout + t.stderr);
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const item = readFileSync(join(b, 'work/p/backlog/item-x.md'), 'utf8');
  assert.match(item, /session edit/); assert.equal((item.match(/- \[ \] do the thing/g) || []).length, 2);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('work/p/backlog/item-x.md'));
  assert.equal(g(b, 'status', '--porcelain', '--', 'work/p/backlog'), '');
});

test('commit: parallel edit of a todo-target backlog item after stage does not fail #12; committed whole (D1)', () => {
  const { b, id, d } = ready();
  assert.equal(todos(b, id, d).status, 0); assert.equal(verify(b, id).status, 0);
  const f = join(b, 'work/p/backlog/item-x.md'); writeFileSync(f, readFileSync(f, 'utf8') + '- [x] parallel claim edit\n');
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

const commitRule = (b, rel) => { put(b, rel, RULE, 0); g(b, 'add', rel); g(b, 'commit', '-q', '-m', `add ${rel}`); };

const files = (b) => g(b, 'show', '--name-only', '--no-renames', '--format=', 'HEAD').trim().split('\n'); // no rename pairing: PROMOTE looks like a rename

const decide = (d, rules) => {
  writeFileSync(join(d, 'drafts.json'), JSON.stringify(rules.map(([target]) => ({ target, src: '2026-01-01-0100-a.md' }))));
  writeFileSync(join(d, 'apply.json'), JSON.stringify(rules.map(([target, outcome]) => ({ target, outcome: outcome === 'approved' ? 'written' : 'declined' }))));
};

test('commit D3: declined rule written by the session (dirty at prep, untouched by the run) is committed', () => {
  const { b, id, d } = flow(b => put(b, 'rules/p/no.md', RULE, 0));
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  decide(d, [['rules/p/no.md', 'declined']]);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('rules/p/no.md')); assert.match(g(b, 'log', '-1', '--format=%b'), /^rules rules\/p\/no\.md: declined/m);
});

test('commit D3: approved path outside rules/ or with .. halts, nothing committed', () => {
  for (const bad of ['../x.md', 'knowledge/global/x.md']) {
    const { b, id, d } = flow(b => put(b, 'knowledge/global/x.md', KN(), 0));
    put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
    assert.equal(verify(b, id).status, 0);
    decide(d, [[bad, 'approved']]);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved rule path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(join(d, 'committed.txt')), false);
  }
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
  writeFileSync(join(d, 'apply.json'), JSON.stringify([
    { target: t1, outcome: 'written' },
    { target: t2, outcome: 'moved' },
    { target: t3, outcome: 'declined' },
  ]));
  put(b, t1, RULE, 0);
  put(b, t2, RULE, 0);

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^rules rules\/p\/written\.md: approved \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.match(body, /^rules rules\/p\/moved\.md: approved \(src: 2026-01-01-0200-b\.md\)$/m);
  assert.match(body, /^rules rules\/p\/declined\.md: declined \(src: 2026-01-01-0300-stub-cccc3333\.md\)$/m);
  assert.match(g(b, 'log', '-1', '--format=%s'), /2 rules/);
});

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

test('commit: no apply.json needed when all skipped', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);

  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'rules/p/r1.md', skip: 'no-evidence' },
    { target: 'rules/p/r2.md', skip: 'user-ordered' },
  ]));

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('commit: dropped:<reason> lines kept', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /-> dropped:in-repo/);
});

test('commit: rule src derived from dedup-lesson.json claims', () => {
  const { b, id, d, A } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);

  const t1 = 'rules/p/derived.md';
  writeFileSync(join(d, 'dedup-lesson.json'), JSON.stringify([
    { target: t1, claims: [`${A}:14:1`, 'other.md:20:2'] },
  ]));
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: t1, summary: 'some summary', quote: 'quote 1' },
  ]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify([
    { target: t1, outcome: 'written' },
  ]));
  put(b, t1, RULE, 0);

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, new RegExp(`^rules ${t1.replace(/\//g, '\\/')}: approved \\(src: ${A.replace(/\./g, '\\.')}\\)$`, 'm'));
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> .*rules:derived\\.md\\(approved\\)`, 'm'));
});


