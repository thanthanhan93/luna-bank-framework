// Log entity: the one owner of the session log file format - name, session id, cwd, date, closed state. Curated state is the folder: `log/` uncurated, `log/archive/` curated.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parse, setFm } from '../infra/frontmatter.mjs';
import { ITEM_ID } from './backlog.mjs';

export const LOG_NAME_HEAD = String.raw`\d{4}-\d\d-\d\d-\d{4}-`; // regex source of the name head <yyyy-mm-dd>-<hhmm>-
export const LOG_NAME_HEAD_RE = new RegExp('^' + LOG_NAME_HEAD); // true when a filename starts like a log
export const logSlug = f => f.replace(LOG_NAME_HEAD_RE, '').replace(/\.md$/, '');
export const archivedLog = f => f.replace(/^((?:.*\/)?work\/[^/]+\/log)\/([^/]+)$/, '$1/archive/$2'); // where curate moves a log path; unchanged when f is no log/<name>
export const logOf = id => String(id).replace(/:\d+:\d+$/, '');
export const logDate = f => (f.match(/^\d{4}-\d{2}-\d{2}/) || ['?'])[0]; // '?' when the name has no date
export const logOpenMs = f => { const m = f.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)-/); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; }; // local time stamped in the name head; 0 when absent

export const section = (t, head) => { const out = []; let on = false; for (const l of t.split('\n')) { if (/^[A-Z][A-Za-z ]*:\s*$/.test(l)) on = l.trim() === `${head}:`; else if (on) out.push(l); } return out.join('\n'); }; // body lines under a plain heading
export const logBacklogId = t => { const re = new RegExp(`\\(backlog (${ITEM_ID})`); for (const s of [section(t, 'Done'), section(t, 'Open'), t]) { const m = s.match(re); if (m) return m[1]; } return ''; }; // the first `(backlog <id>)` tag: Done, then Open, then anywhere; '' when none

export const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || '';
// Platform from the `session:` value: `ses_` or `opencode` / `opencode-...` is opencode, a uuid or bare 8 hex is Claude Code, anything else or no line is `unknown`.
export const LOG_PLATFORMS = ['claude-code', 'opencode', 'unknown'];
export const logPlatform = t => {
  const v = sessionOf(t);
  if (/^(ses_|opencode(-|$))/.test(v)) return 'opencode';
  if (/^([0-9a-f]{8}-[0-9a-f-]+|[0-9a-f]{8})$/.test(v)) return 'claude-code';
  return 'unknown';
};
export const cwdOf = t => t.match(/^cwd:\s*(\S+)/m)?.[1] || '';

export const setClosedFrontmatter = (content, iso = new Date().toISOString(), extra = {}) => setFm(content, { closed: iso, ...extra });
export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) { // stamp `closed:` (plus extra fields) into a log file on disk
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  writeFileSync(file, setClosedFrontmatter(readFileSync(file, 'utf8'), iso, extra));
}
export const closedMs = c => Date.parse(parse(c).fm?.closed) || 0;
export const startedMs = c => Date.parse(parse(c).fm?.started) || 0; // `started:` = first transcript record timestamp (stub frontmatter)
