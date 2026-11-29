import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmp, PROP_SEED, PROP_ITERS, makeRng, propMsg, genProjectName, genTimestampDate } from '../testkit.mjs';

const runMod = process.env.BANK_PROP_OVERRIDE
  ? await import(pathToFileURL(process.env.BANK_PROP_OVERRIDE).href)
  : await import('./run.mjs');
const { RUN_RE, runProject, runDate, runDir, unitsPath, runStamp, newRunId, runExists, readUnits, writeUnits } = runMod;

test('RUN_RE: accepts <yyyymmdd>-<hhmmss>-<project>[-n], rejects anything else', () => {
  for (const ok of ['20261031-120000-p', '20261031-120000-my.proj-2', '20261031-120000-a_b-c.d', '20261031-120000-p-12'])
    assert.ok(RUN_RE.test(ok), ok);
  for (const bad of ['', 'p', '2026103-120000-p', '20261031-12000-p', '20261031-120000-', '20261031-120000--p', '20261031-120000-.p', '../20261031-120000-p', '20261031-120000-p/x', 'x20261031-120000-p', '20261031-120000-p\n'])
    assert.ok(!RUN_RE.test(bad), JSON.stringify(bad));
});

test('runDir / unitsPath: hang off <bank>/.cache/curate', () => {
  assert.equal(runDir('/b', '20261031-120000-p'), '/b/.cache/curate/20261031-120000-p');
  assert.equal(unitsPath('/b', '20261031-120000-p'), '/b/.cache/curate/20261031-120000-p/units.json');
});

test('runStamp: yyyymmdd-hhmmss in UTC, no millis', () => {
  assert.equal(runStamp(new Date('2026-10-31T19:46:52.789Z')), '20261031-194652');
});

test('newRunId: <stamp>-<project>; a taken id gets -2, then -3', () => {
  const b = tmp();
  assert.equal(newRunId(b, '20261031-120000', 'p'), '20261031-120000-p');
  mkdirSync(runDir(b, '20261031-120000-p'), { recursive: true });
  assert.equal(newRunId(b, '20261031-120000', 'p'), '20261031-120000-p-2');
  mkdirSync(runDir(b, '20261031-120000-p-2'));
  assert.equal(newRunId(b, '20261031-120000', 'p'), '20261031-120000-p-3');
  assert.equal(newRunId(b, '20261031-120000', 'q'), '20261031-120000-q');
  assert.equal(newRunId(b, '20261031-120001', 'p'), '20261031-120001-p');
  for (const id of ['20261031-120000-p', '20261031-120000-p-2', '20261031-120000-p-3']) assert.ok(RUN_RE.test(id), id);
});

test('units.json: write then read round trip; exact field order and 1-space JSON', () => {
  const b = tmp(), run = '20261031-120000-p';
  const u = { project: 'p', run, batch: 3, budget: 40000, batches: [[0]], units: [{ log: 'a.md', stub: null }], noise: ['n.md'], started: 1700000000000, startCommit: 'abc' };
  assert.ok(!runExists(b, run));
  writeUnits(b, run, /** @type {Parameters<typeof writeUnits>[2]} */ ({ startCommit: 'abc', started: 1700000000000, noise: ['n.md'], units: [{ log: 'a.md', stub: null }], batch: 3, budget: 40000, batches: [[0]], project: 'p' }));
  assert.ok(runExists(b, run));
  assert.deepEqual(readUnits(b, run), u);
  assert.equal(readFileSync(unitsPath(b, run), 'utf8'), JSON.stringify(u, null, 1) + '\n');
  assert.deepEqual(Object.keys(readUnits(b, run)), ['project', 'run', 'batch', 'budget', 'batches', 'units', 'noise', 'started', 'startCommit']);
});

test('runExists: needs a well-formed id and a units.json', () => {
  const b = tmp();
  mkdirSync(runDir(b, '20261031-120000-p'), { recursive: true });
  assert.ok(!runExists(b, '20261031-120000-p'));
  mkdirSync(join(b, '.cache/curate/bad'), { recursive: true });
  writeUnits(b, 'bad', /** @type {Parameters<typeof writeUnits>[2]} */ (/** @type {unknown} */ ({ project: 'p', run: 'bad' })));
  assert.ok(!runExists(b, 'bad'));
  assert.ok(!runExists(b, ''));
});

test('writeUnits: staged appended last only when given', () => {
  const b = tmp(), run = '20261031-120000-p', base = { project: 'p', batch: null, budget: 1, batches: [], units: [], noise: [], started: 1, startCommit: 'a' };
  writeUnits(b, run, /** @type {Parameters<typeof writeUnits>[2]} */ (base));
  assert.ok(!('staged' in readUnits(b, run)));
  writeUnits(b, run, { ...base, staged: true });
  assert.equal(Object.keys(readUnits(b, run)).at(-1), 'staged');
  assert.equal(readUnits(b, run).staged, true);
});

test('property: runProject recovers valid project name from stamp-project', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const d = genTimestampDate(rng);
    const stamp = runStamp(d);
    const project = genProjectName(rng, { noTrailingDashNum: true });
    const runId = `${stamp}-${project}`;
    assert.equal(runProject(runId), project, propMsg(PROP_SEED, i, { runId, project }, 'runProject mismatch'));
  }
});

test('property: RUN_RE accepts newRunId-shaped ids', () => {
  const rng = makeRng(PROP_SEED);
  const b = tmp();
  for (let i = 0; i < PROP_ITERS; i++) {
    const stamp = runStamp(genTimestampDate(rng));
    const project = genProjectName(rng, { noTrailingDashNum: false });
    const id = newRunId(b, stamp, project);
    assert.equal(RUN_RE.test(id), true, propMsg(PROP_SEED, i, id, 'RUN_RE rejected newRunId'));
  }
});

test('property: runDate(runStamp(d)) recovers d within 1s', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const d = genTimestampDate(rng);
    const stamp = runStamp(d);
    const recovered = runDate(stamp);
    assert.ok(recovered instanceof Date, propMsg(PROP_SEED, i, { d: d.toISOString(), stamp }, 'runDate returned null'));
    const diff = Math.abs(recovered.getTime() - d.getTime());
    assert.ok(diff < 1000, propMsg(PROP_SEED, i, { d: d.toISOString(), stamp, diff }, 'delta >= 1000ms'));
  }
});
