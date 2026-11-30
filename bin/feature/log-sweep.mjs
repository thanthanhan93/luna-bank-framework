// Sweep: records sessions whose end hook never ran. Used by: bin/cmd/log-sweep.mjs
import { join } from 'node:path';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { BANK } from '../infra/roots.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { isBg } from '../infra/util.mjs';
import { mds, load2, isDir } from '../infra/fs.mjs';
import { closedMs, sessionOf } from '../entity/log.mjs';
import { isStub, stubId } from '../entity/stub.mjs';
import { readSessionPids, sessionEnded } from '../entity/log-list.mjs';
import { cacheRoot, initCacheDir } from '../entity/cache.mjs';
import { spawnBankBg } from '../infra/bg.mjs';
import { takeLock, lockToken, releaseLock } from '../infra/lock.mjs';
import * as claudeSource from '../source/claude.mjs';
import * as opencodeSource from '../source/opencode.mjs';
import * as agySource from '../source/agy.mjs';

/**
 * @param {number} mtimeMs
 * @param {number} lastRecordTs
 * @param {{ closedMs: number } | null} rec
 * @param {number} now
 * @param {{ session?: string, pids?: ReturnType<typeof readSessionPids> | null }} [opts]
 */
export function eligible(mtimeMs, lastRecordTs, rec, now, { session = '', pids = null } = {}) {
  if (!sessionEnded({ session, isClosed: false, ageMs: now - mtimeMs, pids })) return false;
  if (rec === null) return true;
  return rec.closedMs + cfg('windows.log_closed_tolerance_ms') < lastRecordTs;
}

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

/** @param {string} bank */
const seenFile = bank => join(cacheRoot(bank), 'sweep-seen');
/** @param {string} bank */
const lockDir = bank => join(cacheRoot(bank), 'sweep');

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

/** @param {Iterable<[string, number]>} entries @param {string} [bank] */
export function markSeen(entries, bank = BANK) {
  try {
    initCacheDir(bank);
    const seen = readSeen(bank);
    for (const [id, ms] of entries) { seen.delete(id); seen.set(id, ms); }
    writeFileSync(seenFile(bank), [...seen].slice(-cfg('windows.sweep_seen_max_sessions')).map(([id, ms]) => `${id} ${ms}`).join('\n') + '\n');
  } catch (e) {
    console.error(`bank: sweep: ${/** @type {Error} */ (e).message}`);
  }
}

/** @param {string} bank @param {number} now */
function takeSweepLock(bank, now) {
  try { initCacheDir(bank); } catch { return ''; }
  return takeLock(lockDir(bank), now, process.pid, cfg('timeouts.sweep_lock_stale_ms')) ? lockToken(lockDir(bank)) || '' : '';
}

/** @param {{ writer?: (line: string) => boolean, bank?: string, now?: number, sources?: Array<typeof claudeSource | typeof opencodeSource | typeof agySource | { SWEEP_EVENT: string, idOf: (id: string) => string, list: (since: number) => Array<{ session_id: string, mtimeMs: number, lastRecordTs: number, transcript_path: string, cwd: string }> }> }} [opts] */
export function sweep({ writer, bank = BANK, now = Date.now(), sources = [claudeSource, opencodeSource, agySource] } = {}) {
  const res = { scanned: 0, wrote: 0, skipped: 0 };
  if (isBg()) return res; // headless curate role runs fire SessionStart hooks; skip sweep under BANK_BG=1
  let lock = '';
  try {
    if (!isDir(bank)) return res;
    lock = takeSweepLock(bank, now);
    if (!lock) return res;
    const since = now - cfg('windows.sweep_days') * DAY_MS, seen = readSeen(bank), index = indexStubs(bank), pids = readSessionPids({ bank });
    const todo = sources
      .flatMap(src => (src === claudeSource ? claudeSource.recentTranscripts(since) : (src === opencodeSource || src === agySource) ? src.recentSessions(since) : /** @type {{ list: (since: number) => Array<{ session_id: string, mtimeMs: number, lastRecordTs: number, transcript_path: string, cwd: string }> }} */ (src).list(since)).map(c => ({ ...c, src })))
      .filter(c => seen.get(c.session_id) !== c.mtimeMs && eligible(c.mtimeMs, c.lastRecordTs, index.get(c.session_id) ?? index.get(c.src.idOf(c.session_id)) ?? null, now, { session: c.session_id, pids }))
      .sort((a, b) => a.mtimeMs - b.mtimeMs)
      .slice(0, cfg('windows.sweep_cap_sessions'));
    /** @type {Array<[string, number]>} */
    const noRecord = [];
    for (const c of todo) {
      res.scanned++;
      let wrote = false;
      try { wrote = !!(/** @type {(line: string) => boolean} */ (writer))(JSON.stringify({ session_id: c.session_id, transcript_path: /** @type {{ transcript_path?: string }} */ (c).transcript_path, cwd: c.cwd, hook_event_name: c.src.SWEEP_EVENT })); } catch {}
      if (wrote) res.wrote++;
      else { res.skipped++; noRecord.push([c.session_id, c.mtimeMs]); }
    }
    if (noRecord.length) markSeen(noRecord, bank);
  } catch (e) {
    console.error(`bank: sweep: ${/** @type {Error} */ (e).message}`);
  } finally {
    if (lock) try { releaseLock(lockDir(bank), lock); } catch {}
  }
  return res;
}

export async function runSweep(opts = {}) {
  const { logStub } = await import('./log-stub.mjs');
  return sweep({ writer: logStub, ...opts });
}

export const sweepInBackground = () => (isBg() ? null : spawnBankBg(['log-sweep'], /** @type {Parameters<typeof spawnBankBg>[1]} */ (/** @type {unknown} */ ({ label: 'bank: log-sweep' }))));
