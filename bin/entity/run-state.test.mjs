import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, mkdirSync, existsSync, utimesSync } from 'node:fs';
import { tmp } from '../testkit.mjs';
import { writeJson } from '../infra/util.mjs';
import { writeStatus, readStatus, statusUnreadable, runState, openRuns, recentFailure, pruneRuns, noticeRun, readyRuns, ERROR_MAX, failClass, appendRunEnd, costText, readRunEnds, lastCurateAt, infraBreaker, READY_NOTICE_TAIL } from './run-state.mjs';
import { cfgDefault, DAY_MS } from '../infra/config.mjs';
const FAILED_COOLDOWN_MS = cfgDefault('curate.failed_cooldown_ms'), PRUNE_AFTER_MS = cfgDefault('curate.prune_days') * DAY_MS;
import { runFiles } from './run.mjs';
import { putIn } from '../testkit.mjs';
import { isLockHeld, lockPath } from '../infra/lock.mjs';

const H = 36e5, D = 864e5;
/**
 * @param {string} cache
 * @param {string} id
 * @param {{ project?: string, status?: Record<string, unknown>, committed?: boolean, units?: boolean }} [opts]
 */
const mkrun = (cache, id, { project = 'p', status, committed, units = true } = {}) => {
  const d = join(cache, id);
  mkdirSync(d, { recursive: true });
  if (units) writeJson(join(d, 'units.json'), { project, units: [{ log: 'a.md', stub: null }], noise: [] });
  if (status) writeJson(runFiles(d).status, { project, ...status });
  if (committed) putIn(runFiles(d).committed, 'x');
  return d;
};

test('runState: no status.json is a legacy run (null)', () => {
  assert.equal(runState(mkrun(tmp(), 'r1')), null);
});

test('runState: ready, reviewed, closed; a ready run 40 days old is still ready', () => {
  const c = tmp(), now = Date.now();
  assert.equal(runState(mkrun(c, 'r1', { status: { state: 'ready', at: now } }), now), 'ready');
  assert.equal(runState(mkrun(c, 'r2', { status: { state: 'ready', at: now }, committed: true }), now), 'reviewed');
  assert.equal(runState(mkrun(c, 'r4', { status: { state: 'closed', at: now }, committed: true }), now), 'closed');
  assert.equal(runState(mkrun(c, 'r3', { status: { state: 'ready', at: now - 40 * D } }), now), 'ready');
});

test('runState: a closed run without committed.txt reads closed; pruneRuns prunes it like a closed run', () => {
  const c = tmp(), now = Date.now();
  const fresh = mkrun(c, 'r5', { status: { state: 'closed', at: now } });
  assert.equal(runState(fresh, now), 'closed');
  assert.equal(existsSync(runFiles(fresh).committed), false);
  const old = mkrun(c, 'r6', { status: { state: 'closed', at: now - PRUNE_AFTER_MS - 1 } });
  pruneRuns(c, now);
  assert.ok(!existsSync(old), 'closed run pruned past the window');
  assert.ok(existsSync(fresh), 'fresh closed run kept');
});

test('runState: running past RUN_FAILED_AFTER_MS is failed; fresh running stays running; failed is failed', () => {
  const c = tmp(), now = Date.now();
  assert.equal(runState(mkrun(c, 'r1', { status: { state: 'running', at: now - 4 * H } }), now), 'failed');
  assert.equal(runState(mkrun(c, 'r2', { status: { state: 'running', at: now - H } }), now), 'running');
  assert.equal(runState(mkrun(c, 'r3', { status: { state: 'failed', step: 'extract', at: now } }), now), 'failed');
});

test('writeStatus / readStatus: round trip adds at; invalid or missing reads null; error is clipped', () => {
  const d = mkrun(tmp(), 'r1'), before = Date.now();
  assert.equal(readStatus(d), null);
  writeStatus(d, { state: 'running', project: 'p', step: 'extract' });
  const s = readStatus(d);
  assert.deepEqual({ state: s.state, project: s.project, step: s.step }, { state: 'running', project: 'p', step: 'extract' });
  assert.ok(s.at >= before && s.at <= Date.now());
  writeStatus(d, { state: 'failed', error: 'x'.repeat(ERROR_MAX + 50) });
  assert.equal(readStatus(d).error.length, ERROR_MAX);
  putIn(runFiles(d).status, '{bad');
  assert.equal(readStatus(d), null);
});

test('statusUnreadable: false when missing or valid object, true when corrupt, primitive, null, or array', () => {
  const d = mkrun(tmp(), 'r1');
  assert.equal(statusUnreadable(d), false);
  writeStatus(d, { state: 'running' });
  assert.equal(statusUnreadable(d), false);
  for (const bad of ['{bad', 'null', '"str"', '[]', '123']) {
    putIn(runFiles(d).status, bad);
    assert.equal(statusUnreadable(d), true, bad);
  }
});

test('runState: exact lock_stale_ms boundary stays running; writeStatus failed without error stamps content class', () => {
  const c = tmp(), now = Date.now(), staleMs = cfgDefault('curate.lock_stale_ms');
  assert.equal(runState(mkrun(c, 'r1', { status: { state: 'running', at: now - staleMs } }), now), 'running');
  const d = mkrun(c, 'r2');
  writeStatus(d, { state: 'failed' });
  assert.equal(readStatus(d).class, 'content');
});

test('runState and isLockHeld share curate.lock_stale_ms: a running run and a pid-less lock of one age turn stale together', () => {
  const c = tmp(), now = Math.floor(Date.now() / 1000) * 1000, staleMs = cfgDefault('curate.lock_stale_ms');
  const lockDir = join(c, 'lock');
  mkdirSync(lockPath(lockDir), { recursive: true });
  for (const [age, run, held] of [[staleMs, 'running', true], [staleMs + 1000, 'failed', false]]) {
    const at = now - Number(age);
    utimesSync(lockPath(lockDir), at / 1000, at / 1000);
    assert.equal(runState(mkrun(c, `r${age}`, { status: { state: 'running', at } }), now), run, `run at age ${age}`);
    assert.equal(isLockHeld(lockDir, now), held, `lock at age ${age}`);
  }
});

test('openRuns: only running/ready runs with units.json; a 40-day-old ready run is listed', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'run', { status: { state: 'running', at: now } });
  mkrun(c, 'rdy', { project: 'q', status: { state: 'ready', at: now } });
  mkrun(c, 'old-rdy', { status: { state: 'ready', at: now - 40 * D } });
  mkrun(c, 'bad', { status: { state: 'failed', at: now } });
  mkrun(c, 'rev', { status: { state: 'ready', at: now }, committed: true });
  mkrun(c, 'old', { status: { state: 'running', at: now - 4 * H } });
  mkrun(c, 'leg');
  mkrun(c, 'nou', { status: { state: 'running', at: now }, units: false });
  const got = openRuns(c, now).sort((a, b) => a.run.localeCompare(b.run));
  assert.deepEqual(got.map(r => [r.run, r.project, r.state, r.files]), [['old-rdy', 'p', 'ready', ['a.md']], ['rdy', 'q', 'ready', ['a.md']], ['run', 'p', 'running', ['a.md']]]);
  assert.equal(got[1].dir, join(c, 'rdy'));
  assert.equal(got[0].manual, false);
  assert.deepEqual(openRuns(join(c, 'missing'), now), []);
});

test('recentFailure: newest failure of the project inside the cooldown; boundary, other project, manual excluded', () => {
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r', { status: { state: 'failed', step: 'extract', at: now - H } });
  assert.deepEqual(recentFailure(c, 'p', now), { step: 'extract', until: now - H + FAILED_COOLDOWN_MS });
  c = tmp();
  mkrun(c, 'r', { status: { state: 'failed', step: 'extract', at: now - FAILED_COOLDOWN_MS } });
  assert.equal(recentFailure(c, 'p', now), null);
  c = tmp();
  mkrun(c, 'r', { project: 'other', status: { state: 'failed', step: 'x', at: now - H } });
  assert.equal(recentFailure(c, 'p', now), null);
  c = tmp();
  mkrun(c, 'r', { status: { state: 'running', manual: true, at: now - 4 * H } });
  assert.equal(recentFailure(c, 'p', now), null);
  assert.equal(recentFailure(join(tmp(), 'missing'), 'p', now), null);
});

test('noticeRun: ready run is returned with its run id and status', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { status: { state: 'ready', counts: { drafts: 2, updates: 1, newNotes: 3 }, at: now } });
  const n = noticeRun(c, 'p', now);
  assert.ok(n);
  assert.equal(n.run, 'r1');
  assert.equal(n.status.state, 'ready');
  assert.deepEqual(n.status.counts, { drafts: 2, updates: 1, newNotes: 3 });
});

test('noticeRun: a ready run 40 days old is still returned', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { status: { state: 'ready', at: now - 40 * D } });
  const n = noticeRun(c, 'p', now);
  assert.ok(n);
  assert.equal(n.run, 'r1');
});

test('noticeRun: reviewed, running, legacy, manual failed and old failed runs give null', () => {
  const now = Date.now();
  /** @param {string} id @param {Parameters<typeof mkrun>[2]} o */
  const only = (id, o) => { const c = tmp(); mkrun(c, id, o); return noticeRun(c, 'p', now); };
  assert.equal(only('r1', { status: { state: 'ready', at: now }, committed: true }), null);
  assert.equal(only('r1', { status: { state: 'running', at: now } }), null);
  assert.equal(only('r1', {}), null);
  assert.equal(only('r1', { status: { state: 'failed', step: 'x', manual: true, at: now } }), null);
  assert.equal(only('r1', { status: { state: 'failed', step: 'write', at: now - 8 * H } }), null);
  assert.equal(noticeRun(join(tmp(), 'missing'), 'p', now), null);
});

test('noticeRun: recent failed run is returned; the newest of two runs wins', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { status: { state: 'ready', at: now } });
  mkrun(c, 'r2', { status: { state: 'ready', at: now } });
  const n0 = noticeRun(c, 'p', now);
  assert.ok(n0);
  assert.equal(n0.run, 'r2');
  mkrun(c, 'r3', { status: { state: 'failed', step: 'write', at: now - 2 * H } });
  const n = noticeRun(c, 'p', now);
  assert.ok(n);
  assert.equal(n.run, 'r3');
  assert.equal(n.status.state, 'failed');
  assert.equal(n.status.step, 'write');
});

test('noticeRun: a newer reviewed run of the project hides an older failed run', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { status: { state: 'failed', step: 'write', at: now - 2 * H } });
  mkrun(c, 'r2', { status: { state: 'ready', at: now - H }, committed: true });
  assert.equal(noticeRun(c, 'p', now), null);
});

test('noticeRun: failed window boundary is FAILED_COOLDOWN_MS, strictly younger', () => {
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r', { status: { state: 'failed', step: 'write', at: now - FAILED_COOLDOWN_MS } });
  assert.equal(noticeRun(c, 'p', now), null);
  c = tmp();
  mkrun(c, 'r', { status: { state: 'failed', step: 'write', at: now - FAILED_COOLDOWN_MS + 1 } });
  const n = noticeRun(c, 'p', now);
  assert.ok(n);
  assert.equal(n.run, 'r');
});

test('noticeRun: a ready run of another project or a manual run is returned when the project has none', () => {
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r1', { project: 'gone', status: { state: 'ready', at: now - 40 * D } });
  const n = noticeRun(c, 'b', now);
  assert.ok(n);
  assert.equal(n.run, 'r1');
  assert.equal(n.status.project, 'gone');
  c = tmp();
  mkrun(c, 'r1', { project: 'a', status: { state: 'ready', manual: true, at: now } });
  const nb = noticeRun(c, 'b', now);
  assert.ok(nb);
  assert.equal(nb.run, 'r1');
  const na = noticeRun(c, 'a', now);
  assert.ok(na);
  assert.equal(na.run, 'r1');
  c = tmp();
  mkrun(c, 'r1', { project: 'a', status: { state: 'ready', at: now }, committed: true });
  mkrun(c, 'r2', { project: 'a', status: { state: 'failed', step: 'x', at: now, manual: true } });
  assert.equal(noticeRun(c, 'b', now), null);
});

test('noticeRun: a failed run of any project shows from every project; the newest wins; ready beats failed; a newer run of its project hides an older failure', () => {
  const now = Date.now();
  let c = tmp();
  mkrun(c, 'r1', { project: 'a', status: { state: 'failed', step: 'x', at: now - 2 * H } });
  mkrun(c, 'r2', { project: 'q', status: { state: 'failed', step: 'y', at: now - H } });
  for (const me of ['q', 'other']) {
    const n = noticeRun(c, me, now);
    assert.ok(n);
    assert.equal(n.run, 'r2');
  }
  const na = noticeRun(c, 'a', now);
  assert.ok(na);
  assert.equal(na.run, 'r1');
  const no = noticeRun(c, 'other', now);
  assert.ok(no);
  assert.equal(no.status.project, 'q');
  mkrun(c, 'r0', { project: 'z', status: { state: 'ready', at: now - 3 * H } });
  const n0 = noticeRun(c, 'other', now);
  assert.ok(n0);
  assert.equal(n0.run, 'r0');
  c = tmp();
  mkrun(c, 'r1', { project: 'a', status: { state: 'failed', step: 'x', at: now - 2 * H } });
  mkrun(c, 'r2', { project: 'a', status: { state: 'running', at: now } });
  assert.equal(noticeRun(c, 'b', now), null);
});

test('noticeRun: the own project notice wins over a newer ready run elsewhere', () => {
  const c = tmp(), now = Date.now();
  mkrun(c, 'r1', { project: 'b', status: { state: 'ready', at: now } });
  mkrun(c, 'r2', { project: 'a', status: { state: 'ready', at: now } });
  const n = noticeRun(c, 'b', now);
  assert.ok(n);
  assert.equal(n.run, 'r1');
});

test('pruneRuns: failed, reviewed and closed runs older than 30 days go; ready (even 40 days), running, fresh, legacy and non-run entries stay', () => {
  const c = tmp(), now = Date.now(), old = now - PRUNE_AFTER_MS - D;
  mkrun(c, 'failed-old', { status: { state: 'failed', step: 'x', at: old } });
  mkrun(c, 'reviewed-old', { status: { state: 'ready', at: old }, committed: true });
  mkrun(c, 'closed-old', { status: { state: 'closed', at: old }, committed: true });
  mkrun(c, 'ready-old', { status: { state: 'ready', at: now - 40 * D } });
  mkrun(c, 'failed-new', { status: { state: 'failed', step: 'x', at: now - D } });
  mkrun(c, 'running-new', { status: { state: 'running', at: now - H } });
  mkrun(c, 'legacy');
  mkdirSync(join(c, 'bg.lock'));
  writeFileSync(join(c, 'bg.log'), 'x');
  pruneRuns(c, now);
  for (const gone of ['failed-old', 'reviewed-old', 'closed-old']) assert.ok(!existsSync(join(c, gone)), gone);
  for (const kept of ['ready-old', 'failed-new', 'running-new', 'legacy', 'bg.lock', 'bg.log']) assert.ok(existsSync(join(c, kept)), kept);
  pruneRuns(join(c, 'missing'), now);
});

test('readyRuns: ready runs oldest first with their project; failed, running, reviewed and none give nothing', () => {
  const c = tmp(), now = Date.now();
  assert.deepEqual(readyRuns(c, now), []);
  mkrun(c, '20261108-100000-b', { project: 'my-b', status: { state: 'ready', at: now } });
  mkrun(c, '20261107-100000-a', { project: 'a', status: { state: 'ready', at: now } });
  mkrun(c, '20261106-100000-f', { project: 'f', status: { state: 'failed', at: now } });
  mkrun(c, '20261106-110000-g', { project: 'g', status: { state: 'running', at: now } });
  mkrun(c, '20261105-100000-h', { project: 'h', status: { state: 'ready', at: now }, committed: true });
  assert.deepEqual(readyRuns(c, now), [{ run: '20261107-100000-a', project: 'a' }, { run: '20261108-100000-b', project: 'my-b' }]);
});

test('failClass: infra reasons, timeout, everything else content; writeStatus stamps class on failed only', () => {
  for (const e of ['preflight: haiku (x) HTTP 404', 'is_error: There\'s an issue with the selected model (claude-h', 'is_error: Failed to authenticate. API Error: 401', 'error_max_budget_usd', 'is_error: API Error: API returned an empty or malformed response', '[claude-code:unrecognized_model] {}']) assert.equal(failClass(e), 'infra', e);
  assert.equal(failClass('timeout'), 'timeout');
  assert.equal(failClass('stuck: 5 failed calls in a row: Read {"file_path":"x"}'), 'timeout');
  for (const e of ['not stuck: x', 'false receipt: skip x', 'orphan staged note y', 'output a.json: missing; result: r', undefined]) assert.equal(failClass(e), 'content', String(e));
  const d = tmp();
  writeStatus(d, { state: 'failed', step: 'draft', error: 'timeout' });
  assert.equal(readStatus(d).class, 'timeout');
  writeStatus(d, { state: 'running', step: 'draft' });
  assert.equal(readStatus(d).class, undefined);
});

test('run ledger: append and read, bad line skipped, infraBreaker needs 2 newest infra failures', () => {
  const c = tmp();
  assert.deepEqual(readRunEnds(c), []);
  assert.equal(infraBreaker(c), false);
  appendRunEnd(c, { run: 'a', state: 'failed', class: 'infra', costUsd: 0.5 });
  assert.equal(infraBreaker(c), false);
  writeFileSync(join(c, 'runs.jsonl'), 'not json\n', { flag: 'a' });
  appendRunEnd(c, { run: 'b', state: 'failed', class: 'infra', costUsd: 1 });
  assert.equal(readRunEnds(c).length, 2);
  assert.equal(infraBreaker(c), true);
  appendRunEnd(c, { run: 'c', state: 'ready', costUsd: 2 });
  assert.equal(infraBreaker(c), false);
  appendRunEnd(c, { run: 'd', state: 'failed', class: 'timeout', costUsd: 0 });
  appendRunEnd(c, { run: 'e', state: 'failed', class: 'infra', costUsd: 0 });
  assert.equal(infraBreaker(c), false);
});

test('costText: unknown-cost calls print next to the total; a missing field reads as 0 unknown (W1)', () => {
  assert.equal(costText(0.5), '$0.50');
  assert.equal(costText(0.5, 0), '$0.50');
  assert.equal(costText(0.5, 1), '$0.50 + 1 call of unknown cost');
  assert.equal(costText(undefined, 2), '$0.00 + 2 calls of unknown cost');
});

test('pruneRuns: an old run dir without status.json goes by age; a fresh one and non-run dirs stay (G7)', () => {
  const c = tmp(), now = Date.now(), oldT = (now - PRUNE_AFTER_MS - D) / 1000;
  const oldDir = mkrun(c, '20260101-000000-p', {}), freshDir = mkrun(c, '20260102-000000-p', {});
  mkdirSync(join(c, 'bg.lock'));
  utimesSync(oldDir, oldT, oldT); utimesSync(join(c, 'bg.lock'), oldT, oldT);
  pruneRuns(c, now);
  assert.ok(!existsSync(oldDir), 'old statusless run dir pruned');
  assert.ok(existsSync(freshDir) && existsSync(join(c, 'bg.lock')));
});

test('readStatus and readRunEnds: missing is silent; corrupt status and malformed runs.jsonl lines report to stderr', t => {
  const c = tmp(), runDir = join(c, '20260102-000000-p');
  mkdirSync(runDir, { recursive: true });
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', /** @param {string} m */ m => errs.push(m));
  assert.equal(readStatus(runDir), null);
  assert.deepEqual(readRunEnds(c), []);
  assert.equal(errs.length, 0);
  writeFileSync(join(runDir, 'status.json'), '{bad');
  assert.equal(readStatus(runDir), null);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /^bank: .*status\.json:/);
  writeFileSync(join(c, 'runs.jsonl'), '{"run":"a"}\nbad-line\n');
  assert.deepEqual(readRunEnds(c), [{ run: 'a' }]);
  assert.equal(errs.length, 2);
  assert.match(errs[1], /^bank: .*runs\.jsonl: 1 malformed line\(s\) skipped$/);
});

test('READY_NOTICE_TAIL is pinned', () => {
  assert.equal(READY_NOTICE_TAIL, ' - run /curate review - background curate paused');
});

test('lastCurateAt: counts ready/reviewed/closed runs and ignores failed or stale running records', () => {
  const c = tmp(), now = Date.now();
  assert.equal(lastCurateAt(c, now), null);
  const oldReady = now - 10 * D;
  const newerClosed = now - 2 * D;
  mkrun(c, '20261101-000000-p', { status: { state: 'ready', project: 'p', at: oldReady } });
  mkrun(c, '20261110-000000-p', { status: { state: 'running', project: 'p', at: now - 4 * H } });
  mkrun(c, '20261111-000000-p', { status: { state: 'failed', project: 'p', at: now - H } });
  writeFileSync(join(c, 'runs.jsonl'), JSON.stringify({ run: '20261111-000000-p', state: 'failed', at: now - H }) + '\n');
  assert.equal(lastCurateAt(c, now), oldReady);
  mkrun(c, '20261109-000000-p', { status: { state: 'closed', project: 'p', at: newerClosed }, committed: true });
  assert.equal(lastCurateAt(c, now), newerClosed);
});
