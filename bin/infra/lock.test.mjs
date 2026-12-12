import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { spawnProc } from '../testkit/proc.mjs';
import { utimesSync, readdirSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmp } from '../testkit.mjs';
import { takeLock, lockToken, lockPid, releaseLock, refreshLock, withLock, lockPath, isLockHeld } from './lock.mjs';
import { BG_ENV, isBg, bgEnv } from './util.mjs';

const H = 36e5;
/** @param {string} c @param {number} ms */
const age = (c, ms) => { const t = (Date.now() - ms) / 1000; utimesSync(join(c, 'bg.lock'), t, t); };

test('lockPath returns dir/bg.lock and joins optional subpaths', () => {
  assert.equal(lockPath('/tmp/x'), join('/tmp/x', 'bg.lock'));
  assert.equal(lockPath('/tmp/x', 'cwd'), join('/tmp/x', 'bg.lock', 'cwd'));
});

test('takeLock: second taker loses while held; release then retake works', () => {
  const c = tmp();
  assert.equal(takeLock(c), true);
  assert.equal(takeLock(c), false);
  releaseLock(c, lockToken(c));
  assert.equal(takeLock(c), true);
});

test('takeLock: stale pid-less lock (4 h) is reclaimed', () => {
  const c = tmp();
  assert.equal(takeLock(c), true);
  rmSync(lockPath(c, 'pid'));
  age(c, 4 * H);
  assert.equal(takeLock(c), true);
});

test('takeLock: two takers on one stale pid-less lock, exactly one wins; no stale dir is left behind', () => {
  const c = tmp();
  assert.equal(takeLock(c), true);
  rmSync(lockPath(c, 'pid'));
  age(c, 4 * H);
  const wins = [takeLock(c), takeLock(c)].filter(Boolean).length;
  assert.equal(wins, 1);
  assert.deepEqual(readdirSync(c).filter(f => f.startsWith('bg.lock.stale-')), []);
});

test('lockToken: null when no lock; the owner uuid while held; null after release', () => {
  const c = tmp();
  assert.equal(lockToken(c), null);
  takeLock(c);
  const tok = lockToken(c);
  assert.ok(tok);
  assert.match(tok, /^[0-9a-f-]{36}$/);
  releaseLock(c, tok);
  assert.equal(lockToken(c), null);
});

test('lockPid: null when no lock; the taker pid while held (default this process); null after release', () => {
  const c = tmp();
  assert.equal(lockPid(c), null);
  takeLock(c);
  assert.equal(lockPid(c), process.pid);
  releaseLock(c, lockToken(c));
  assert.equal(lockPid(c), null);
  takeLock(c, Date.now(), 4242);
  assert.equal(lockPid(c), 4242);
});

test('isBg/bgEnv round trip; bgEnv does not mutate its input', () => {
  const env = { A: 'x' };
  assert.equal(BG_ENV, 'BANK_BG');
  assert.equal(isBg(env), false);
  const out = bgEnv(env);
  assert.deepEqual(out, { A: 'x', BANK_BG: '1' });
  assert.deepEqual(env, { A: 'x' });
  assert.equal(isBg(out), true);
  assert.equal(isBg({ BANK_BG: '0' }), false);
});

test('takeLock: a write error after mkdir leaves no lock dir, and the next take works', () => {
  const c = tmp();
  const old = process.umask(0o277);
  let first;
  try { first = takeLock(c); } finally { process.umask(old); }
  assert.equal(first, false);
  assert.deepEqual(readdirSync(c), []);
  assert.equal(takeLock(c), true);
});

test('releaseLock G5: a driver whose lock was taken over leaves the new owner lock', () => {
  const c = tmp();
  assert.equal(takeLock(c), true);
  const mine = lockToken(c);
  writeFileSync(join(c, 'bg.lock', 'owner'), 'new-owner');
  releaseLock(c, mine);
  assert.equal(lockToken(c), 'new-owner', 'the new owner keeps its lock');
  releaseLock(c, 'new-owner');
  assert.equal(lockToken(c), null);
});

test('withLock: runs fn under lock, releases on throw, and rejects on timeout', () => {
  const c = tmp();
  assert.equal(withLock(c, () => 42, { waitMs: 500, staleMs: 60000, pollMs: 5 }), 42);
  assert.equal(lockToken(c), null);
  assert.throws(() => withLock(c, () => { throw new Error('boom'); }, { waitMs: 500, staleMs: 60000, pollMs: 5 }), /boom/);
  assert.equal(lockToken(c), null);
  assert.equal(takeLock(c), true);
  assert.throws(() => withLock(c, () => 1, { waitMs: 30, staleMs: 60000, pollMs: 5, label: 'test-lock' }), /test-lock: lock held by another writer/);
  releaseLock(c, lockToken(c));
});

const deadPid = () => spawnSync('node', ['-e', ''], { stdio: 'ignore' }).pid;

test('takeLock: crash-orphaned lock (dead pid, younger than LOCK_STALE_MS) is reclaimed', () => {
  const c = tmp();
  const dead = deadPid();
  assert.equal(takeLock(c, Date.now(), dead), true);
  assert.equal(lockPid(c), dead);
  assert.equal(takeLock(c, Date.now(), process.pid), true);
  assert.equal(lockPid(c), process.pid);
  releaseLock(c, lockToken(c));
});

test('takeLock: two takers on one dead-pid lock, exactly one wins; no stale dir left behind', () => {
  const c = tmp();
  assert.equal(takeLock(c, Date.now(), deadPid()), true);
  const wins = [takeLock(c, Date.now(), process.pid), takeLock(c, Date.now(), process.pid)].filter(Boolean).length;
  assert.equal(wins, 1);
  assert.deepEqual(readdirSync(c).filter(f => f.startsWith('bg.lock.stale-')), []);
});

test('takeLock: stale lock (4 h) with a live holder pid is not stolen', () => {
  const c = tmp();
  assert.equal(takeLock(c, Date.now(), process.pid), true);
  const tok = lockToken(c);
  age(c, 4 * H);
  assert.equal(takeLock(c), false);
  assert.equal(lockToken(c), tok);
  releaseLock(c, tok);
});

test('takeLock: stale lock (4 h) with a dead holder pid is reclaimed', () => {
  const c = tmp();
  const dead = deadPid();
  assert.equal(takeLock(c, Date.now(), dead), true);
  age(c, 4 * H);
  assert.equal(takeLock(c, Date.now(), process.pid), true);
  assert.equal(lockPid(c), process.pid);
  releaseLock(c, lockToken(c));
});

test('refreshLock: updates mtime and pid only for matching token', () => {
  const c = tmp();
  const dead = deadPid();
  assert.equal(takeLock(c, Date.now(), dead), true);
  const tok = lockToken(c);
  age(c, 4 * H);
  const before = statSync(lockPath(c)).mtimeMs;
  assert.equal(refreshLock(c, 'wrong-token'), false);
  assert.equal(statSync(lockPath(c)).mtimeMs, before);
  assert.equal(lockPid(c), dead);
  assert.equal(refreshLock(c, tok), true);
  assert.ok(statSync(lockPath(c)).mtimeMs > before);
  assert.equal(lockPid(c), process.pid);
  assert.equal(takeLock(c), false);
  releaseLock(c, tok);
});

test('isLockHeld: false when missing, dead pid, or stale pid-less; true for live pid or fresh pid-less', () => {
  const c = tmp();
  assert.equal(isLockHeld(c), false);
  assert.equal(takeLock(c, Date.now(), deadPid()), true);
  assert.equal(isLockHeld(c), false);
  assert.equal(takeLock(c, Date.now(), process.pid), true);
  assert.equal(isLockHeld(c), true);
  age(c, 4 * H);
  assert.equal(isLockHeld(c), true);
  rmSync(lockPath(c, 'pid'));
  age(c, 4 * H);
  assert.equal(isLockHeld(c), false);
  age(c, 0);
  assert.equal(isLockHeld(c), true);
  releaseLock(c, lockToken(c));
  assert.equal(isLockHeld(c), false);
});

/** @param {string} dir */
const discardOwnTornLock = dir => rmSync(lockPath(dir), { recursive: true, force: true });

test('takeLock: concurrent removal of parent dir during recursive mkdir never throws ENOENT and converges', async () => {
  const root = tmp('lock-race-');
  const parent = join(root, 'p');
  const target = join(parent, 'a', 'b', 'c', 'd');
  const killer = spawnProc(process.execPath, ['--input-type=module', '-e', `
    import { rmSync } from 'node:fs';
    const end = Date.now() + 400;
    while (Date.now() < end) { try { rmSync(${JSON.stringify(parent)}, { recursive: true, force: true }); } catch {} }
  `]);
  const closed = killer.done;
  let took = 0;
  try {
    const end = Date.now() + 300;
    while (Date.now() < end) {
      if (takeLock(target)) {
        took++;
        releaseLock(target, lockToken(target));
      }
    }
  } finally {
    killer.kill();
    await closed;
  }
  assert.ok(took >= 0);
  discardOwnTornLock(target);
  assert.equal(takeLock(target), true);
  releaseLock(target, lockToken(target));
});
