// Curate batch schema and validation.
import { one } from '../../infra/util.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { CLASSES } from '../../entity/findings.mjs';
import { curatableItems, EXTRACT_SECTIONS } from '../../infra/sections.mjs';

const LABELS = ['lesson'];
const DROP = 'drop';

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
  /** @type {(cls: string, message: string, src?: string) => unknown} */
  const fail = (cls, message, src) => errors.push({ class: cls, message, ...(src && { src }) });
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: [{ class: CLASSES.format, message: '(batch): not a JSON object keyed by log file' }], cands };
  const logs = new Set(unitsInfo.map(u => u.log));
  for (const k of Object.keys(obj)) if (!logs.has(k)) fail(CLASSES.format, `${k}: key is not a unit of this batch`);
  for (const u of unitsInfo) {
    const arr = obj[u.log];
    if (!Array.isArray(arr)) { fail(CLASSES.format, `${u.log}: no key or candidate list is not an array`); continue; }
    arr.forEach((c, i) => {
      /** @type {(m: string) => string} */
      const msg = m => `${u.log}: #${i + 1}: ${m}`;
      if (!c || typeof c !== 'object' || Array.isArray(c)) return fail(CLASSES.format, msg('not an object'));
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
    if (typeof u.logText === 'string') for (const it of curatableItems(u.logText, EXTRACT_SECTIONS)) {
      if (seen.has(`${u.log}:${it.line}`)) continue;
      cands.push({ log: u.log, line: it.line, section: it.section, claim: it.text.trim(), label: DROP, reason: 'no-lesson', id: `${u.log}:${it.line}:1` });
    }
  }
  return { errors, cands };
}
