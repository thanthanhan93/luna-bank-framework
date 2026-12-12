// Log entity: the one owner of the session log file format - name, session id, cwd, date, closed state. Curated state is the folder: `log/` uncurated, `log/archive/` curated.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { basename } from 'node:path';
import { parse, setFm } from '../infra/frontmatter.mjs';
import { BANK } from '../infra/roots.mjs';
import { ITEM_ID } from './backlog.mjs';
import { appendAction } from './action-ledger.mjs';

export const LOG_NAME_HEAD = String.raw`\d{4}-\d\d-\d\d-\d{4}-`;
export const LOG_NAME_HEAD_RE = new RegExp('^' + LOG_NAME_HEAD);
/** @param {string} f */
export const logSlug = f => f.replace(LOG_NAME_HEAD_RE, '').replace(/\.md$/, '');
/** @param {string} f */
export const archivedLog = f => f.replace(/^((?:.*\/)?work\/[^/]+\/log)\/([^/]+)$/, '$1/archive/$2');
/** @param {unknown} id */
export const logOf = id => String(id).replace(/:\d+:\d+$/, '');
/** @param {string} f */
export const logDate = f => (f.match(/^\d{4}-\d{2}-\d{2}/) || ['?'])[0];
/** @param {string} f */
export const logOpenMs = f => { const m = f.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)-/); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; };

/** @param {string} t @param {string} head */
export const section = (t, head) => { const out = []; let on = false; for (const l of t.split('\n')) { if (/^[A-Z][A-Za-z ]*:\s*$/.test(l)) on = l.trim() === `${head}:`; else if (on) out.push(l); } return out.join('\n'); };
/** @param {string} t */
export const logBacklogId = t => { const re = new RegExp(`\\(backlog (${ITEM_ID})`); for (const s of [section(t, 'Done'), section(t, 'Open'), t]) { const m = s.match(re); if (m) return m[1]; } return ''; };

/** @param {string} t */
export const sessionOf = t => t.match(/^session:\s*(\S+)/m)?.[1] || '';
const PI_STUB_HEAD_RE = /^# Log stub \(pi\b/;
const PI_TRANSCRIPT_VAL_RE = /\/\.pi\/agent\/sessions\//;
const STUB_META_RE = /^(?:session|transcript|cwd|branch|item):(?:\s|$)/;
const AGY_TRANSCRIPT_VAL_RE = /\/antigravity-cli\/|\/\.gemini\/antigravity\//;
/** @param {string} t @param {RegExp} valRe @param {RegExp} [headRe] */
function stubMatches(t, valRe, headRe) {
  const { fm, body } = parse(t);
  if (typeof fm?.transcript === 'string' && valRe.test(fm.transcript)) return true;
  const lines = body.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i < lines.length && lines[i].startsWith('# Log stub (')) {
    if (headRe?.test(lines[i])) return true;
    i++;
    while (i < lines.length && !lines[i].trim()) i++;
  }
  for (; i < lines.length && STUB_META_RE.test(lines[i]); i++) {
    const m = lines[i].match(/^transcript:\s*(.*)$/);
    if (m && valRe.test(m[1])) return true;
  }
  return false;
}
export const LOG_PLATFORMS = ['claude-code', 'opencode', 'agy', 'unknown'];
/** @param {string} t */
export const logPlatform = t => {
  const v = sessionOf(t);
  if (/^(ses_|opencode(-|$))/.test(v)) return 'opencode';
  if (/^([0-9a-f]{8}-[0-9a-f-]+|[0-9a-f]{8})$/.test(v)) {
    if (stubMatches(t, PI_TRANSCRIPT_VAL_RE, PI_STUB_HEAD_RE)) return 'unknown';
    return stubMatches(t, AGY_TRANSCRIPT_VAL_RE) ? 'agy' : 'claude-code';
  }
  return 'unknown';
};
/** @param {string} t */
export const cwdOf = t => t.match(/^cwd:\s*(\S+)/m)?.[1] || '';

/** @param {string} content @param {string} [iso] @param {Record<string, string>} [extra] */
export const setClosedFrontmatter = (content, iso = new Date().toISOString(), extra = {}) => setFm(content, { closed: iso, ...extra });
/** @param {string} file @param {string} [iso] @param {Record<string, string>} [extra] */
export function closeLogFile(file, iso = new Date().toISOString(), extra = {}) {
  if (!file || !existsSync(file)) throw new Error(`file not found: ${file}`);
  writeFileSync(file, setClosedFrontmatter(readFileSync(file, 'utf8'), iso, extra));
}
/** @param {string} file @param {string} [iso] @param {Record<string, string>} [extra] */
export function closeLogRecorded(file, iso = new Date().toISOString(), extra = {}) {
  closeLogFile(file, iso, extra);
  const proj = String(file).replace(/\\/g, '/').match(/(?:^|\/)work\/([^/]+)\/log\/([^/]+)$/)?.[1];
  const item = logBacklogId(readFileSync(file, 'utf8')) || undefined;
  appendAction(
    { ...(proj ? { project: proj } : {}), ...(item !== undefined ? { item } : {}), action: 'log:close', detail: basename(file) },
    { bank: BANK },
  );
}
/** @param {string} c */
export const closedMs = c => Date.parse(parse(c).fm?.closed) || 0;
/** @param {string} c */
export const startedMs = c => Date.parse(parse(c).fm?.started) || 0;
