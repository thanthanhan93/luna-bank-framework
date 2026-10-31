// Sweep: records sessions whose end hook never ran. Used by: bin/cmd/log-sweep.mjs
import { join } from 'node:path';
import { BANK, mds, load2, ensureCache } from './paths.mjs';
import { CLOSED_TOLERANCE, TRANSCRIPT_FRESH, stubId, isStub, closedMs } from './logs.mjs';
import { readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

export const SWEEP_DAYS = 7, SWEEP_CAP = 20, SEEN_MAX = 2000;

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
