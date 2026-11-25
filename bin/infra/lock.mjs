// Atomic mkdir lock: the global background-curate lock, the decision-ledger lock and the log-sweep lock. Leaf module (node: builtins only).
import { mkdirSync, writeFileSync, readFileSync, statSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const LOCK_NAME = 'bg.lock';
export const LOCK_STALE_MS = 3 * 36e5; // a live driver's lock is never reclaimed; entity/run-state.mjs derives RUN_STALE_MS from it
export const lockPath = (dir, ...rest) => join(dir, LOCK_NAME, ...rest);

// Atomic: non-recursive mkdir, the second taker gets EEXIST. A lock older than `stale` (default LOCK_STALE_MS: crashed driver) or whose recorded pid is dead (ESRCH) is reclaimed by renaming it to a unique name (one rename wins, the loser gets ENOENT and returns false), removing it, then retaking once.
function isPidDead(pid) {
  try { process.kill(pid, 0); return false; }
  catch (e) { return e?.code === 'ESRCH'; }
}

export function takeLock(dir, now = Date.now(), pid = process.pid, stale = LOCK_STALE_MS) {
  const lock = lockPath(dir);
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    let made = false;
    try { mkdirSync(lock); made = true; } catch (e) { if (e.code !== 'EEXIST') return false; }
    if (made) {
      try { writeFileSync(join(lock, 'owner'), randomUUID()); writeFileSync(join(lock, 'pid'), String(pid)); return true; }
      catch { rmSync(lock, { recursive: true, force: true }); return false; }
    }
    let age; try { age = now - statSync(lock).mtimeMs; } catch { continue; }
    const holder = lockPid(dir);
    const dead = holder !== null && isPidDead(holder);
    if (age <= stale && !dead) return false;
    const moved = join(dir, `${LOCK_NAME}.stale-${process.pid}-${Date.now()}-${randomUUID()}`);
    try { renameSync(lock, moved); } catch { return false; }
    rmSync(moved, { recursive: true, force: true });
  }
  return false;
}
// Token written into the lock dir by takeLock: the driver spawned after a successful gate proves it owns the lock by presenting it.
export function lockToken(dir) {
  try { return readFileSync(lockPath(dir, 'owner'), 'utf8'); } catch { return null; }
}
// Pid of the process that took the lock (written by takeLock), or null: drive frees a lock only when its own child holds it.
export function lockPid(dir) {
  try { const n = Number(readFileSync(lockPath(dir, 'pid'), 'utf8')); return Number.isInteger(n) && n > 0 ? n : null; } catch { return null; }
}
// Removes the lock only while `token` (the owner token read after takeLock) is still the lock's owner: a driver whose lock was reclaimed as stale and retaken never removes the new owner's lock.
export function releaseLock(dir, token) { if (token && lockToken(dir) === token) rmSync(lockPath(dir), { recursive: true, force: true }); }

// Spin-wait on `dir/bg.lock` up to `waitMs`, run `fn()`, and release on return or throw.
export function withLock(dir, fn, { waitMs, staleMs, pollMs, label = dir }) {
  const until = Date.now() + waitMs;
  while (!takeLock(dir, Date.now(), process.pid, staleMs)) {
    if (Date.now() > until) throw new Error(`${label}: lock held by another writer (${lockPath(dir)})`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pollMs);
  }
  const token = lockToken(dir);
  try { return fn(); } finally { releaseLock(dir, token); }
}
