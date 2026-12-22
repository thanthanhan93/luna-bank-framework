import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { tmp, copyTree, put, g, runT as run, KN, rep, inHead, verify, commitC, flow, putIn, SCRIPT } from '../../testkit.mjs';
import { skipDecisions } from './commit.mjs';
import { recordDecisions } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';
import { cfgDefault } from '../../infra/config.mjs';
const RULES_WARN = cfgDefault('context.rules_warn_chars');
import { runFiles } from '../../entity/run.mjs';

const RULE = '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n';
const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', C = '2026-01-01-0300-c.md';

/** @type {ReturnType<typeof flow> | null} */
let verifiedTmpl = null;
function verifiedFlow() {
  if (!verifiedTmpl) {
    const x = flow();
    put(x.b, 'knowledge/p/note-one.md', KN(), 0);
    rep(x.d, 'w1', {});
    assert.equal(verify(x.b, x.id).status, 0);
    verifiedTmpl = x;
  }
  const b = tmp();
  copyTree(verifiedTmpl.b, b);
  return { b, id: verifiedTmpl.id, d: join(b, '.cache/curate', verifiedTmpl.id), A, B, C };
}

/** @type {ReturnType<typeof flow> | null} */
let globalXVerifiedTmpl = null;
function globalXVerifiedFlow() {
  if (!globalXVerifiedTmpl) {
    const x = flow((/** @type {string} */ b) => put(b, 'knowledge/global/x.md', KN(), 0));
    put(x.b, 'knowledge/p/note-one.md', KN(), 0);
    rep(x.d, 'w1', {});
    assert.equal(verify(x.b, x.id).status, 0);
    globalXVerifiedTmpl = x;
  }
  const b = tmp();
  copyTree(globalXVerifiedTmpl.b, b);
  return { b, id: globalXVerifiedTmpl.id, d: join(b, '.cache/curate', globalXVerifiedTmpl.id), A, B, C };
}

/** @param {string} b */
const headCommit = b => {
  const [subject, body = ''] = g(b, 'log', '-1', '--format=%s%x00%b').split('\0');
  return { subject: subject.trim(), body };
};

/**
 * A TCP server that accepts connections and never answers: the remote a network git step hangs on.
 * @returns {Promise<{ port: number, close: () => void }>}
 */
const hungServer = () => new Promise(resolve => {
  /** @type {import('node:net').Socket[]} */
  const socks = [];
  const srv = createServer(s => { socks.push(s); s.on('error', () => {}); });
  srv.listen(0, '127.0.0.1', () => resolve({
    port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port,
    close: () => { for (const s of socks) s.destroy(); srv.close(); },
  }));
});

test('commit: hung remote sync ends with a not-pushed line; next sync to a working remote pushes the commit', async () => {
  const { b, id } = verifiedFlow();
  const { port, close } = await hungServer();
  try {
    g(b, 'remote', 'add', 'origin', `http://127.0.0.1:${port}/bank.git`);
    const ap = runFiles(join(b, '.cache/curate', id)).apply;
    if (!existsSync(ap)) {
      const mf = runFiles(join(b, '.cache/curate', id)).manifest;
      /** @type {{ status: string, target: string }[]} */
      const notes = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')) : [];
      putIn(ap, JSON.stringify({ applied: notes.filter(e => e.status !== 'skip').map(e => ({ target: e.target, kind: 'note', status: e.status })), declined: [], vetoed: [] }));
    }
    const r = spawnSync(process.execPath, [SCRIPT, 'curate', 'commit', '--run', id], {
      cwd: tmp(),
      env: { ...process.env, MEMORY_BANK: b, BANK_GIT_NETWORK_TIMEOUT_MS: '2000' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(r.status, 0, `signal ${r.signal}: ${r.stdout} ${r.stderr}`);
    assert.match(r.stderr, /not pushed: fetch timed out after 2s/);
    assert.match(g(b, 'log', '-1', '--format=%B').trim(), new RegExp(`run: ${id}`));
  } finally { close(); }
  const remote = join(tmp(), 'pushafter.git');
  mkdirSync(remote);
  const branch = g(b, 'symbolic-ref', '--short', 'HEAD').trim();
  g(remote, 'init', '--bare', '-q', '-b', branch);
  g(b, 'remote', 'set-url', 'origin', remote);
  const r2 = run(b, 'sync');
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(g(remote, 'rev-parse', 'HEAD').trim(), g(b, 'rev-parse', 'HEAD').trim());
});

test('commit: AD note (staged then deleted, never in HEAD) is skipped; run paths still commit', () => {
  const { b, id } = verifiedFlow();
  put(b, 'knowledge/p/ad.md', KN(), 0); g(b, 'add', 'knowledge/p/ad.md'); rmSync(join(b, 'knowledge/p/ad.md'));
  assert.match(g(b, 'status', '--porcelain'), /^AD knowledge\/p\/ad\.md$/m);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const head = inHead(b);
  assert.ok(head.includes('knowledge/p/note-one.md')); assert.ok(!head.includes('knowledge/p/ad.md'));
});

test('curate restore: removed; unknown sub prints usage, exits 2', () => {
  const r = run(tmp(), 'curate', 'restore', 'HEAD'); assert.equal(r.status, 2); assert.match(r.stderr, /usage: bank curate <subcommand>/);
});

const ready = () => { const x = flow(); put(x.b, 'knowledge/p/note-one.md', KN(), 0); rep(x.d, 'w1', {}); return x; };

/** @param {string} f */
const LF = f => `work/p/log/${f}`;

test('unit log deleted or edited during the run: verify and commit still pass, the edited log is archived', () => {
  const x = ready();
  rmSync(join(x.b, LF(x.A)));
  assert.equal(verify(x.b, x.id).status, 0);
  const rc = commitC(x.b, x.id); assert.equal(rc.status, 0, rc.stdout + rc.stderr);
  const y = ready();
  writeFileSync(join(y.b, LF(y.A)), readFileSync(join(y.b, LF(y.A)), 'utf8') + 'edited\n');
  assert.equal(verify(y.b, y.id).status, 0);
  const r = commitC(y.b, y.id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(y.b, 'work/p/log/archive', y.A)), 'edited log is archived with its outcome applied');
});

test('commit: non-ASCII file names (session-written and writer-reported) commit; git would C-quote them', () => {
  const { b, id, d } = flow((/** @type {string} */ b) => put(b, 'knowledge/p/ghi-chú.md', KN(), 0));
  put(b, 'knowledge/p/ghi-chú-hai.md', KN(), 0); rep(d, 'w1', { target: 'p/ghi-chú-hai' });
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const ch = g(b, '-c', 'core.quotePath=false', 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of ['knowledge/p/ghi-chú.md', 'knowledge/p/ghi-chú-hai.md']) assert.ok(ch.includes(f), f);
  assert.equal(g(b, 'status', '--porcelain', '-z', '--', 'knowledge', 'rules'), '');
});

test('commit: parallel edit of a todo-target backlog item after stage does not fail #12; committed whole (D1)', () => {
  const { b, id } = verifiedFlow();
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
  const { b, id, d } = flow((/** @type {string} */ b) => put(b, 'knowledge/p/note-one.md', KN('session version'), 0));
  put(b, 'knowledge/p/note-one.md', KN('writer version'), 0); rep(d, 'w1', { status: 'updated' });
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md'));
  assert.match(g(b, 'show', 'HEAD:knowledge/p/note-one.md'), /writer version/);
});

test('commit: session-written file with bad frontmatter (no run writer) is a warning and is committed', () => {
  const { b, id } = verifiedFlow();
  put(b, 'knowledge/p/bad.md', 'no frontmatter\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn: knowledge\/p\/bad\.md: missing frontmatter$/m); assert.ok(inHead(b).includes('knowledge/p/bad.md'));
});


test('commit: body from writer manifest and apply.json; no todo or dedup artifacts', () => {
  const { b, id, d } = flow();
  const batch = JSON.parse(readFileSync(runFiles(d).extractOut(1), 'utf8'));
  batch[A].push({ log: A, line: 4, claim: 'fact two', label: 'fact', scope: 'p', section: 's' });
  putIn(runFiles(d).extractOut(1), JSON.stringify(batch));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', { claims: [ids[0]] });
  rep(d, 'w2', { target: 'p/skipped', status: 'skip', reason: 'thin', summary: 'thin note', claims: [ids[1]] });
  assert.equal(verify(b, id).status, 0);
  put(b, 'rules/p/ok.md', RULE, 0);
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/ok.md', src: A }]));
  putIn(runFiles(d).apply, JSON.stringify({
    applied: [
      { target: 'rules/p/ok.md', kind: 'rule', status: 'new' },
      { target: 'p/note-one', kind: 'note', status: 'updated' },
    ],
    declined: [{ target: 'rules/p/no.md', reason: 'user declined' }],
    vetoed: [{ target: 'p/skipped', status: 'updated' }],
  }));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const { subject, body } = headCommit(b);
  assert.match(subject, /^curate: p: 1 knowledge, 1 rules, 5 logs$/m);
  assert.match(body, /^updated note-one: adds note one \(src: /m);
  assert.match(body, /^skip thin: 1$/m);
  assert.match(body, /^applied: 1 rules \(new: 1\)$/m);
  assert.match(body, /^applied: 1 notes \(updated: 1\)$/m);
  assert.match(body, /^declined rules\/p\/no\.md: user declined$/m);
  assert.match(body, /^vetoed p\/skipped: updated$/m);
  assert.doesNotMatch(body, /^todo /m);
  assert.doesNotMatch(body, /todo-closed/);
  assert.doesNotMatch(body, /dedup/);
});

/** @param {string} d @param {[string, string][]} rules */
const decide = (d, rules) => {
  putIn(runFiles(d).drafts, JSON.stringify(rules.map(([target]) => ({ target, src: '2026-01-01-0100-a.md' }))));
  putIn(runFiles(d).apply, JSON.stringify({
    applied: rules.filter(([, o]) => o === 'approved').map(([target]) => ({ target, kind: 'rule', status: 'new' })),
    declined: rules.filter(([, o]) => o === 'declined').map(([target]) => ({ target, reason: 'user declined' })),
    vetoed: [],
  }));
};

test('commit D3: declined rule written by the session (dirty at prep, untouched by the run) is committed', () => {
  const { b, id, d } = flow((/** @type {string} */ b) => put(b, 'rules/p/no.md', RULE, 0));
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  decide(d, [['rules/p/no.md', 'declined']]);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('rules/p/no.md')); assert.match(g(b, 'log', '-1', '--format=%b'), /^declined rules\/p\/no\.md: user declined$/m);
});

test('commit D3: approved path outside rules/ or with .. halts, nothing committed', () => {
  for (const bad of ['../x.md', 'knowledge/global/x.md']) {
    const { b, id, d } = globalXVerifiedFlow();
    decide(d, [[bad, 'approved']]);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(runFiles(d).committed), false);
  }
});

test('commit: approved skill path accepted; agent-skills and traversal refused', () => {
  const SKILL_TARGET = 'skills/global/x/SKILL.md';
  const ok = flow((/** @type {string} */ b) => put(b, SKILL_TARGET, '---\nname: x\ndescription: d\nsource: s\ncreated: 2026-01-01\n---\nbody\n', 0));
  put(ok.b, 'knowledge/p/note-one.md', KN(), 0); rep(ok.d, 'w1', {});
  assert.equal(verify(ok.b, ok.id).status, 0);
  decide(ok.d, [[SKILL_TARGET, 'approved']]);
  const r0 = commitC(ok.b, ok.id); assert.equal(r0.status, 0, r0.stdout + r0.stderr);
  for (const bad of ['agent-skills/x/SKILL.md', 'skills/global/../x/SKILL.md']) {
    const { b, id, d } = globalXVerifiedFlow();
    decide(d, [[bad, 'approved']]);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(runFiles(d).committed), false);
  }
});

/** @param {[string, string, string][]} applied */
const skillRun = applied => {
  const x = verifiedFlow(); const { b, d } = x;
  putIn(runFiles(d).drafts, JSON.stringify(applied.map(([target]) => ({ target, src: '2026-01-01-0100-a.md' }))));
  putIn(runFiles(d).apply, JSON.stringify({ applied: applied.map(([target, kind, status]) => ({ target, kind, status })), declined: [], vetoed: [] }));
  for (const [t, k] of applied) put(b, t, k === 'skill' ? '---\nname: x\ndescription: d\nsource: s\ncreated: 2026-01-01\n---\nbody\n' : RULE, 0);
  const r = commitC(b, x.id); assert.equal(r.status, 0, r.stdout + r.stderr);
  return { b, ...headCommit(b) };
};

test('commit: applied skill -> applied line, skills:<name>(approved) outcome, head counts skills', () => {
  const { subject, body } = skillRun([['skills/global/x/SKILL.md', 'skill', 'new']]);
  assert.match(subject, /^curate: p: 0 knowledge, 0 rules, 1 skills, 3 logs$/);
  assert.match(body, /^applied: skills\/global\/x\/SKILL\.md \(new\)$/m);
  assert.match(body, /^- 2026-01-01-0100-a\.md -> .*skills:x\(approved\)/m);
});

test('commit: applied skill edit -> applied line says edit', () => {
  const { body } = skillRun([['skills/global/x/SKILL.md', 'skill', 'updated']]);
  assert.match(body, /^applied: skills\/global\/x\/SKILL\.md \(edit\)$/m);
});

test('commit: one rule and one skill -> head 1 rules, 1 skills', () => {
  const { subject, body } = skillRun([['rules/p/ok.md', 'rule', 'new'], ['skills/global/x/SKILL.md', 'skill', 'new']]);
  assert.match(subject, /^curate: p: 0 knowledge, 1 rules, 1 skills, 3 logs$/);
  assert.match(body, /^applied: 1 rules \(new: 1\)$/m);
});

test('commit: rules only -> head unchanged, no skills count', () => {
  const { subject } = skillRun([['rules/p/ok.md', 'rule', 'new']]);
  assert.equal(subject, 'curate: p: 0 knowledge, 1 rules, 3 logs');
});

test('commit: drafter skip on a project skill target is a ledger row layer skill', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const ids = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  putIn(runFiles(d).drafts, JSON.stringify([
    { target: 'skills/p/x/SKILL.md', skip: 'not-rule', reason: 'not a rule', decline_hint: 'h', claims: ids },
  ]));
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const w = rows.find(x => x.target === 'skills/p/x/SKILL.md');
  assert.equal(w.layer, 'skill'); assert.equal(w.kind, 'skip'); assert.equal(w.skip, 'not-rule');
});

test('commit: outcomes from apply.json', () => {
  const { b, id, d } = verifiedFlow();

  const t1 = 'rules/p/written.md';
  const t2 = 'rules/p/moved.md';
  const t3 = 'rules/p/declined.md';
  putIn(runFiles(d).drafts, JSON.stringify([
    { target: t1, quote: 'quote 1', src: '2026-01-01-0100-a.md' },
    { target: t2, quote: 'quote 2', src: '2026-01-01-0200-b.md' },
    { target: t3, quote: 'quote 3', src: '2026-01-01-0300-c.md' },
  ]));
  putIn(runFiles(d).apply, JSON.stringify({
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
  const { subject, body } = headCommit(b);
  assert.match(body, /^applied: 2 rules \(new: 1, updated: 1\)$/m);
  assert.match(body, /^declined rules\/p\/declined\.md: no evidence$/m);
  assert.match(body, /^- 2026-01-01-0100-a\.md -> .*rules:written\.md\(approved\)/m);
  assert.match(body, /^- 2026-01-01-0200-b\.md -> .*rules:moved\.md\(approved\)/m);
  assert.match(subject, /2 rules/);
});

test('commit: retry after a crash between link and unlink, older same-name file in archive, succeeds', () => {
  const { b, id } = verifiedFlow();
  const logDir = join(b, 'work/p/log'), arch = join(logDir, 'archive');
  mkdirSync(arch, { recursive: true });
  writeFileSync(join(arch, A), 'older run, same name, different bytes\n');
  linkSync(join(logDir, A), join(arch, A.replace(/\.md$/, '-1.md')));
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(arch, A), 'utf8'), 'older run, same name, different bytes\n');
  assert.equal(existsSync(join(logDir, A)), false, 'source log moved');
});

test('commit: missing apply.json exit 1 when a draft is non-skip', () => {
  const { b, id, d } = verifiedFlow();

  putIn(runFiles(d).drafts, JSON.stringify([
    { target: 'rules/p/r1.md', quote: 'q1' },
  ]));

  const r = run(b, 'curate', 'commit', '--run', id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^bank: curate commit: missing apply\.json; run curate apply first$/m);
});

test('commit: a run with no drafts requires apply', () => {
  const { b, id, d } = verifiedFlow();
  putIn(runFiles(d).drafts, '[]');
  const r = run(b, 'curate', 'commit', '--run', id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /missing apply\.json/);
});

test('commit: refuses an undecided draft after partial apply', () => {
  const { b, id, d } = verifiedFlow();
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/r1.md', quote: 'q1' }]));
  putIn(runFiles(d).apply, JSON.stringify({ applied: [], declined: [], vetoed: [] }));
  const r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /undecided draft/);
});

test('commit: no apply.json needed when all skipped', () => {
  const { b, id, d } = verifiedFlow();

  putIn(runFiles(d).drafts, JSON.stringify([
    { target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] },
    { target: 'rules/p/r2.md', skip: 'user-ordered', reason: 'user ordered', claims: [] },
  ]));

  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('commit: vetoed new note absent from body lines and head knowledge count', () => {
  const { b, id, d } = flow();
  const batch = JSON.parse(readFileSync(runFiles(d).extractOut(1), 'utf8'));
  batch[A].push({ log: A, line: 4, claim: 'fact two', label: 'fact', scope: 'p', section: 's' });
  putIn(runFiles(d).extractOut(1), JSON.stringify(batch));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', { claims: [ids[0]] });
  put(b, 'knowledge/p/note-two.md', KN(), 0); rep(d, 'w2', { target: 'p/note-two', summary: 'adds note two', claims: [ids[1]] });
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/sk.md', skip: 'no-evidence', reason: 'thin', claims: [] }]));
  putIn(runFiles(d).apply, JSON.stringify({
    applied: [{ target: 'p/note-one', kind: 'note', status: 'updated' }],
    declined: [],
    vetoed: [{ target: 'p/note-two', status: 'updated' }],
  }));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const { subject, body } = headCommit(b);
  assert.match(subject, /^curate: p: 1 knowledge, 0 rules, 3 logs$/m);
  assert.equal(existsSync(join(b, 'work/p/log', A)), true);
  assert.equal(existsSync(join(b, 'work/p/log', '2026-01-01-0101-stub-aaaa1111.md')), true);
  assert.match(body, /^updated note-one: adds note one \(src: /m);
  assert.doesNotMatch(body, /^updated note-two:/m);
  assert.match(body, /^vetoed p\/note-two: updated$/m);
});

test('commit: drops are not in the body (body from manifest + apply.json only)', () => {
  const { b, id } = verifiedFlow();
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /dropped:/);
  assert.match(body, /^- 2026-01-01-0200-b\.md -> none$/m);
});

test('commit: rule src derived from drafts.json claims', () => {
  const { b, id, d } = verifiedFlow();

  const t1 = 'rules/p/derived.md';
  putIn(runFiles(d).drafts, JSON.stringify([
    { target: t1, summary: 'some summary', quote: 'quote 1', claims: [`${A}:14:1`, 'other.md:20:2'] },
  ]));
  putIn(runFiles(d).apply, JSON.stringify({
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
  const { b, id, d } = flow();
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
  const ids = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  putIn(runFiles(d).drafts, JSON.stringify([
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
  const ids = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  putIn(runFiles(d).drafts, JSON.stringify([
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
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const skips = () => readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').filter(l => JSON.parse(l).target === 'rules/global/c.md');
  g(b, 'checkout', '-q', '--detach');
  assert.equal(commitC(b, id).status, 1);
  assert.equal(skips().length, 1);
  g(b, 'checkout', '-q', '-');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(skips().length, 1);
});

test('recordDecisions: recording the same skip decisions twice keeps one ledger line', () => {
  const b = tmp();
  const drafts = [{ target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] }];
  const sk = skipDecisions({ run: 'r1' }, drafts, [], new Map());
  recordDecisions(sk, b);
  recordDecisions(sk, b);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').filter(Boolean);
  assert.equal(rows.length, 1);
});

test('commit: a skip repeated in a later run merges (run/date updated, one line)', () => {
  const b = tmp();
  const drafts = [{ target: 'rules/p/r1.md', skip: 'no-evidence', reason: 'no evidence', claims: [] }];
  recordDecisions(skipDecisions({ run: 'r1' }, drafts, [], new Map()), b);
  recordDecisions(skipDecisions({ run: 'r2' }, drafts, [], new Map()), b);
  const rows = readFileSync(join(b, 'curate', 'decisions.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].run, 'r2');
  assert.equal(rows[0].date, today());
});

test('commit: non-skip drafts and written notes add no ledger lines', () => {
  const { b, id, d } = verifiedFlow();
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/ok.md', src: '2026-01-01-0100-a.md' }]));
  putIn(runFiles(d).apply, JSON.stringify({ applied: [{ target: 'rules/p/ok.md', kind: 'rule', status: 'new' }], declined: [], vetoed: [] }));
  put(b, 'rules/p/ok.md', RULE, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'curate', 'decisions.jsonl')), 'no ledger file');
});

test('commit: an invalid skip decision exits 1 naming the ledger problem, nothing written', () => {
  const { b, id, d } = verifiedFlow();
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/r1.md', skip: 'no-evidence' }]));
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
  assert.deepEqual(skipDecisions(R, [{ target: 'rules/p/x.md', src: 'a.md' }], [{ target: 'p/y', status: 'updated' }], lg), []);
});

test('commit: prints the check output: a rules size warn and a frontmatter error', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'rules/global/long.md', RULE + 'x'.repeat(RULES_WARN + 1), 0);
  put(b, 'rules/global/plain.md', 'just text\n', 0);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`warn: rules\\/global: \\d+ chars, warn at ${RULES_WARN}`));
  assert.match(r.stdout, /warn: rules\/global\/plain\.md: rule needs frontmatter/);
});
