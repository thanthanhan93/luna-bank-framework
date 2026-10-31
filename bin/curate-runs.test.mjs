// Tests for background-curate run state: status.json, runState, openRuns (Task 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, mkdirSync, utimesSync } from 'node:fs';
import { tmp, mkbank, put } from './testkit.mjs';
import { writeJson } from './util.mjs';

// One fixture bank per file: logs.mjs pins BANK from MEMORY_BANK at first import (gate counts the bank's logs).
const bank = mkbank();
process.env.MEMORY_BANK = bank;
const { writeStatus, readStatus, runState, openRuns, takeLock, releaseLock, gate, FAILED_COOLDOWN_MS, LOCK_STALE_MS, RUN_STALE_MS, noticeRun, appendAgentRow, readAgentRows, runCounts } = await import('./curate-runs.mjs');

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

const logs = (proj, n) => { for (let i = 0; i < n; i++) put(bank, `work/${proj}/log/2026-01-0${i + 1}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`); };
const yes = () => true;

test('LOCK_STALE_MS is RUN_STALE_MS (one constant)', () => {
  assert.equal(LOCK_STALE_MS, RUN_STALE_MS);
});

test('takeLock: second taker loses until released; stale lock (3 h) is reclaimed', () => {
  const c = tmp();
  assert.equal(takeLock(c), true);
  assert.equal(takeLock(c), false);
  releaseLock(c);
  assert.equal(takeLock(c), true);
  const t = (Date.now() - 3 * H) / 1000;
  utimesSync(join(c, 'bg.lock'), t, t);
  assert.equal(takeLock(c), true);
});

test('gate: ok holds the lock; second call locked; release frees it', () => {
  logs('g1', 5);
  const c = tmp();
  assert.deepEqual(gate({ project: 'g1', cacheDir: c, which: yes }), { ok: true });
  assert.deepEqual(gate({ project: 'g1', cacheDir: c, which: yes }), { ok: false, reason: 'locked' });
  releaseLock(c);
  assert.deepEqual(gate({ project: 'g1', cacheDir: c, which: yes }), { ok: true });
});

test('gate: no-claude and below-threshold', () => {
  logs('g2', 5); logs('g3', 4);
  assert.deepEqual(gate({ project: 'g2', cacheDir: tmp(), which: () => false }), { ok: false, reason: 'no-claude' });
  assert.deepEqual(gate({ project: 'g3', cacheDir: tmp(), which: yes }), { ok: false, reason: 'below-threshold' });
});

test('gate: running run of another project, any unreviewed ready run, expired ready run', () => {
  logs('g4', 5);
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'running', at: now } });
  assert.deepEqual(gate({ project: 'g4', cacheDir: c, which: yes }), { ok: false, reason: 'running' });
  c = tmp();
  mkrun(c, 'r', { project: 'g4', status: { state: 'ready', at: now } });
  assert.deepEqual(gate({ project: 'g4', cacheDir: c, which: yes }), { ok: false, reason: 'unreviewed' });
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'ready', at: now } });
  assert.deepEqual(gate({ project: 'g4', cacheDir: c, which: yes }), { ok: false, reason: 'unreviewed' });
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'ready', at: now - 8 * D } });
  assert.deepEqual(gate({ project: 'g4', cacheDir: c, which: yes }), { ok: true });
});

test('gate: a failed run of the project within FAILED_COOLDOWN_MS blocks with cooldown; older or other-project failures do not', () => {
  logs('g5', 5);
  const now = Date.now();
  assert.equal(FAILED_COOLDOWN_MS, 6 * H);
  let c = tmp();
  mkrun(c, 'r', { project: 'g5', status: { state: 'failed', step: 'extract', at: now - H } });
  const g = gate({ project: 'g5', cacheDir: c, which: yes, now });
  assert.equal(g.ok, false);
  assert.equal(g.reason, 'cooldown');
  assert.equal(g.step, 'extract');
  assert.equal(g.until, now - H + FAILED_COOLDOWN_MS);
  c = tmp();
  mkrun(c, 'r', { project: 'g5', status: { state: 'failed', step: 'extract', at: now - 7 * H } });
  assert.deepEqual(gate({ project: 'g5', cacheDir: c, which: yes, now }), { ok: true });
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'failed', step: 'extract', at: now - H } });
  assert.deepEqual(gate({ project: 'g5', cacheDir: c, which: yes, now }), { ok: true });
});

test('noticeRun: ready run is returned with its run id and status', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { status: { state: 'ready', counts: { drafts: 2, updates: 1, newNotes: 3 }, at: now } });
  const n = noticeRun(c, 'p', now);
  assert.equal(n.run, 'r1');
  assert.equal(n.status.state, 'ready');
  assert.deepEqual(n.status.counts, { drafts: 2, updates: 1, newNotes: 3 });
});

test('noticeRun: reviewed, expired, running, legacy, other project and old failed runs give null', () => {
  const now = Date.now();
  const only = (id, o) => { const c = tmp(); mkrun(c, id, o); return noticeRun(c, 'p', now); };
  assert.equal(only('r1', { status: { state: 'ready', at: now }, committed: true }), null);
  assert.equal(only('r1', { status: { state: 'ready', at: now - 8 * D } }), null);
  assert.equal(only('r1', { status: { state: 'running', at: now } }), null);
  assert.equal(only('r1', {}), null);
  assert.equal(only('r1', { project: 'q', status: { state: 'ready', at: now } }), null);
  assert.equal(only('r1', { status: { state: 'failed', step: 'write', at: now - 8 * D } }), null);
  assert.equal(noticeRun(join(tmp(), 'missing'), 'p', now), null);
});

test('noticeRun: recent failed run is returned; the newest of two runs wins', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { status: { state: 'ready', at: now } });
  mkrun(c, 'r2', { status: { state: 'ready', at: now } });
  assert.equal(noticeRun(c, 'p', now).run, 'r2');
  mkrun(c, 'r3', { status: { state: 'failed', step: 'write', at: now - 2 * D } });
  const n = noticeRun(c, 'p', now);
  assert.equal(n.run, 'r3');
  assert.equal(n.status.state, 'failed');
  assert.equal(n.status.step, 'write');
});

test('appendAgentRow / readAgentRows: round trip adds at; missing file and bad lines read as none', () => {
  const d = tmp();
  assert.deepEqual(readAgentRows(d), []);
  appendAgentRow(d, { role: 'writer', ok: true, in: 1 });
  writeFileSync(join(d, 'agents.jsonl'), '{bad\n', { flag: 'a' });
  appendAgentRow(d, { role: 'extractor', ok: false, in: null });
  const r = readAgentRows(d);
  assert.deepEqual(r.map(x => [x.role, x.ok, x.in]), [['writer', true, 1], ['extractor', false, null]]);
  assert.equal(typeof r[0].at, 'number');
});

test('runCounts: current schema counts every outcome; background mode from status.json', () => {
  const d = tmp();
  writeJson(join(d, 'units.json'), { project: 'p', started: 5, units: [{ log: 'a.md', stub: 's1.md' }, { log: 'b.md', stub: null }, { log: 's2.md', stub: null, orphan: true }], noise: ['n.md'] });
  writeJson(join(d, 'claims-fact.json'), [{}, {}, {}]);
  writeJson(join(d, 'claims-lesson.json'), [{}]);
  writeJson(join(d, 'drops.json'), [{}, {}]);
  writeJson(join(d, 'writer', 'manifest.json'), [{ status: 'new' }, { status: 'updated' }, { status: 'skip' }, { status: 'skip' }]);
  writeJson(join(d, 'drafts.json'), [{ target: 'rules/p/x.md' }, { skip: true }]);
  writeJson(join(d, 'apply.json'), { applied: [{ target: 'rules/p/x.md', kind: 'rule' }, { target: 'knowledge/p/n.md', kind: 'note' }], declined: [{ target: 'rules/p/y.md' }], vetoed: [] });
  writeJson(join(d, 'status.json'), { state: 'ready' });
  writeFileSync(join(d, 'committed.txt'), 'abc');
  assert.deepEqual(runCounts(d), { project: 'p', started: 5, mode: 'background', units: 3, logs: 2, stubs: 2, noise: 1, facts: 3, lessons: 1, drops: 2,
    notesNew: 1, notesUpdated: 1, notesSkipped: 2, drafts: 1, draftsSkipped: 1, applied: 2, rulesApplied: 1, declined: 1, vetoed: 0, committed: true, partial: false });
});

test('runCounts: old schema and missing files read null, partial; older apply.json array is counted', () => {
  const d = tmp();
  writeJson(join(d, 'units.json'), { project: 'p', units: [{ log: 'a.md', stub: null }] });
  writeJson(join(d, 'apply.json'), [{ target: 'rules/p/x.md', outcome: 'written' }, { target: 'knowledge/p/n.md', outcome: 'written' }, { target: 'rules/p/y.md', outcome: 'declined' }]);
  const c = runCounts(d);
  assert.equal(c.partial, true);
  assert.equal(c.mode, 'manual');
  assert.equal(c.facts, null);
  assert.equal(c.notesNew, null);
  assert.equal(c.drafts, null);
  assert.deepEqual([c.applied, c.rulesApplied, c.declined, c.vetoed], [2, 1, 1, null]);
  assert.equal(runCounts(join(d, 'nope')).units, null);
});
