// Session log helpers: stub detection, close and signal extraction, log state. Used by: bin/bank.mjs `log-close`, stub, recent, context, check, guards, curate-prep, curate-commit.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BANK, mds, load2 } from './paths.mjs';
import { parse, isCuratedText, setFm } from './frontmatter.mjs';

const LOG_FRESH = 45 * 60 * 1000, TRANSCRIPT_FRESH = 60 * 60 * 1000;
export const CURATE_AT = 5;
const CLOSED_TOLERANCE = 5000;

export const setClosedFrontmatter = (content, iso = new Date().toISOString(), extra = {}) => setFm(content, { closed: iso, ...extra });

export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) {
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  writeFileSync(file, setClosedFrontmatter(readFileSync(file, 'utf8'), iso, extra));
}

// Stubs counted apart: curate waits 1h on them (live transcript), so they never trigger the y/n prompt.
export const STUB_PREFIX = String.raw`\d{4}-\d\d-\d\d-\d{4}-stub-`; // regex source of the stub-name head; single owner of the stub/log name format
export const STUB_PREFIX_RE = new RegExp('^' + STUB_PREFIX); // true when a filename starts like a stub
export const stubName = (d, id) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}-stub-${id}.md`; };
export const stubId = f => f.match(/-stub-([^.]+)\.md$/)?.[1] || '';
export const isStub = f => new RegExp(`^${STUB_PREFIX}[\\w-]+\\.md$`).test(f);
export const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || ''; // sole owner of the session: line parse - no other module keeps a copy
const isCurated = f => isCuratedText(load2(f)); // marker written by `curate commit` (curated: <run-id> [<hash>]); a log edited since is uncurated
export function logs(proj, bank = BANK) {
  const all = mds(join(bank, 'work', proj, 'log')).filter(f => !isCurated(join(bank, 'work', proj, 'log', f)));
  return { real: all.filter(f => !isStub(f)).map(f => (f.match(/^\d{4}-\d{2}-\d{2}/) || ['?'])[0]).sort(), stubs: all.filter(isStub).length };
}

export function extractSignals(content) {
  const m = content.match(/^\s*signals:\s*$/m);
  if (!m) return '';
  const lines = content.slice(m.index + m[0].length).split('\n');
  const sigs = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (sigs.length > 0) break;
      continue;
    }
    if (trimmed.startsWith('-')) {
      sigs.push(trimmed.replace(/^-\s*/, ''));
    } else {
      break;
    }
  }
  return sigs.join('; ');
}

// Lines of a stub section (`user:`, `denied:`, `bank writes:`, `assistant final:`): the `- ` items right after the header.
function stubSection(content, name) {
  const m = content.match(new RegExp(`^${name}:\\s*$`, 'm'));
  if (!m) return [];
  const out = [];
  for (const l of content.slice(m.index + m[0].length).split('\n').slice(1)) { if (!l.startsWith('- ')) break; out.push(l); }
  return out;
}

// Transcript path of a stub (`transcript:` line, leading `~` expanded); null for empty, `?` or an opencode pointer. No existence check.
export const stubTranscript = raw => {
  const tr = raw.match(/^transcript:\s*(.*)$/m)?.[1]?.trim() || '';
  if (!tr || tr === '?' || tr.startsWith('opencode ')) return null;
  return tr.startsWith('~') ? join(homedir(), tr.slice(1)) : tr;
};

// Freshness of a log/stub, used by `curate prep`: fresh = open session (mtime < LOG_FRESH, not closed); liveTr = stub of a session whose transcript is still moving. null when unreadable.
export function logState(fullPath, f, p, now = Date.now()) {
  let st; try { st = statSync(fullPath); } catch { return null; }
  const fileAgeMs = now - st.mtimeMs, closedMs = p?.fm?.closed ? Date.parse(p.fm.closed) : NaN;
  const isClosed = Number.isFinite(closedMs) && (isStub(f) || st.mtimeMs <= closedMs + CLOSED_TOLERANCE); // a closed stub stays closed whatever touched its mtime (git/copy); logs can be edited after close
  let liveTr = false;
  if (isStub(f) && !isClosed) {
    const x = stubTranscript(p?.raw || '');
    let ts = null; if (x && existsSync(x)) try { ts = statSync(x); } catch {}
    liveTr = (ts ? now - ts.mtimeMs : fileAgeMs) < TRANSCRIPT_FRESH;
  }
  return { st, fileAgeMs, closedMs, isClosed, fresh: !isClosed && fileAgeMs < LOG_FRESH, liveTr };
}
// Uncurated non-stub logs of a project that are settled (state readable, not fresh): the count `curate --bg` gates on.
export function settledLogCount(proj, now = Date.now()) {
  const dir = join(BANK, 'work', proj, 'log');
  return mds(dir).filter(f => {
    if (isStub(f)) return false;
    const t = load2(join(dir, f));
    if (isCuratedText(t)) return false;
    const S = logState(join(dir, f), f, parse(t), now);
    return !!S && !S.fresh;
  }).length;
}
// Stub with nothing to curate (a stub whose log covers the session counts only by its signals).
export function stubNoise(content) {
  const header = (parse(content).body.split('\n').find(l => l.trim())) || '';
  if (extractSignals(content)) return false;
  if (header.includes('transcript for signals only') || header.includes('session wrote a log')) return true;
  const turns = content.match(/^user turns:\s*(\d+)/m), tools = +(content.match(/^tool uses:\s*(\d+)/m)?.[1] ?? 1);
  return !!turns && !(+turns[1] > 1 || tools > 0 || stubSection(content, 'bank writes').length);
}

export const OUTCOME_RE = /^(?:- )?(\S+\.md) (?:->|→) (.+)$/;
export const closedMs = c => Date.parse(parse(c).fm?.closed) || 0;
