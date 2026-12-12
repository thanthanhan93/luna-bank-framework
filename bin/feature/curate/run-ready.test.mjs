import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runT, flow, verify, put, KN, rep, putIn } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';

for (const state of ['failed', 'running']) {
  test(`apply and commit AP1: a ${state} run is refused, no apply.json and no committed.txt`, () => {
    const { b, id, d } = flow();
    put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
    assert.equal(verify(b, id).status, 0);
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

test('apply AP1: a ready run is applied', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  putIn(runFiles(d).status, JSON.stringify({ state: 'ready', project: 'p', at: Date.now() }));
  const a = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none');
  assert.equal(a.status, 0, a.stderr);
  assert.ok(existsSync(runFiles(d).apply), 'apply.json written');
});

for (const sub of ['apply', 'commit']) {
  test(`${sub} AP1: a garbled status.json is refused, a run without status.json stays allowed`, () => {
    const { b, id, d } = flow();
    put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', {});
    assert.equal(verify(b, id).status, 0);
    putIn(runFiles(d).status, '{"state": "rea');
    const r = runT(b, 'curate', sub, '--run', id, '--yes', 'none');
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, new RegExp(`run ${id} .*status\\.json`));
    assert.equal(existsSync(join(d, sub === 'apply' ? 'apply.json' : 'committed.txt')), false);
    rmSync(runFiles(d).status);
    const ok = runT(b, 'curate', sub, '--run', id, '--yes', 'none');
    assert.doesNotMatch(ok.stderr, /status\.json|not ready/, ok.stderr);
    if (sub === 'apply') assert.equal(ok.status, 0, ok.stderr);
  });
}
