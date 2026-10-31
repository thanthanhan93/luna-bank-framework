// Sweep: records sessions whose end hook never ran. Used by: bin/cmd/log-sweep.mjs
import { join } from 'node:path';
import { BANK, mds, load2 } from './paths.mjs';
import { CLOSED_TOLERANCE, TRANSCRIPT_FRESH, stubId, isStub, closedMs } from './logs.mjs';
import { readdirSync, existsSync } from 'node:fs';

export const SWEEP_DAYS = 7, SWEEP_CAP = 20;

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
