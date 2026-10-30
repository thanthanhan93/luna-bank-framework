import { test } from 'node:test';
import { readJson } from './util.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isCuratedText } from './frontmatter.mjs';
import { unitHash } from './curate.mjs';
import { tmp, put, g, runT as run, stub, runId, SCRIPT, KN, rep, inHead, verify, commitC, flow, mkrepo } from './testkit.mjs';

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
  const nudge = () => { const repo = mkrepo('p'); return spawnSync('node', [SCRIPT, 'context', 'rules'], { env: { ...process.env, MEMORY_BANK: b }, cwd: repo, encoding: 'utf8' }).stdout; };
  assert.match(nudge(), /^1 session logs not curated/m); // only the fresh log; unchanged + legacy stay curated
  assert.match(run(b, 'curate', 'prep', '--project', 'p').stdout, /nothing to curate/);
  const t = readFileSync(f, 'utf8'); writeFileSync(f, t + 'Later:\n- more\n'); const old = Date.now() / 1000 - 2 * 3600; utimesSync(f, old, old);
  assert.match(nudge(), /^2 session logs not curated/m); // fresh + the edited log
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(b, '.cache/curate', runId(r.stdout), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map(x => x.log), ['2026-01-01-0200-b.md']); assert.doesNotMatch(JSON.stringify(u), /legacy|0100-a/);
});

test('commit: marks curated, one commit, body has summary, OUTCOME lines and run:', () => {
  const { b, id, d, A, B, C } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const n0 = +g(b, 'rev-list', '--count', 'HEAD');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n0 + 1);
  assert.match(g(b, 'log', '-1', '--format=%s'), /^curate: p: 1 knowledge, 0 rules, 5 logs$/m);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, /^new note-one: adds note one \(src: /m);
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:note-one$`, 'm'));
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> none$`, 'm'));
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
  assert.match(body[0], /^curate: p: 1 knowledge, 0 rules, 5 logs$/); assert.equal(body[1], '');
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

test('commit D4: unknown-project candidate is dropped, run goes on; drops stay out of the body', () => {
  const { b, id, d, A } = flow(), c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', keep: true, ...o });
  const batch = JSON.parse(readFileSync(join(d, 'batch-1.json'), 'utf8'));
  batch[A].push(c(A, { scope: 'ghost' }));
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify(batch));
  const v = run(b, 'curate', 'validate', '--run', id); assert.equal(v.status, 0, v.stdout);
  assert.match(v.stdout, /2 drops/);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /dropped:unknown-project/);
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:note-one$`, 'm'));
});

test('commit: rules decisions staged, declined recorded; check error in a file the run did not write is a warning, file committed', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([
    { target: 'rules/p/ok.md', src: '2026-01-01-0100-a.md' },
    { target: 'rules/p/no.md', src: '2026-01-01-0200-b.md' },
  ]));
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: [
      { target: 'rules/p/ok.md', kind: 'rule', status: 'new' },
      { target: 'p/note-one', kind: 'note', status: 'new' },
    ],
    declined: [{ target: 'rules/p/no.md', reason: 'user declined' }],
    vetoed: [],
  }));
  put(b, 'knowledge/p/unrelated-bad.md', 'no frontmatter\n', 0); // appears after stage: not a run path, so the check only warns (D2) and the file is committed
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warn: knowledge\/p\/unrelated-bad\.md: missing frontmatter/); assert.ok(inHead(b).includes('knowledge/p/unrelated-bad.md'));
  assert.match(g(b, 'log', '-1', '--format=%s'), /1 knowledge, 1 rules, 5 logs/);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^declined rules\/p\/no\.md: user declined$/m);
  assert.ok(g(b, 'show', '--name-only', '--format=', 'HEAD').includes('rules/p/ok.md'));
});

test('commit: outcome none and approved rules line', () => {
  const x = flow(), { b, id, d, A, B, C } = x;
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', keep: true, ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({ [A]: [c(A)], [B]: [c(B, { label: 'lesson', scope: 'global' })], [C]: [c(C, { keep: false })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  const lessons = JSON.parse(readFileSync(join(d, 'claims-lesson.json'), 'utf8'));
  const staged = join(d, 'rules/p/ok.md');
  mkdirSync(join(staged, '..'), { recursive: true });
  writeFileSync(staged, 'content\n');
  writeFileSync(join(d, 'drafts.json'), JSON.stringify([{ target: 'rules/p/ok.md', src: A, quote: 'user 2026-01-01 "ok"', claims: lessons.map(x => x.id), decline_hint: 'rules/p/ok.md' }]));
  assert.equal(verify(b, id).status, 0);
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  writeFileSync(join(d, 'apply.json'), JSON.stringify({
    applied: [
      { target: 'rules/p/ok.md', kind: 'rule', status: 'new' },
      { target: 'p/note-one', kind: 'note', status: 'new' },
    ],
    declined: [],
    vetoed: [],
  }));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> none$`, 'm'));
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> knowledge:note-one, rules:ok\\.md\\(approved\\)$`, 'm'));
});

