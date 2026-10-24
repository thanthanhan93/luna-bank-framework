import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isCuratedText } from './frontmatter.mjs';
import { unitHash } from './curate.mjs';
import { tmp, put, g, runT as run, mkbank, stub, runId, SCRIPT, KN, rep, inHead, verify, commitC, flow } from './testkit.mjs';

const RULE = '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n';

test('commit: logs stamped `curated: <run> <12hex>`, stubs plain run id; unitHash ignores the two-token stamp', () => {
  const { b, id, d, A, B } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0); assert.equal(commitC(b, id).status, 0);
  const rd = f => readFileSync(join(b, 'work/p/log', f), 'utf8');
  for (const f of [A, B]) { const t = rd(f); assert.match(t, new RegExp(`^curated: ${id} [0-9a-f]{12}$`, 'm')); assert.equal(t.match(/^curated: \S+ (\S+)$/m)[1], unitHash(t).slice(0, 12)); assert.equal(unitHash(t), unitHash(t.replace(/^curated:.*\n/m, ''))); }
  for (const f of ['2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md']) assert.match(rd(f), new RegExp(`^curated: ${id}$`, 'm'));
});

test('commit: logs whose frontmatter setFm normalises (trailing spaces, blank line before ---, empty block) are curated after commit', () => {
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', body = 'Done:\nx\nFailures:\nLessons:\nFacts:\n- a fact\nOpen:\n';
  const { b, id, d } = flow(b => { put(b, 'work/p/log/' + A, `---\nsession: sess-a1   \n\n---\n${body}`); put(b, 'work/p/log/' + B, `---\n---\n${body}`); });
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0); const r = commitC(b, id); assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const f of [A, B]) { const t = readFileSync(join(b, 'work/p/log', f), 'utf8'); assert.match(t, new RegExp(`^curated: ${id} [0-9a-f]{12}$`, 'm')); assert.ok(isCuratedText(t), f); }
});

test('curated log edited after commit is uncurated again (prep, nudge count); unchanged and legacy stamps stay curated', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0); assert.equal(commitC(b, id).status, 0);
  const f = join(b, 'work/p/log/2026-01-01-0200-b.md'), L = 'work/p/log/';
  put(b, L + '2026-01-01-0700-legacy.md', `---\ncurated: 20260101-000000-p\n---\nDone:\nx\n`); // legacy stamp, no hash
  const nudge = () => { const repo = join(tmp(), 'p'); mkdirSync(repo); g(repo, 'init', '-q'); return spawnSync('node', [SCRIPT, 'context', 'rules'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout; };
  assert.match(nudge(), /^1 session logs not curated/m); // only the fresh log; unchanged + legacy stay curated
  assert.match(run(b, 'curate', 'prep', '--project', 'p').stdout, /nothing to curate/);
  const t = readFileSync(f, 'utf8'); writeFileSync(f, t + 'Later:\n- more\n'); const old = Date.now() / 1000 - 2 * 3600; utimesSync(f, old, old);
  assert.match(nudge(), /^2 session logs not curated/m); // fresh + the edited log
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(b, '.cache/curate', runId(r.stdout), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map(x => x.log), ['2026-01-01-0200-b.md']); assert.doesNotMatch(JSON.stringify(u), /legacy|0100-a/);
});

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
  assert.equal(verify(b, id).status, 0);
  const old = join(b, 'work/p/backlog/item-x.md'); assert.ok(existsSync(old));
  mkdirSync(join(b, 'work/p/backlog/done'), { recursive: true }); renameSync(old, join(b, 'work/p/backlog/done/item-x.md'));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('knowledge/p/note-one.md')); assert.ok(!inHead(b).includes('work/p/backlog/item-x.md'));
});

test('commit: marks curated, one commit, body has summary, OUTCOME lines and run:', () => {
  const { b, id, d, A, B, C } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const n0 = +g(b, 'rev-list', '--count', 'HEAD');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n0 + 1);
  assert.match(g(b, 'log', '-1', '--format=%s'), /^curate: p: 1 knowledge, 0 rules, 2 todo, 5 logs$/m);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^new p\/note-one: adds note one \(src: /m);
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:p/note-one, todo:item-x$`, 'm'));
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> dropped:in-repo: x$`, 'm'));
  assert.match(body, /^- 2026-01-01-0400-stub-dddd4444\.md -> noise$/m);
  assert.match(body, new RegExp(`^run: ${id}$`, 'm'));
  const changed = g(b, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of [A, B, C, '2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md']) { assert.ok(changed.includes(`work/p/log/${f}`), f); assert.match(readFileSync(join(b, 'work/p/log', f), 'utf8'), new RegExp(`^curated: ${id}( [0-9a-f]{12})?$`, 'm')); }
  assert.ok(changed.includes('knowledge/p/note-one.md')); assert.ok(!changed.some(x => x.includes('fresh')));
  assert.equal(g(b, 'status', '--porcelain'), ''); assert.doesNotMatch(readFileSync(join(b, 'work/p/log/2026-01-01-0600-fresh.md'), 'utf8'), /curated:/);
  assert.equal(commitC(b, id).status, 1); // already committed
  const rc = run(b, 'curate', 'prep', '--project', 'p'); assert.match(rc.stdout, /nothing to curate/);
});

test('commit D3: sync gets body.txt (first line curate: <p>: ..., run: <id>); committed.txt holds HEAD', () => {
  const { b, id, d, A } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = readFileSync(join(d, 'body.txt'), 'utf8').split('\n');
  assert.match(body[0], /^curate: p: 1 knowledge, 0 rules, 2 todo, 5 logs$/); assert.equal(body[1], '');
  assert.ok(body.includes(`run: ${id}`)); assert.doesNotMatch(body.join('\n'), /session-written|held-back/);
  const sha = g(b, 'rev-parse', '--short', 'HEAD').trim();
  assert.equal(readFileSync(join(d, 'committed.txt'), 'utf8').trim(), sha); assert.match(r.stdout, new RegExp(`^committed ${sha}: curate: p: `, 'm'));
  assert.match(readFileSync(join(b, 'work/p/log', A), 'utf8'), new RegExp(`^curated: ${id} [0-9a-f]{12}$`, 'm'));
  assert.equal(commitC(b, id).status, 1); // rerun after committed.txt refuses
});

test('commit: sync exits 0 but makes no commit (index.lock) -> 1, no committed.txt; rerun after unlock holds the run commit sha', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD'), lock = join(b, '.git', 'index.lock'); writeFileSync(lock, '');
  const r = commitC(b, id); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, new RegExp(`no commit with run: ${id}`)); assert.doesNotMatch(r.stdout, /^committed /m);
  assert.ok(!existsSync(join(d, 'committed.txt'))); assert.equal(g(b, 'rev-parse', 'HEAD'), head);
  rmSync(lock);
  const r2 = commitC(b, id); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  const sha = readFileSync(join(d, 'committed.txt'), 'utf8').trim();
  assert.match(g(b, 'log', '-1', sha, '--format=%B'), new RegExp(`^run: ${id}$`, 'm'));
});

test('commit D3: a check error is printed as warn and the commit still succeeds', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'knowledge/p/broken.md', 'no frontmatter at all\n', 0);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn: .*broken\.md/m); assert.ok(existsSync(join(d, 'committed.txt')));
});

test('commit D3: sync failure returns 1 without committed.txt; stamps stay; rerun after fix succeeds', () => {
  const { b, id, d, A } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  g(b, 'checkout', '-q', '--detach');
  const r = commitC(b, id); assert.equal(r.status, 1); assert.match(r.stderr, /detached HEAD/);
  assert.ok(!existsSync(join(d, 'committed.txt')));
  const t1 = readFileSync(join(b, 'work/p/log', A), 'utf8'); assert.match(t1, new RegExp(`^curated: ${id} [0-9a-f]{12}$`, 'm'));
  g(b, 'checkout', '-q', '-'); // back on the branch
  const r2 = commitC(b, id); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(readFileSync(join(b, 'work/p/log', A), 'utf8'), t1); // stamp idempotent
  assert.ok(existsSync(join(d, 'committed.txt')));
});

test('commit D4: unknown-project candidate is dropped, run goes on, body has dropped:unknown-project:<p>', () => {
  const { b, id, d, A } = flow(), c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  const batch = JSON.parse(readFileSync(join(d, 'batch-1.json'), 'utf8'));
  batch[A].push(c(A, { target: 'ghost/x' }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify(batch));
  const v = run(b, 'curate', 'validate', '--run', id); assert.equal(v.status, 0, v.stdout);
  assert.match(v.stdout, /2 drops/);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^- 2026-01-01-0100-a\.md -> .*dropped:unknown-project:ghost$/m);
});

test('commit: rules decisions staged, declined recorded; check error in a file the run did not write is a warning, file committed', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: [{ path: 'rules/p/ok.md', outcome: 'approved', src: '2026-01-01-0100-a.md' }, { path: 'rules/p/no.md', outcome: 'declined', src: '2026-01-01-0200-b.md' }] }));
  assert.equal(verify(b, id).status, 0);
  put(b, 'knowledge/p/unrelated-bad.md', 'no frontmatter\n', 0); // appears after stage: not a run path, so the check only warns (D2) and the file is committed
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warn: knowledge\/p\/unrelated-bad\.md: missing frontmatter/); assert.ok(inHead(b).includes('knowledge/p/unrelated-bad.md'));
  assert.match(g(b, 'log', '-1', '--format=%s'), /1 knowledge, 1 rules, 2 todo, 5 logs/);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^rules rules\/p\/no\.md: declined \(src: 2026-01-01-0200-b\.md\)$/m);
  assert.ok(g(b, 'show', '--name-only', '--format=', 'HEAD').includes('rules/p/ok.md'));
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

test('commit: outcome none and approved rules line', () => {
  const x = flow(), { b, id, d, A, B, C } = x;
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', target: 'p/note-one', match: 'new', reason: 'why', ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B, { target: 'p/never-written' })], [C]: [c(C, { label: 'drop', target: null, match: null, reason: 'r' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: [{ path: 'rules/p/ok.md', outcome: 'approved', src: A }] }));
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> none$`, 'm'));
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:p/note-one, rules:ok\\.md\\(approved\\)$`, 'm'));
});

test('commit: non-ASCII file names (session-written and writer-reported) commit; git would C-quote them', () => {
  const { b, id, d } = flow(b => put(b, 'knowledge/p/ghi-chú.md', KN(), 0));
  put(b, 'knowledge/p/ghi-chú-hai.md', KN(), 0); rep(d, 'w1', { slug: 'p/ghi-chu-hai', path: 'knowledge/p/ghi-chú-hai.md' });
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
  const s = verify(b, id); assert.equal(s.status, 0, s.stdout + s.stderr);
  const item = readFileSync(join(b, 'work/p/backlog/item-x.md'), 'utf8');
  assert.match(item, /session edit/); assert.equal((item.match(/- \[ \] do the thing/g) || []).length, 2);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('work/p/backlog/item-x.md'));
  assert.equal(g(b, 'status', '--porcelain', '--', 'work/p/backlog'), '');
});

test('commit: parallel edit of a todo-target backlog item after stage does not fail #12; committed whole (D1)', () => {
  const { b, id, d } = ready();
  assert.equal(verify(b, id).status, 0);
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

const decide = (d, rules) => writeFileSync(join(d, 'decisions.json'), JSON.stringify({ rules: rules.map(([path, outcome]) => ({ path, outcome, src: '2026-01-01-0100-a.md' })) }));

test('commit D3: declined rule written by the session (dirty at prep, untouched by the run) is committed', () => {
  const { b, id, d } = flow(b => put(b, 'rules/p/no.md', RULE, 0));
  decide(d, [['rules/p/no.md', 'declined']]);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(inHead(b).includes('rules/p/no.md')); assert.match(g(b, 'log', '-1', '--format=%b'), /^rules rules\/p\/no\.md: declined/m);
});

test('commit D3: approved path outside rules/ or with .. halts, nothing committed', () => {
  for (const bad of ['../x.md', 'knowledge/global/x.md']) {
    const { b, id, d } = flow(b => put(b, 'knowledge/global/x.md', KN(), 0)); decide(d, [[bad, 'approved']]);
    assert.equal(verify(b, id).status, 0);
    const head = g(b, 'rev-parse', 'HEAD'), r = commitC(b, id);
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(r.stderr.includes(`bank: curate commit: approved rule path not allowed: ${bad}`), r.stderr);
    assert.equal(g(b, 'rev-parse', 'HEAD'), head); assert.equal(existsSync(join(d, 'committed.txt')), false);
  }
});
