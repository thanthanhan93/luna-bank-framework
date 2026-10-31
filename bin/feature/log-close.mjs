// Session log helpers: close, log listing and log state (stub format: bin/entity/stub.mjs). Used by: bin/bank.mjs `log-close`, stub, recent, context, check, guards, curate-prep, curate-commit.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BANK } from '../infra/roots.mjs';
import { mds, load2 } from '../infra/fs.mjs';
import { logDate, setClosedFrontmatter, isCuratedText } from '../entity/log.mjs';
import { isStub } from '../entity/stub.mjs';

const LOG_FRESH = 45 * 60 * 1000, TRANSCRIPT_FRESH = 60 * 60 * 1000;
const CLOSED_TOLERANCE = 5000;

export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) {
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  writeFileSync(file, setClosedFrontmatter(readFileSync(file, 'utf8'), iso, extra));
}

const isCurated = f => isCuratedText(load2(f)); // marker written by `curate commit` (curated: <run-id> [<hash>]); a log edited since is uncurated
export function logs(proj) {
  const all = mds(join(BANK, 'work', proj, 'log')).filter(f => !isCurated(join(BANK, 'work', proj, 'log', f)));
  return { real: all.filter(f => !isStub(f)).map(logDate).sort(), stubs: all.filter(isStub).length };
}

// Freshness of a log/stub, used by `curate prep`: fresh = open session (mtime < LOG_FRESH, not closed); liveTr = stub of a session whose transcript is still moving. null when unreadable.
export function logState(fullPath, f, p, now = Date.now()) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closedMs) && (isStub(f) || st.mtimeMs <= closedMs + CLOSED_TOLERANCE); // a closed stub stays closed whatever touched its mtime (git/copy); logs can be edited after close
  let liveTr = false;
  if (isStub(f) && !isClosed) {
    const tr = p?.raw?.match(/^transcript:[ \t]*(.*)$/m)?.[1]?.trim() || '', x = tr.startsWith('~') ? join(homedir(), tr.slice(1)) : tr;
    let ts = null; if (tr && tr !== '?' && !tr.startsWith('opencode ') && existsSync(x)) try { ts = statSync(x); } catch {}
    liveTr = (ts ? now - ts.mtimeMs : fileAgeMs) < TRANSCRIPT_FRESH;
  }
  return { st, fileAgeMs, closedMs, isClosed, fresh: !isClosed && fileAgeMs < LOG_FRESH, liveTr };
}
