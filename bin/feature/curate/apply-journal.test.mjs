import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync, readdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runT, put, flow, g, putIn } from '../../testkit.mjs';
import { readJson } from '../../infra/util.mjs';
import { publishNew } from './publish.mjs';
import { fromProblem } from './verify.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';

/** @param {string} f */
const rj = f => (existsSync(f) ? readJson(f) : null);

/**
 * @param {(f: ReturnType<typeof flow>) => Array<{ target: string, [k: string]: unknown }>} make
 * @param {(b: string) => void} [pre]
 */
function staged(make, pre) {
  const f = flow(pre);
  const uf = join(f.d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...rj(uf), staged: true }));
  const add = make(f);
  putIn(runFiles(f.d).drafts, JSON.stringify([...(rj(runFiles(f.d).drafts) || []), ...add]));
  for (const x of add) { putIn(runFiles(f.d).draftFile(x.target), `body ${x.target}\n`); }
  return f;
}
/** @param {string} d */
const units = d => rj(join(d, 'units.json')).units.map((/** @type {{ log: string }} */ u) => u.log);
/** @param {{ stdout: string }} r */
const dropLines = r => r.stdout.split('\n').filter((/** @type {string} */ l) => l.startsWith('dropped '));

test('apply: a later --show and --yes keep the rule this run wrote (no self target-changed drop)', () => {
  const { b, id, d, A } = staged(({ A }) => [{ target: 'rules/p/new-a.md', summary: 's', quote: 'q', claims: [`${A}:2:1`] }]);
  const before = units(d);
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--yes', '1').status, 0);
  for (let i = 0; i < 3; i++) {
    const s = runT(b, 'curate', 'apply', '--run', id, '--show');
    assert.deepEqual(dropLines(s), [], s.stdout);
    const y = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(y.status, 0, y.stderr);
    assert.deepEqual(dropLines(y), []);
  }
  assert.equal(rj(runFiles(d).dropped), null);
  assert.deepEqual(units(d), before);
  assert.ok(units(d).includes(A));
  assert.deepEqual(rj(runFiles(d).apply).applied.map((/** @type {{ target: string }} */ a) => a.target), ['rules/p/new-a.md']);
});

test('apply: a real write failure mid-loop keeps landed rules as applied; retries converge', () => {
  const { b, id, d } = staged(({ A, B }) => [
    { target: 'rules/p/first.md', summary: 's', quote: 'q', claims: [`${A}:2:1`] },
    { target: 'rules/q/second.md', summary: 's', quote: 'q', claims: [`${B}:2:1`] },
  ]);
  const locked = join(b, 'rules/q');
  mkdirSync(locked, { recursive: true });
  chmodSync(locked, 0o500);
  try {
    for (let i = 0; i < 3; i++) {
      const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1,2');
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /EACCES/);
      assert.deepEqual(dropLines(r), []);
      assert.ok(existsSync(join(b, 'rules/p/first.md')));
      assert.deepEqual(rj(runFiles(d).apply).applied.map((/** @type {{ target: string }} */ a) => a.target), ['rules/p/first.md']);
      assert.ok(!existsSync(runFiles(d).applyPending));
    }
  } finally { chmodSync(locked, 0o700); }
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1,2');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(dropLines(r), []);
  assert.equal(rj(runFiles(d).dropped), null);
  assert.deepEqual(rj(runFiles(d).apply).applied.map((/** @type {{ target: string }} */ a) => a.target).sort(), ['rules/p/first.md', 'rules/q/second.md']);
  const stray = g(b, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(l => /\.curate-|\.moving/.test(l));
  assert.deepEqual(stray, []);
});

test('apply --yes: numbers from --show refuse when the draft list changed since', () => {
  /** @param {string} bb */
  const pre = bb => { put(bb, 'rules/p/one.md', 'one\n'); g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'one'); };
  const { b, id, d } = staged(({ A }) => ['one', 'two', 'three'].map(n => ({ target: `rules/p/${n}.md`, summary: n, quote: 'q', claims: [`${A}:2:1`] })), pre);
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--show').status, 0);
  put(b, 'rules/p/one.md', 'one edited by other session\n'); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'other');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '2', '--decline-reasons', '{"1":"no"}');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /drafts changed since --show; rerun --show/);
  assert.ok(!existsSync(join(b, 'rules/p/two.md')) && !existsSync(join(b, 'rules/p/three.md')));
  assert.equal(rj(runFiles(d).apply), null);
  const s = runT(b, 'curate', 'apply', '--run', id, '--show');
  assert.match(s.stdout, /^1\. NEW rules\/p\/two\.md$/m);
  assert.equal(runT(b, 'curate', 'apply', '--run', id, '--yes', '2', '--decline-reasons', '{"1":"no"}').status, 0);
  const aj = rj(runFiles(d).apply);
  assert.deepEqual(aj.applied.map((/** @type {{ target: string }} */ a) => a.target), ['rules/p/three.md']);
  assert.deepEqual(aj.declined.map((/** @type {{ shownAt?: number, appliedAt?: number, [k: string]: unknown }} */ e) => { const x = { ...e }; delete x.shownAt; delete x.appliedAt; return x; }), [{ target: 'rules/p/two.md', reason: 'no' }]);
});

/** @param {string} [content] @returns {(bb: string) => void} */
const movePre = (content = 'old body\n') => bb => { put(bb, 'rules/p/old.md', content); g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'old'); };
/** @param {{ A: string }} x */
const moveDraft = ({ A }) => [{ target: 'rules/global/new.md', from: 'rules/p/old.md', summary: 's', quote: 'q', claims: [`${A}:2:1`] }];

test('apply --yes: an approved move writes the target and removes an unchanged from', () => {
  const { b, id, d } = staged(moveDraft, movePre());
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(readFileSync(join(b, 'rules/global/new.md'), 'utf8'), /body rules\/global\/new\.md/);
  assert.ok(!existsSync(join(b, 'rules/p/old.md')));
  const aj = rj(runFiles(d).apply);
  assert.deepEqual(aj.applied.map((/** @type {{ target: string, from?: string }} */ a) => [a.target, a.from]), [['rules/global/new.md', 'rules/p/old.md']]);
  assert.equal(aj.fromKept, undefined);
});

test('apply --yes: a move keeps a from edited after run start and reports from-kept', () => {
  const { b, id, d } = staged(moveDraft, movePre());
  put(b, 'rules/p/old.md', 'edited meanwhile\n');
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(b, 'rules/global/new.md')));
  assert.equal(readFileSync(join(b, 'rules/p/old.md'), 'utf8'), 'edited meanwhile\n');
  assert.deepEqual(rj(runFiles(d).apply).fromKept, [{ from: 'rules/p/old.md', target: 'rules/global/new.md', reason: 'changed' }]);
  assert.match(r.stdout, /from-kept rules\/p\/old\.md: changed/);
  const f = readFindings(d).filter(x => x.step === 'apply' && x.severity === 'warn');
  assert.deepEqual(f.map(x => [x.target, x.message]), [['rules/global/new.md', 'from-kept rules/p/old.md: changed']]);
});

test('apply --yes: a move whose from removal fails resumes on retry without losing either file', () => {
  const { b, id, d } = staged(moveDraft, movePre());
  chmodSync(join(b, 'rules/p'), 0o500);
  try {
    const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(existsSync(join(b, 'rules/p/old.md')) && existsSync(join(b, 'rules/global/new.md')));
  } finally { chmodSync(join(b, 'rules/p'), 0o700); }
  for (let i = 0; i < 2; i++) {
    const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(dropLines(r), []);
  }
  assert.ok(!existsSync(join(b, 'rules/p/old.md')));
  assert.ok(existsSync(join(b, 'rules/global/new.md')));
  assert.deepEqual(rj(runFiles(d).apply).applied.map((/** @type {{ target: string }} */ a) => a.target), ['rules/global/new.md']);
});

test('apply --yes: a case-only move on a case-insensitive volume never loses the file', (t) => {
  const probe = mkdtempSync(join(tmpdir(), 'ci-'));
  writeFileSync(join(probe, 'A'), 'x');
  if (!existsSync(join(probe, 'a'))) return t.skip('case-sensitive volume');
  const { b, id } = staged(({ A }) => [{ target: 'rules/p/foo.md', from: 'rules/p/Foo.md', summary: 's', quote: 'q', claims: [`${A}:2:1`] }],
    (/** @type {string} */ bb) => { put(bb, 'rules/p/Foo.md', 'old\n'); g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'Foo'); });
  const prob = fromProblem(b, 'rules/p/Foo.md', 'rules/p/foo.md');
  assert.ok(prob);
  assert.match(prob, /same file as the draft target/);
  const r = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(readdirSync(join(b, 'rules/p')), ['Foo.md']);
  assert.equal(readFileSync(join(b, 'rules/p/Foo.md'), 'utf8'), 'old\n');
});

test('publishNew: refuses a NEW target another writer created, leaving its bytes and no temp file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pub-')), tmp = join(dir, 'tmp');
  writeFileSync(join(dir, 'x.md'), 'theirs\n');
  assert.throws(() => publishNew(join(dir, 'x.md'), 'ours\n', tmp), { code: 'EEXIST' });
  assert.equal(readFileSync(join(dir, 'x.md'), 'utf8'), 'theirs\n');
  assert.deepEqual(readdirSync(dir).sort(), ['tmp', 'x.md']);
  assert.deepEqual(readdirSync(tmp), []);
  publishNew(join(dir, 'y.md'), 'ours\n', tmp);
  assert.equal(readFileSync(join(dir, 'y.md'), 'utf8'), 'ours\n');
});
