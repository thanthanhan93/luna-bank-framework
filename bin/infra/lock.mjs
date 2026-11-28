// Atomic mkdir lock: the global background-curate lock, the decision-ledger lock and the log-sweep lock. Imports node builtins and infra/config.mjs.
import { mkdirSync, writeFileSync, readFileSync, statSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cfg } from './config.mjs';

export const LOCK_NAME = 'bg.lock';
export const lockPath = (dir, ...rest) => join(dir, LOCK_NAME, ...rest);

function isPidDead(pid) {
  try { process.kill(pid, 0); return false; }
  catch (e) { return e?.code === 'ESRCH'; }
}

export function takeLock(dir, now = Date.now(), pid = process.pid, stale = cfg('timeouts.curate_lock_stale_ms')) {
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
export function lockToken(dir) {
  try { return readFileSync(lockPath(dir, 'owner'), 'utf8'); } catch { return null; }
}
export function lockPid(dir) {
  try { const n = Number(readFileSync(lockPath(dir, 'pid'), 'utf8')); return Number.isInteger(n) && n > 0 ? n : null; } catch { return null; }
}
export function releaseLock(dir, token) { if (token && lockToken(dir) === token) rmSync(lockPath(dir), { recursive: true, force: true }); }

export function withLock(dir, fn, { waitMs, staleMs, pollMs, label = dir }) {
  const until = Date.now() + waitMs;
  while (!takeLock(dir, Date.now(), process.pid, staleMs)) {
    if (Date.now() > until) throw new Error(`${label}: lock held by another writer (${lockPath(dir)})`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pollMs);
  }
  const token = lockToken(dir);
  try { return fn(); } finally { releaseLock(dir, token); }
}
