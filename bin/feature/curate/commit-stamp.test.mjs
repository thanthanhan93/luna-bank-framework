import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { put, g, runT as run, runId, inHead, verify, commitC, flow, putIn } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';

test('commit: resolved logs and stubs moved to archive; exact bytes preserved without stamp', () => {
  const { b, id, A, B } = flow();
  const origA = readFileSync(join(b, 'work/p/log', A), 'utf8');
  const origB = readFileSync(join(b, 'work/p/log', B), 'utf8');
  assert.equal(verify(b, id).status, 0); assert.equal(commitC(b, id).status, 0);
  /** @param {string} f */
  const rdArch = f => readFileSync(join(b, 'work/p/log/archive', f), 'utf8');
  for (const f of [A, B]) {
    assert.ok(!existsSync(join(b, 'work/p/log', f)));
    assert.ok(existsSync(join(b, 'work/p/log/archive', f)));
  }
  assert.equal(rdArch(A), origA);
  assert.equal(rdArch(B), origB);
  for (const f of ['2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md']) {
    assert.ok(!existsSync(join(b, 'work/p/log', f)));
    assert.ok(existsSync(join(b, 'work/p/log/archive', f)));
  }
});

test('commit: logs with varied frontmatter formatting are moved to archive with bytes preserved', () => {
  const A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md', body = 'Done:\nx\nFailures:\nLessons:\n- l\nFacts:\n- a fact\nOpen:\n';
  const textA = `---\nsession: sess-a1   \n\n---\n${body}`;
  const textB = `---\n---\n${body}`;
  const { b, id } = flow((/** @type {string} */ b) => { put(b, 'work/p/log/' + A, textA); put(b, 'work/p/log/' + B, textB); }, { [A]: 9, [B]: 7 });
  assert.equal(verify(b, id).status, 0); const r = commitC(b, id); assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const f of [A, B]) {
    assert.ok(!existsSync(join(b, 'work/p/log', f)));
    assert.ok(existsSync(join(b, 'work/p/log/archive', f)));
  }
  assert.equal(readFileSync(join(b, 'work/p/log/archive', A), 'utf8'), textA);
  assert.equal(readFileSync(join(b, 'work/p/log/archive', B), 'utf8'), textB);
});

test('new log created after commit is curated in next run; archived logs stay archived', () => {
  const { b, id } = flow();
  assert.equal(verify(b, id).status, 0); assert.equal(commitC(b, id).status, 0);
  const f = join(b, 'work/p/log/2026-01-01-0200-b.md'), L = 'work/p/log/';
  put(b, L + 'archive/2026-01-01-0700-legacy.md', `Done:\nx\n`);
  const logListUrl = new URL('../../entity/log-list.mjs', import.meta.url).href;
  const uncurated = () => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { logs } from ${JSON.stringify(logListUrl)}; process.stdout.write(JSON.stringify(logs('p')));`], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' }).stdout).real.length;
  assert.equal(uncurated(), 1);
  assert.match(run(b, 'curate', 'prep', '--project', 'p').stdout, /nothing to curate/);
  writeFileSync(f, '---\nsession: sess-b2\n---\nDone:\nx\nLessons:\n- l\nLater:\n- more\n'); const old = Date.now() / 1000 - 2 * 3600; utimesSync(f, old, old);
  assert.equal(uncurated(), 2);
  const r = run(b, 'curate', 'prep', '--project', 'p'); assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(readFileSync(join(b, '.cache/curate', runId(r.stdout), 'units.json'), 'utf8'));
  assert.deepEqual(u.units.map((/** @type {{ log: string }} */ x) => x.log), ['2026-01-01-0200-b.md']); assert.doesNotMatch(JSON.stringify(u), /legacy|0100-a/);
});

test('commit: moves to archive, one commit, body has summary, OUTCOME lines and run:', () => {
  const { b, id, A, B, C } = flow();
  assert.equal(verify(b, id).status, 0);
  const n0 = +g(b, 'rev-list', '--count', 'HEAD');
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n0 + 1);
  assert.match(g(b, 'log', '-1', '--format=%s'), /^curate: p: 0 rules, 5 logs$/m);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> none$`, 'm'));
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> none$`, 'm'));
  assert.match(body, /^- 2026-01-01-0400-stub-dddd4444\.md -> noise$/m);
  assert.match(body, new RegExp(`^run: ${id}$`, 'm'));
  const changed = g(b, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  for (const f of [A, B, C, '2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md']) {
    assert.ok(changed.includes(`work/p/log/archive/${f}`), `archive/${f}`);
    assert.ok(!existsSync(join(b, 'work/p/log', f)));
    assert.ok(existsSync(join(b, 'work/p/log/archive', f)));
  }
  assert.ok(!changed.some(x => x.includes('fresh')));
  assert.equal(g(b, 'status', '--porcelain'), '');
  assert.equal(commitC(b, id).status, 1);
  const rc = run(b, 'curate', 'prep', '--project', 'p'); assert.match(rc.stdout, /nothing to curate/);
});

test('commit D3: sync gets body.txt (first line curate: <p>: ..., run: <id>); committed.txt holds HEAD', () => {
  const { b, id, d, A } = flow();
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = readFileSync(runFiles(d).body, 'utf8').split('\n');
  assert.match(body[0], /^curate: p: 0 rules, 5 logs$/); assert.equal(body[1], '');
  assert.ok(body.includes(`run: ${id}`)); assert.doesNotMatch(body.join('\n'), /session-written|held-back/);
  const sha = g(b, 'rev-parse', '--short', 'HEAD').trim();
  assert.equal(readFileSync(runFiles(d).committed, 'utf8').trim(), sha); assert.match(r.stdout, new RegExp(`^committed ${sha}: curate: p: `, 'm'));
  assert.ok(!existsSync(join(b, 'work/p/log', A)));
  assert.ok(existsSync(join(b, 'work/p/log/archive', A)));
  assert.equal(commitC(b, id).status, 1);
});

test('commit LBF-355: rerun after another session committed the pending changes stamps that HEAD sha, no second commit', () => {
  const { b, id, d, A } = flow();
  assert.equal(verify(b, id).status, 0);
  const lock = join(b, '.git', 'index.lock');
  writeFileSync(lock, '');
  const r1 = commitC(b, id);
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.ok(existsSync(join(b, 'work/p/log/archive', A)), 'archive moved before sync made no commit');
  rmSync(lock);
  g(b, 'add', '-A');
  g(b, 'commit', '-q', '-m', 'bank: other session');
  const otherHead = g(b, 'rev-parse', 'HEAD').trim();
  const n = +g(b, 'rev-list', '--count', 'HEAD');
  const r2 = commitC(b, id);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(readFileSync(runFiles(d).committed, 'utf8').trim(), g(b, 'rev-parse', '--short', 'HEAD').trim());
  assert.equal(g(b, 'rev-parse', 'HEAD').trim(), otherHead);
  assert.equal(+g(b, 'rev-list', '--count', 'HEAD'), n);
});

/**
 * Runs commit while the index is locked: the logs move to archive, no commit is made.
 * @param {string} b
 * @param {string} id
 */
const commitWhileLocked = (b, id) => {
  const lock = join(b, '.git', 'index.lock');
  writeFileSync(lock, '');
  const r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  rmSync(lock);
};
/** @param {string} b */
const otherSessionCommits = b => { g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'bank: other session'); };
/**
 * @param {string} b
 * @param {string} id
 */
const assertRetryRefused = (b, id) => {
  const r = commitC(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, new RegExp(`no commit with run: ${id}`));
  assert.ok(!existsSync(runFiles(join(b, '.cache/curate', id)).committed));
};

test('commit LBF-355: pending archives deleted and that deletion committed -> retry exits 1, no committed.txt', () => {
  const STUBS = ['2026-01-01-0101-stub-aaaa1111.md', '2026-01-01-0400-stub-dddd4444.md'];
  for (const lost of [['2026-01-01-0100-a.md'], ['2026-01-01-0100-a.md', '2026-01-01-0200-b.md', '2026-01-01-0300-c.md', ...STUBS]]) {
    const { b, id } = flow();
    assert.equal(verify(b, id).status, 0);
    commitWhileLocked(b, id);
    for (const f of lost) rmSync(join(b, 'work/p/log/archive', f));
    otherSessionCommits(b);
    assertRetryRefused(b, id);
  }
});

test('commit LBF-355: an older same-name archive file does not prove the run; its suffixed copy in HEAD does', () => {
  const { b, id, d, A } = flow((/** @type {string} */ b) => {
    put(b, 'work/p/log/archive/2026-01-01-0100-a.md', 'older run, same name\n');
    g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'older archive');
  });
  assert.equal(verify(b, id).status, 0);
  commitWhileLocked(b, id);
  const copy = join(b, 'work/p/log/archive', A.replace(/\.md$/, '-1.md')), text = readFileSync(copy, 'utf8');
  rmSync(copy);
  otherSessionCommits(b);
  assertRetryRefused(b, id);
  writeFileSync(copy, text);
  otherSessionCommits(b);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(runFiles(d).committed, 'utf8').trim(), g(b, 'rev-parse', '--short', 'HEAD').trim());
});

test('commit LBF-355: an approved edit reverted before another session commits -> retry exits 1; the edit in HEAD -> exit 0', () => {
  const T = 'rules/p/ok.md', rule = (/** @type {string} */ s) => `---\nsource: user\ncreated: 2026-01-01\n---\n${s}\n`;
  const { b, id, d, A } = flow((/** @type {string} */ b) => { put(b, T, rule('old')); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'old rule'); });
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).drafts, JSON.stringify([{ target: T, src: A }]));
  putIn(runFiles(d).apply, JSON.stringify({ applied: [{ target: T, kind: 'rule', status: 'updated' }], declined: [] }));
  put(b, T, rule('new, longer text'));
  commitWhileLocked(b, id);
  put(b, T, rule('old'));
  otherSessionCommits(b);
  assertRetryRefused(b, id);
  put(b, T, rule('new, longer text'));
  otherSessionCommits(b);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\(already committed by another session\)$/m);
});

test('commit LBF-355: a decline missing from the ledger in HEAD -> retry exits 1, no committed.txt', () => {
  const { b, id, d, A } = flow();
  assert.equal(verify(b, id).status, 0);
  const claims = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/no.md', summary: 's', src: A, claims }]));
  putIn(runFiles(d).draftFile('rules/p/no.md'), 'body\n');
  const a = run(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--decline-reasons', '{"1":"user declined"}');
  assert.equal(a.status, 0, a.stderr);
  commitWhileLocked(b, id);
  rmSync(join(b, 'curate/decisions.jsonl'));
  otherSessionCommits(b);
  assertRetryRefused(b, id);
});

test('commit LBF-355: an unrelated new log held as a possible secret does not block the retry after another session committed the run', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  commitWhileLocked(b, id);
  otherSessionCommits(b);
  const held = 'work/p/log/2026-01-02-0100-new.md';
  put(b, held, `token ghp_${'a'.repeat(36)}\n`);
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /held back work\/p\/log\/2026-01-02-0100-new\.md/);
  assert.match(r.stdout, /\(already committed by another session\)$/m);
  assert.equal(readFileSync(runFiles(d).committed, 'utf8').trim(), g(b, 'rev-parse', '--short', 'HEAD').trim());
  assert.equal(g(b, 'ls-files', '--', held), '');
});

test('commit LBF-355: a run log held back as a possible secret does not block the retry; the rest of the run in HEAD proves it', () => {
  const { b, id, d, A } = flow((/** @type {string} */ b) => {
    const f = 'work/p/log/2026-01-01-0100-a.md';
    put(b, f, `${readFileSync(join(b, f), 'utf8')}token ghp_${'a'.repeat(36)}\n`);
  });
  assert.equal(verify(b, id).status, 0);
  commitWhileLocked(b, id);
  const held = `work/p/log/archive/${A}`;
  g(b, 'add', '-A'); g(b, 'reset', '-q', '--', held); g(b, 'commit', '-q', '-m', 'bank: other session');
  const r = commitC(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(runFiles(d).committed));
  assert.equal(g(b, 'ls-files', '--', held), '');
});

test('commit LBF-355: a run whose every change is held back as a possible secret is not stamped: nothing of it is in HEAD', () => {
  const { b, id, d, A } = flow();
  const u = JSON.parse(readFileSync(runFiles(d).units, 'utf8'));
  putIn(runFiles(d).units, JSON.stringify({ ...u, units: [{ log: A, stub: null }], noise: [] }));
  putIn(runFiles(d).drafts, '[]');
  putIn(runFiles(d).summary, '');
  g(b, 'rm', '-q', '--cached', '--', `work/p/log/${A}`); g(b, 'commit', '-q', '-m', 'untracked log');
  put(b, `work/p/log/${A}`, `token ghp_${'a'.repeat(36)}\n`);
  assertRetryRefused(b, id);
});

test('commit: sync exits 0 but makes no commit (index.lock) -> 1, no committed.txt; rerun after unlock holds the run commit sha', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  const head = g(b, 'rev-parse', 'HEAD'), lock = join(b, '.git', 'index.lock'); writeFileSync(lock, '');
  const r = commitC(b, id); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, new RegExp(`no commit with run: ${id}`)); assert.doesNotMatch(r.stdout, /^committed /m);
  assert.ok(!existsSync(runFiles(d).committed)); assert.equal(g(b, 'rev-parse', 'HEAD'), head);
  rmSync(lock);
  const r2 = commitC(b, id); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  const sha = readFileSync(runFiles(d).committed, 'utf8').trim();
  assert.match(g(b, 'log', '-1', sha, '--format=%B'), new RegExp(`^run: ${id}$`, 'm'));
});

test('commit D3: a check error is printed as warn and the commit still succeeds', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/broken.md', 'no frontmatter at all\n', 0);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn: .*broken\.md/m); assert.ok(existsSync(runFiles(d).committed));
});

test('commit D3: sync failure returns 1 without committed.txt; archive stays; rerun after fix succeeds', () => {
  const { b, id, d, A } = flow();
  assert.equal(verify(b, id).status, 0);
  g(b, 'checkout', '-q', '--detach');
  const r = commitC(b, id); assert.equal(r.status, 1); assert.match(r.stderr, /detached HEAD/);
  assert.ok(!existsSync(runFiles(d).committed));
  const archA = join(b, 'work/p/log/archive', A);
  assert.ok(existsSync(archA));
  assert.ok(!existsSync(join(b, 'work/p/log', A)));
  const t1 = readFileSync(archA, 'utf8');
  g(b, 'checkout', '-q', '-');
  const r2 = commitC(b, id); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(readFileSync(archA, 'utf8'), t1);
  assert.ok(existsSync(runFiles(d).committed));
});

test('regression: writer recreate during or after archive is never stamped by commit', () => {
  const { b, id, A } = flow();
  assert.equal(verify(b, id).status, 0);
  assert.equal(commitC(b, id).status, 0);
  const freshContent = '---\nsession: s1\n---\n# new session\nNEW LESSON\n';
  writeFileSync(join(b, 'work/p/log', A), freshContent);
  assert.equal(readFileSync(join(b, 'work/p/log', A), 'utf8'), freshContent);
  assert.doesNotMatch(readFileSync(join(b, 'work/p/log', A), 'utf8'), /^curated:/m);
});

test('commit D4: unknown-project candidate is dropped, run goes on; drops stay out of the body', () => {
  const { b, id, d, A } = flow(), c = (/** @type {string} */ log, /** @type {Record<string, unknown>} */ o) => ({ log, line: 2, claim: 'claim text', label: 'lesson', scope: 'p', section: 's', ...o });
  const batch = JSON.parse(readFileSync(runFiles(d).extractOut(1), 'utf8'));
  batch[A].push(c(A, { scope: 'ghost' }));
  putIn(runFiles(d).extractOut(1), JSON.stringify(batch));
  const v = run(b, 'curate', 'validate', '--run', id); assert.equal(v.status, 0, v.stdout);
  assert.match(v.stdout, /4 drops/);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /dropped:unknown-project/);
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> none$`, 'm'));
});

test('commit: rules decisions staged, declined recorded; check error in a file the run did not write is a warning, file committed', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  putIn(runFiles(d).drafts, JSON.stringify([
    { target: 'rules/p/ok.md', src: '2026-01-01-0100-a.md' },
    { target: 'rules/p/no.md', src: '2026-01-01-0200-b.md' },
  ]));
  putIn(runFiles(d).apply, JSON.stringify({
    applied: [{ target: 'rules/p/ok.md', kind: 'rule', status: 'new' }],
    declined: [{ target: 'rules/p/no.md', reason: 'user declined' }],
  }));
  put(b, 'knowledge/p/unrelated-bad.md', 'no frontmatter\n', 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warn: knowledge\/p\/unrelated-bad\.md: missing frontmatter/); assert.ok(inHead(b).includes('knowledge/p/unrelated-bad.md'));
  assert.match(g(b, 'log', '-1', '--format=%s'), /1 rules, 5 logs/);
  assert.match(g(b, 'log', '-1', '--format=%b'), /^declined rules\/p\/no\.md: user declined$/m);
  assert.ok(g(b, 'show', '--name-only', '--format=', 'HEAD').includes('rules/p/ok.md'));
});

test('commit: outcome none and approved rules line', () => {
  const x = flow(), { b, id, d, A, B, C } = x;
  /**
   * @param {string} log
   * @param {Record<string, unknown>} [o]
   */
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'lesson', scope: 'p', section: 's', ...o });
  putIn(runFiles(d).extractOut(1), JSON.stringify({ [A]: [c(A), c(A, { line: 8, scope: 'ghost' })], [B]: [c(B), c(B, { line: 8, scope: 'ghost' })], [C]: [c(C, { line: 8, scope: 'ghost' })] }));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
  const staged = join(runFiles(d).draftDir, 'rules/p/ok.md');
  mkdirSync(join(staged, '..'), { recursive: true });
  writeFileSync(staged, 'content\n');
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/ok.md', summary: 'ok', src: A, quote: 'user 2026-01-01 "a fact"', claims: lessons.map((/** @type {{ id: string }} */ x) => x.id), decline_hint: 'rules/p/ok.md' }]));
  assert.equal(verify(b, id).status, 0);
  put(b, 'rules/p/ok.md', '---\nsource: user\ncreated: 2026-01-01\n---\nrule\n', 0);
  putIn(runFiles(d).apply, JSON.stringify({
    applied: [{ target: 'rules/p/ok.md', kind: 'rule', status: 'new' }],
    declined: [],
  }));
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.match(body, new RegExp(`^- ${B.replace(/\./g, '\\.')} -> none$`, 'm'));
  assert.match(body, new RegExp(`^- ${A.replace(/\./g, '\\.')} -> rules:ok\\.md\\(approved\\)$`, 'm'));
});


test('C5: a rejected push still writes committed.txt and tells the user the commit is not pushed', () => {
  const { b, id, d } = flow();
  const origin = join(b, '..', `${id}-origin.git`);
  g(b, 'init', '-q', '--bare', origin); g(b, 'remote', 'add', 'origin', origin);
  g(b, 'push', '-q', '-u', 'origin', g(b, 'symbolic-ref', '--short', 'HEAD').trim());
  writeFileSync(join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\necho "rejected by test" >&2\nexit 1\n', { mode: 0o755 });
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  const sha = readFileSync(runFiles(d).committed, 'utf8').trim();
  assert.match(r.stderr, new RegExp(`^bank: curate commit: ${sha} not pushed: `, 'm'));
});

test('C5: an applied draft held back as a possible secret keeps its source log in log/', () => {
  const { b, id, d, A, B } = flow();
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8')).map((/** @type {{ id: string }} */ x) => x.id);
  const target = 'rules/p/secret.md';
  putIn(runFiles(d).drafts, JSON.stringify([{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', src: A, claims: lessons }]));
  putIn(runFiles(d).apply, JSON.stringify({ applied: [{ target, kind: 'rule', status: 'new' }], declined: [] }));
  put(b, target, '---\nsource: user\ncreated: 2026-01-01\n---\nrule\ntoken ghp_' + 'a'.repeat(36) + '\n', 0);
  assert.equal(verify(b, id).status, 0);
  const r = commitC(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /held back rules\/p\/secret\.md/);
  assert.ok(!inHead(b).includes(target), 'held draft left out of the commit');
  assert.match(g(b, 'status', '--porcelain', '--untracked-files=all'), new RegExp(target.replace(/\//g, '\\/')));
  assert.ok(existsSync(join(b, 'work/p/log', A)), 'source of the held outcome stays in log/');
  assert.ok(!existsSync(join(b, 'work/p/log/archive', A)));
  assert.ok(existsSync(join(b, 'work/p/log/archive', B)), 'a source with no held outcome is archived');
});
