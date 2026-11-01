// Sweep: records sessions whose end hook never ran. Used by: (unwired until the sweep command lands)
import { TRANSCRIPT_FRESH, CLOSED_TOLERANCE } from '../entity/log-list.mjs';

// A session needs a record when its transcript is idle (mtime only serves this gate) and it has no record yet, or its record was closed
// before the last transcript RECORD timestamp (never mtime: real transcripts end with timestamp-less lines). rec = { closedMs } | null.
export function eligible(mtimeMs, lastRecordTs, rec, now) {
  if (now - mtimeMs < TRANSCRIPT_FRESH) return false;
  if (rec === null) return true;
  return rec.closedMs + CLOSED_TOLERANCE < lastRecordTs;
}
