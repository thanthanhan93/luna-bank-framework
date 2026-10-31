// Tests for background-curate run state: status.json, runState, openRuns (Task 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { writeStatus, readStatus, runState, openRuns } from './curate-runs.mjs';
import { tmp } from './testkit.mjs';
import { writeJson } from './util.mjs';

const H = 36e5, D = 864e5;
const mkrun = (cache, id, { project = 'p', status, committed, units = true } = {}) => {
  const d = join(cache, id);
  mkdirSync(d, { recursive: true });
  if (units) writeJson(join(d, 'units.json'), { project, files: { 'a.md': 'h' } });
  if (status) writeJson(join(d, 'status.json'), { project, ...status });
  if (committed) writeFileSync(join(d, 'committed.txt'), 'x');
  return d;
};

test('runState: no status.json is a legacy run (null)', () => {
  assert.equal(runState(mkrun(tmp(), 'r1')), null);
});

test('runState: ready, reviewed, expired', () => {
  const c = tmp(), now = Date.now();
  assert.equal(runState(mkrun(c, 'r1', { status: { state: 'ready', at: now } }), now), 'ready');
  assert.equal(runState(mkrun(c, 'r2', { status: { state: 'ready', at: now }, committed: true }), now), 'reviewed');
  assert.equal(runState(mkrun(c, 'r3', { status: { state: 'ready', at: now - 8 * D } }), now), 'expired');
});

test('runState: running past RUN_STALE_MS is failed; fresh running stays running; failed is failed', () => {
  const c = tmp(), now = Date.now();
  assert.equal(runState(mkrun(c, 'r1', { status: { state: 'running', at: now - 3 * H } }), now), 'failed');
  assert.equal(runState(mkrun(c, 'r2', { status: { state: 'running', at: now - H } }), now), 'running');
  assert.equal(runState(mkrun(c, 'r3', { status: { state: 'failed', step: 'extract', at: now } }), now), 'failed');
});

test('writeStatus / readStatus: round trip adds at; invalid or missing reads null', () => {
  const d = mkrun(tmp(), 'r1'), before = Date.now();
  assert.equal(readStatus(d), null);
  writeStatus(d, { state: 'running', project: 'p', step: 'extract' });
  const s = readStatus(d);
  assert.deepEqual({ state: s.state, project: s.project, step: s.step }, { state: 'running', project: 'p', step: 'extract' });
  assert.ok(s.at >= before && s.at <= Date.now());
  writeFileSync(join(d, 'status.json'), '{bad');
  assert.equal(readStatus(d), null);
});

test('openRuns: only running/ready runs with units.json, with project and files', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'run', { status: { state: 'running', at: now } });
  mkrun(c, 'rdy', { project: 'q', status: { state: 'ready', at: now } });
  mkrun(c, 'bad', { status: { state: 'failed', at: now } });
  mkrun(c, 'rev', { status: { state: 'ready', at: now }, committed: true });
  mkrun(c, 'old', { status: { state: 'running', at: now - 3 * H } });
  mkrun(c, 'leg');
  mkrun(c, 'nou', { status: { state: 'running', at: now }, units: false });
  const got = openRuns(c, now).sort((a, b) => a.run.localeCompare(b.run));
  assert.deepEqual(got.map(r => [r.run, r.project, r.state, r.files]), [['rdy', 'q', 'ready', ['a.md']], ['run', 'p', 'running', ['a.md']]]);
  assert.equal(got[0].dir, join(c, 'rdy'));
  assert.deepEqual(openRuns(join(c, 'missing'), now), []);
});
