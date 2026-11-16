// Sweep: records sessions whose end hook never ran. Used by: bin/cmd/log-sweep.mjs
import { join } from 'node:path';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { BANK } from '../infra/roots.mjs';
import { cfg, cfgDefault, DAY_MS } from '../infra/config.mjs';
import { mds, load2, isDir } from '../infra/fs.mjs';
import { CLOSED_TOLERANCE } from '../entity/log-list.mjs';
import { closedMs, sessionOf } from '../entity/log.mjs';
import { isStub, stubId } from '../entity/stub.mjs';
import { cacheRoot, ensureCache } from '../entity/cache.mjs';
import { spawnBankBg } from '../infra/bg.mjs';
import { takeLock, lockToken, releaseLock } from '../infra/lock.mjs';
import * as claudeSource from '../source/claude.mjs';
import * as piSource from '../source/pi.mjs';
import * as opencodeSource from '../source/opencode.mjs';

// A session needs a record when its transcript is idle (mtime only serves this gate) and it has no record yet, or its record was closed
// before the last transcript RECORD timestamp (never mtime: real transcripts end with timestamp-less lines). rec = { closedMs } | null.
export function eligible(mtimeMs, lastRecordTs, rec, now) {
  if (now - mtimeMs < cfg('windows.transcript_fresh_ms')) return false;
  if (rec === null) return true;
  return rec.closedMs + CLOSED_TOLERANCE < lastRecordTs;
}

export const SWEEP_DAYS = cfgDefault('windows.sweep_days'), SWEEP_CAP = cfgDefault('windows.sweep_cap_sessions'), SEEN_MAX = 2000, LOCK_STALE_MS = cfgDefault('timeouts.sweep_lock_stale_ms');
// The three pins are the file defaults; live values are cfg(...) per call (env: BANK_SWEEP_DAYS, BANK_SWEEP_CAP, BANK_SWEEP_LOCK_STALE_MS).

// stub id -> { closedMs } over every work/<p>/log stub (and archived stubs); same id in two projects: larger closedMs wins (0 when the stub has no closed:).
export function indexStubs(bank = BANK) {
  const out = new Map(), work = join(bank, 'work');
  if (!existsSync(work)) return out;
  for (const p of readdirSync(work)) {
    const dir = join(work, p, 'log');
    const files = [
      ...mds(dir).map(f => ({ f, p: join(dir, f) })),
      ...mds(join(dir, 'archive')).map(f => ({ f, p: join(dir, 'archive', f) })),
    ];
    for (const { f, p: filePath } of files) {
      if (!isStub(f)) continue;
      const text = load2(filePath), sid = sessionOf(text), ms = closedMs(text);
      const ids = [sid || stubId(f)];
      for (const id of ids) {
        if (!out.has(id) || out.get(id).closedMs < ms) out.set(id, { closedMs: ms });
      }
    }
  }
  return out;
}

const seenFile = bank => join(cacheRoot(bank), 'sweep-seen');
const lockDir = bank => join(cacheRoot(bank), 'sweep'); // lock at .cache/sweep/bg.lock (infra/lock.mjs)

// Ledger of sessions that yielded no record: session id -> transcript mtimeMs, so they are not re-read every SessionStart.
// Missing or garbled file/lines read as empty/skipped; a later line wins.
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

// Merge entries into the ledger (last write wins), keep the newest SEEN_MAX, rewrite the file; never throws.
export function markSeen(entries, bank = BANK) {
  try {
    ensureCache(bank);
    const seen = readSeen(bank);
    for (const [id, ms] of entries) { seen.delete(id); seen.set(id, ms); }
    writeFileSync(seenFile(bank), [...seen].slice(-SEEN_MAX).map(([id, ms]) => `${id} ${ms}`).join('\n') + '\n');
  } catch (e) {
    console.error(`bank: sweep: ${e.message}`);
  }
}

// Takes the sweep lock (infra/lock.mjs); a lock older than the stale limit is reclaimed. Returns the owner token, or '' when held or unwritable.
function takeSweepLock(bank, now) {
  try { ensureCache(bank); } catch { return ''; }
  return takeLock(lockDir(bank), now, process.pid, cfg('timeouts.sweep_lock_stale_ms')) ? lockToken(lockDir(bank)) || '' : '';
}

// Replays idle, unrecorded (or reopened) sessions of the sources through `writer` as the source's sweep event; at most SWEEP_CAP per run, oldest first.
// writer(inputJson: string) returns truthy when it wrote a record; the caller injects it (runSweep passes logStub). A session that yields no record
// is ledgered by transcript mtime. Never throws; the lock is released in finally.
export function sweep({ writer, bank = BANK, now = Date.now(), sources = [claudeSource, piSource, opencodeSource] } = {}) {
  const res = { scanned: 0, wrote: 0, skipped: 0 };
  let lock = '';
  try {
    if (!isDir(bank)) return res;
    lock = takeSweepLock(bank, now);
    if (!lock) return res;
    const since = now - cfg('windows.sweep_days') * DAY_MS, seen = readSeen(bank), index = indexStubs(bank);
    const todo = sources
      .flatMap(src => src.list(since).map(c => ({ ...c, src })))
      .filter(c => seen.get(c.session_id) !== c.mtimeMs && eligible(c.mtimeMs, c.lastRecordTs, index.get(c.session_id) ?? index.get(c.src.idOf(c.session_id)) ?? null, now))
      .sort((a, b) => a.mtimeMs - b.mtimeMs)
      .slice(0, cfg('windows.sweep_cap_sessions'));
    const noRecord = [];
    for (const c of todo) {
      res.scanned++;
      let wrote = false;
      try { wrote = !!writer(JSON.stringify({ session_id: c.session_id, transcript_path: c.transcript_path, cwd: c.cwd, hook_event_name: c.src.SWEEP_EVENT })); } catch { /* counts as skipped */ }
      if (wrote) res.wrote++;
      else { res.skipped++; noRecord.push([c.session_id, c.mtimeMs]); }
    }
    if (noRecord.length) markSeen(noRecord, bank);
  } catch (e) {
    console.error(`bank: sweep: ${e.message}`);
  } finally {
    if (lock) try { releaseLock(lockDir(bank), lock); } catch { /* already gone */ }
  }
  return res;
}

// The command's entry: sweep() with the log stub writer. Dynamic import: log-sweep is a hot command (SessionStart hook, adapters), so its static closure may not reach another feature.
export async function runSweep(opts = {}) {
  const { logStub } = await import('./log-stub.mjs');
  return sweep({ writer: logStub, ...opts });
}

// `log-sweep --bg`: re-spawns the sweep detached and returns at once (no settle wait). cmd may not import infra, so the call goes through this feature.
export const sweepInBackground = () => spawnBankBg(['log-sweep'], { label: 'bank: log-sweep' });
