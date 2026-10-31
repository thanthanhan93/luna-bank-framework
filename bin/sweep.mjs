// Sweep: records sessions whose end hook never ran. Used by: bin/cmd/log-sweep.mjs
import { join } from 'node:path';
import { BANK, mds, load2, isDir, ensureCache } from './paths.mjs';
import { logStub } from './stub.mjs';
import * as claudeSource from './stub-claude.mjs';
import * as piSource from './stub-pi.mjs';
import { CLOSED_TOLERANCE, TRANSCRIPT_FRESH, stubId, isStub, closedMs } from './logs.mjs';
import { readdirSync, existsSync, readFileSync, writeFileSync, statSync, unlinkSync } from 'node:fs';

export const SWEEP_DAYS = 7, SWEEP_CAP = 20, SEEN_MAX = 2000, LOCK_STALE = 10 * 60 * 1000;

// Live window gates both clauses (mtime for the idle gate only); closed is compared with the last RECORD timestamp, never mtime.
export function eligible(mtimeMs, lastRecordTs, rec, now) {
  if (now - mtimeMs < TRANSCRIPT_FRESH) return false;
  if (rec === null) return true;
  return rec.closedMs + CLOSED_TOLERANCE < lastRecordTs;
}

// id8 -> { closedMs } over every work/<p>/log stub; same id in two projects: larger closedMs wins.
export function indexStubs(bank = BANK) {
  const out = new Map(), work = join(bank, 'work');
  if (!existsSync(work)) return out;
  for (const p of readdirSync(work)) {
    const dir = join(work, p, 'log');
    for (const f of mds(dir).filter(isStub)) {
      const id = stubId(f), ms = closedMs(load2(join(dir, f)));
      if (!out.has(id) || out.get(id).closedMs < ms) out.set(id, { closedMs: ms });
    }
  }
  return out;
}

const seenFile = (bank) => join(bank, '.cache', 'sweep-seen');

// session id -> transcript mtimeMs from the ledger; missing or garbled file/lines read as empty/skipped; later line wins.
export function readSeen(bank = BANK) {
  const out = new Map();
  let text;
  try { text = readFileSync(seenFile(bank), 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    const m = /^(\S+) (\d+(?:\.\d+)?)$/.exec(line);
    if (m) { out.delete(m[1]); out.set(m[1], Number(m[2])); }
  }
  return out;
}

// Append entries (last write wins), keep the newest SEEN_MAX, rewrite the file; never throws.
export function markSeen(entries, bank = BANK) {
  try {
    ensureCache(bank);
    const seen = readSeen(bank);
    for (const [id, ms] of entries) { seen.delete(id); seen.set(id, ms); }
    const lines = [...seen].slice(-SEEN_MAX).map(([id, ms]) => `${id} ${ms}`);
    writeFileSync(seenFile(bank), lines.join('\n') + '\n');
  } catch (e) {
    console.error(`bank: sweep: ${e.message}`);
  }
}

// Takes <bank>/.cache/sweep.lock (wx); a lock older than LOCK_STALE is replaced; returns the lock path or '' when held or unwritable.
function takeLock(bank, now) {
  const lock = join(ensureCache(bank), 'sweep.lock');
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); return lock; } catch (e) {
      if (e.code !== 'EEXIST') return '';
      try { if (now - statSync(lock).mtimeMs <= LOCK_STALE) return ''; unlinkSync(lock); } catch { /* raced: retry */ }
    }
  }
  return '';
}

// Replays idle, unrecorded (or reopened) sessions of Claude Code and pi through logStub as the end-equivalent sweep event; <= SWEEP_CAP per run, oldest first.
// Sessions that yield no stub are ledgered by transcript mtime so they are not re-read. Never throws; lock released in finally.
export function sweep(now = Date.now()) {
  const res = { scanned: 0, wrote: 0, skipped: 0 };
  let lock = '';
  try {
    if (!isDir(BANK)) return res;
    lock = takeLock(BANK, now);
    if (!lock) return res;
    const since = now - SWEEP_DAYS * 864e5, seen = readSeen(BANK), index = indexStubs(BANK);
    const todo = [claudeSource, piSource]
      .flatMap(src => src.list(since).map(c => ({ ...c, src })))
      .filter(c => seen.get(c.session_id) !== c.mtimeMs && eligible(c.mtimeMs, c.lastRecordTs, index.get(c.src.idOf(c.session_id)) ?? null, now))
      .sort((a, b) => a.mtimeMs - b.mtimeMs)
      .slice(0, SWEEP_CAP);
    const noStub = [];
    for (const c of todo) {
      res.scanned++;
      let r = 'skip';
      try { r = logStub(JSON.stringify({ session_id: c.session_id, transcript_path: c.transcript_path, cwd: c.cwd, hook_event_name: c.src.SWEEP_EVENT })); } catch { /* counts as skip */ }
      if (r === 'wrote') res.wrote++;
      else { res.skipped++; noStub.push([c.session_id, c.mtimeMs]); }
    }
    if (noStub.length) markSeen(noStub, BANK);
  } catch (e) {
    console.error(`bank: sweep: ${e.message}`);
  } finally {
    if (lock) try { unlinkSync(lock); } catch { /* already gone */ }
  }
  return res;
}
