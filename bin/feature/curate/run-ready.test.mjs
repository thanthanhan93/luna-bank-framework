import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runT, flow, verify, putIn } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';

for (const state of ['failed', 'running']) {
  test(`apply and commit AP1: a ${state} run with non-skip draft is refused, no apply.json and no committed.txt`, () => {
    const { b, id, d } = flow();
    assert.equal(verify(b, id).status, 0);
    putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/r.md' }]));
    putIn(runFiles(d).status, JSON.stringify({ state, project: 'p', step: 'verify', at: Date.now() }));
    const a = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
    assert.notEqual(a.status, 0, a.stdout);
    assert.match(a.stderr, new RegExp(`run ${id} is ${state}, not ready`));
    assert.equal(existsSync(runFiles(d).apply), false);
    const c = runT(b, 'curate', 'commit', '--run', id);
    assert.notEqual(c.status, 0, c.stdout);
    assert.equal(existsSync(runFiles(d).committed), false);
  });
}

test('apply and commit LBF-337: a running run with 0 non-skip drafts allows apply --yes none and commit, refuses apply --yes 1', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/r.md', claims: ['2026-01-01-0100-a.md:8'], skip: 'covered', reason: 'dup' }]));
  putIn(runFiles(d).status, JSON.stringify({ state: 'running', project: 'p', step: 'verify', at: Date.now() }));
  const bad = runT(b, 'curate', 'apply', '--run', id, '--yes', '1');
  assert.notEqual(bad.status, 0, bad.stdout);
  assert.match(bad.stderr, new RegExp(`run ${id} is running, not ready`));
  assert.equal(existsSync(runFiles(d).apply), false);
  const a = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(a.status, 0, a.stderr);
  assert.ok(existsSync(runFiles(d).apply), 'apply.json written');
  const c = runT(b, 'curate', 'commit', '--run', id);
  assert.equal(c.status, 0, c.stderr);
  assert.ok(existsSync(runFiles(d).committed), 'committed.txt written');
});

test('apply LBF-337: a running run without verify/summary.txt refuses apply --yes none even when drafts.json is absent', () => {
  const { b, id, d } = flow();
  const origDrafts = readFileSync(runFiles(d).drafts, 'utf8');
  rmSync(runFiles(d).drafts, { force: true });
  assert.equal(existsSync(runFiles(d).summary), false);
  assert.equal(existsSync(runFiles(d).drafts), false);
  putIn(runFiles(d).status, JSON.stringify({ state: 'running', project: 'p', step: 'draft', at: Date.now() }));
  const bad = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.notEqual(bad.status, 0, bad.stdout);
  assert.match(bad.stderr, new RegExp(`run ${id} is running, not ready`));
  assert.equal(existsSync(runFiles(d).apply), false);
  putIn(runFiles(d).drafts, origDrafts);
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/r.md', claims: ['2026-01-01-0100-a.md:8'], skip: 'covered', reason: 'dup' }]));
  assert.ok(existsSync(runFiles(d).summary), 'verify/summary.txt written');
  const ok = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(existsSync(runFiles(d).apply), 'apply.json written');
});

test('apply and commit LBF-355: a run that failed only at commit with 0 non-skip drafts finishes apply --yes none and commit', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).status, JSON.stringify({ state: 'failed', project: 'p', step: 'commit', error: 'no commit with run: ' + id, at: Date.now() }));
  const a = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(a.status, 0, a.stderr);
  assert.ok(existsSync(runFiles(d).apply), 'apply.json written');
  const c = runT(b, 'curate', 'commit', '--run', id);
  assert.equal(c.status, 0, c.stderr);
  assert.ok(existsSync(runFiles(d).committed), 'committed.txt written');
});

test('apply and commit LBF-355: a failed run at another step (verify) and a failed-at-commit run with a non-skip draft stay refused', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).status, JSON.stringify({ state: 'failed', project: 'p', step: 'verify', at: Date.now() }));
  const a = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.notEqual(a.status, 0, a.stdout);
  assert.match(a.stderr, new RegExp(`run ${id} is failed, not ready`));
  const c = runT(b, 'curate', 'commit', '--run', id);
  assert.notEqual(c.status, 0, c.stdout);
  assert.equal(existsSync(runFiles(d).apply), false);
  assert.equal(existsSync(runFiles(d).committed), false);
  const f = flow();
  assert.equal(verify(f.b, f.id).status, 0);
  putIn(runFiles(f.d).drafts, JSON.stringify([{ target: 'rules/p/r.md' }]));
  putIn(runFiles(f.d).status, JSON.stringify({ state: 'failed', project: 'p', step: 'commit', at: Date.now() }));
  const a2 = runT(f.b, 'curate', 'apply', '--run', f.id, '--yes', 'none');
  assert.notEqual(a2.status, 0, a2.stdout);
  assert.match(a2.stderr, new RegExp(`run ${f.id} is failed, not ready`));
  const c2 = runT(f.b, 'curate', 'commit', '--run', f.id);
  assert.notEqual(c2.status, 0, c2.stdout);
  assert.equal(existsSync(runFiles(f.d).committed), false);
});

test('apply AP1: a ready run is applied', () => {
  const { b, id, d } = flow();
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).status, JSON.stringify({ state: 'ready', project: 'p', at: Date.now() }));
  const a = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(a.status, 0, a.stderr);
  assert.ok(existsSync(runFiles(d).apply), 'apply.json written');
});

for (const sub of ['apply', 'commit']) {
  test(`${sub} AP1: a garbled status.json and a missing status.json are both refused`, () => {
    const { b, id, d } = flow();
    assert.equal(verify(b, id).status, 0);
    putIn(runFiles(d).status, '{"state": "rea');
    const r = runT(b, 'curate', sub, '--run', id, '--yes', 'none');
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, new RegExp(`run ${id} .*status\\.json`));
    assert.equal(existsSync(join(d, sub === 'apply' ? 'apply.json' : 'committed.txt')), false);
    rmSync(runFiles(d).status);
    const m = runT(b, 'curate', sub, '--run', id, '--yes', 'none');
    assert.notEqual(m.status, 0, m.stdout);
    assert.match(m.stderr, new RegExp(`run ${id} is without status\\.json, not ready`));
    assert.equal(existsSync(join(d, sub === 'apply' ? 'apply.json' : 'committed.txt')), false);
  });
}
