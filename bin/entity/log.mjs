// Log entity: the one owner of the session log file format - name, session id, cwd, date, closed state and the `curated:` marker.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parse, setFm, unitHash } from '../infra/frontmatter.mjs';
import { ITEM_ID } from './backlog.mjs';

export const LOG_NAME_HEAD = String.raw`\d{4}-\d\d-\d\d-\d{4}-`; // regex source of the name head <yyyy-mm-dd>-<hhmm>-
export const LOG_NAME_HEAD_RE = new RegExp('^' + LOG_NAME_HEAD); // true when a filename starts like a log
export const logSlug = f => f.replace(LOG_NAME_HEAD_RE, '').replace(/\.md$/, '');
export const logOf = id => String(id).replace(/:\d+:\d+$/, '');
export const logDate = f => (f.match(/^\d{4}-\d{2}-\d{2}/) || ['?'])[0]; // '?' when the name has no date
export const logOpenMs = f => { const m = f.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)-/); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; }; // local time stamped in the name head; 0 when absent

const section = (t, head) => { const out = []; let on = false; for (const l of t.split('\n')) { if (/^[A-Z][A-Za-z ]*:\s*$/.test(l)) on = l.trim() === `${head}:`; else if (on) out.push(l); } return out.join('\n'); }; // body lines under a plain heading
export const logBacklogId = t => { const re = new RegExp(`\\(backlog (${ITEM_ID})`); for (const s of [section(t, 'Done'), section(t, 'Open'), t]) { const m = s.match(re); if (m) return m[1]; } return ''; }; // the first `(backlog <id>)` tag: Done, then Open, then anywhere; '' when none

export const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || '';
export const cwdOf = t => t.match(/^cwd:\s*(\S+)/m)?.[1] || '';

export const setClosedFrontmatter = (content, iso = new Date().toISOString(), extra = {}) => setFm(content, { closed: iso, ...extra });
export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) { // stamp `closed:` (plus extra fields) into a log file on disk
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  writeFileSync(file, setClosedFrontmatter(readFileSync(file, 'utf8'), iso, extra));
}
export const closedMs = c => Date.parse(parse(c).fm?.closed) || 0;
export const startedMs = c => Date.parse(parse(c).fm?.started) || 0; // `started:` = first transcript record timestamp (stub frontmatter)

// `curated: <run-id> [<12hex>]`. Hash token (logs) must match current content; no hash (stubs, legacy stamps) = curated.
export const curatedTokens = fm => String(fm?.curated || '').split(/\s+/).filter(Boolean);
export const isCuratedText = t => {
  const [run, h] = curatedTokens(parse(t).fm);
  return !!run && (!h || h === unitHash(t).slice(0, 12));
};
// Stamp `curated:` on a log text. withHash (logs): `<run> <hash12>` of the setFm-normalised text, so a later edit uncurates it; without (stubs): the plain run id. Idempotent.
export const stampCurated = (text, run, withHash = true) => {
  const u = setFm(text, { curated: run });
  return withHash ? setFm(u, { curated: `${run} ${unitHash(u).slice(0, 12)}` }) : u;
};
