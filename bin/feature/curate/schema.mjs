// Curate batch and report schemas and validation.
import { one } from '../../infra/util.mjs';
import { DATE_RE } from '../../infra/time.mjs';
import { SKIP_REASONS } from '../../entity/ledger.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { CLASSES } from '../../entity/findings.mjs';
import { curatableLines, EXTRACT_SECTIONS } from './sections.mjs';

const LABELS = ['fact', 'lesson'];
const DROP = 'drop';
const STATUSES = ['new', 'updated', 'skip'];
export const WRITES = ['new', 'updated'];

/**
 * @param {Record<string, unknown>} obj
 * @param {Array<{ log: string, lines: number, logText?: string }>} unitsInfo
 * @param {string} proj
 * @param {(p: string) => boolean} has
 */
export function validateBatch(obj, unitsInfo, proj, has) {
  /** @type {Array<{ class: string, message: string, src?: string }>} */
  const errors = [];
  /** @type {Array<Record<string, unknown>>} */
  const cands = [];
  const seen = new Map();
  /** @type {(cls: string, message: string, src?: string) => void} */
  const fail = (cls, message, src) => { errors.push({ class: cls, message, ...(src && { src }) }); };
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: [{ class: CLASSES.format, message: '(batch): not a JSON object keyed by log file' }], cands };
  const logs = new Set(unitsInfo.map(u => u.log));
  for (const k of Object.keys(obj)) if (!logs.has(k)) fail(CLASSES.format, `${k}: key is not a unit of this batch`);
  for (const u of unitsInfo) {
    const arr = obj[u.log];
    if (!Array.isArray(arr)) { fail(CLASSES.format, `${u.log}: no key or candidate list is not an array`); continue; }
    arr.forEach((c, i) => {
      /** @type {(m: string) => string} */
      const msg = m => `${u.log}: #${i + 1}: ${m}`;
      if (!c || typeof c !== 'object' || Array.isArray(c)) { fail(CLASSES.format, msg('not an object')); return; }
      const src = Number.isInteger(c.line) ? `${u.log}:${c.line}` : undefined;
      /** @type {string | null} */
      let invalid = null;
      /** @type {(m: string) => void} */
      const bad = m => { fail(CLASSES.item, msg(m), src); invalid ??= m; };
      if (!LABELS.includes(c.label)) bad(`label '${c.label}' not in ${LABELS.join('|')}`);
      if (typeof c.section !== 'string' || !c.section.trim()) bad('empty or non-string section');
      if (c.quote != null && typeof c.quote !== 'string') bad('quote must be a string');
      if (c.log != null && c.log !== u.log) bad(`log '${c.log}' is not this unit's log`);
      const lineOk = Number.isInteger(c.line) && c.line >= 1 && c.line <= u.lines;
      if (!lineOk) bad(`line ${JSON.stringify(c.line)} not an integer in 1..${u.lines}`);
      if (typeof c.claim !== 'string' || !c.claim.trim()) bad('empty claim');
      for (const key of ['target', 'match']) if (key in c) bad(`'${key}' is not allowed`);
      let out = { ...c, log: u.log };
      delete out.keep;
      delete out.quote;
      const q = typeof c.quote === 'string' ? one(c.quote) : '';
      if (q) out.quote = q;
      const s = c.scope;
      if (typeof s !== 'string' || !(s === proj || s === 'global' || isProjectName(s))) bad(`${c.label} scope '${s}' must be <project>|global`);
      else if (s !== proj && s !== 'global' && !has(`knowledge/${s}`) && !has(`work/${s}`)) {
        out = { ...out, label: DROP, reason: `unknown-project:${s}` };
      }
      if (invalid) out = { ...out, label: DROP, reason: `invalid: ${invalid}`, ...(src && { src }) };
      if (lineOk && !invalid) { const key = `${u.log}:${c.line}`, n = (seen.get(key) || 0) + 1; seen.set(key, n); out.id = `${key}:${n}`; }
      cands.push(out);
    });
    if (typeof u.logText === 'string') for (const l of curatableLines(u.logText, EXTRACT_SECTIONS)) if (!seen.has(`${u.log}:${l}`)) fail(CLASSES.omission, `${u.log}: line ${l} of ${u.log} has no candidate`, `${u.log}:${l}`);
  }
  return { errors, cands };
}

/** @param {{ target?: unknown, status?: unknown, summary?: unknown, claims?: unknown, reason?: unknown, ungrepped?: unknown, skipped_before?: unknown }} r */
export function validateReport(r) {
  /** @type {string[]} */
  const e = [];
  if (!r || typeof r !== 'object') return ['not an object'];
  const tOk = typeof r.target === 'string' && /^[^/]+\/[^/]+$/.test(r.target) && !r.target.split('/').some(s => s === '.' || s === '..');
  if (!tOk) e.push(`target '${r.target}' must be <scope>/<slug>`);
  if (!STATUSES.includes(/** @type {string} */ (r.status))) e.push(`status '${r.status}' not in ${STATUSES.join('|')}`);
  if (typeof r.summary !== 'string' || !r.summary.trim()) e.push('summary missing');
  if (!Array.isArray(r.claims) || r.claims.length === 0 || !r.claims.every(id => typeof id === 'string' && id.trim())) {
    e.push('claims must be a non-empty array');
  }
  if (r.status === 'skip') {
    if (!r.reason || !SKIP_REASONS.includes(/** @type {string} */ (r.reason))) {
      e.push(`skip needs reason in ${SKIP_REASONS.join('|')}`);
    }
  }
  if (r.ungrepped !== undefined && typeof r.ungrepped !== 'boolean') {
    e.push('ungrepped must be boolean');
  }
  if (r.skipped_before !== undefined) {
    const sb = /** @type {{ date?: unknown, reason?: unknown } | null} */ (r.skipped_before);
    const ok = sb && typeof sb === 'object' && !Array.isArray(sb)
      && typeof sb.date === 'string' && DATE_RE.test(sb.date)
      && typeof sb.reason === 'string' && sb.reason.trim() !== '';
    if (!ok) e.push('skipped_before must be {date, reason}');
  }
  return e;
}
