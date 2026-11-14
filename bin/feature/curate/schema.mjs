// Curate batch and report schemas and validation.
import { one } from '../../infra/util.mjs';
import { DATE_RE } from '../../infra/time.mjs';
import { SKIP_REASONS } from '../../entity/ledger.mjs';
import { isProjectName } from '../../entity/project.mjs';
import { sliceSections, curatableLines, EXTRACT_SECTIONS } from './sections.mjs';

export const LABELS = ['fact', 'lesson'];
export const DROP = 'drop';
export const STATUSES = ['new', 'updated', 'skip'];
export const WRITES = ['new', 'updated'];

// Validate one batch object. unitsInfo: [{log, lines, logText?, stub?, stubLines?, stubText?, orphan?}];
// with logText, every curatable line of the unit log's extract sections must hold a candidate (curatableLines in sections.mjs); an orphan stub unit has no log and is not checked;
// a candidate may set `log` to the unit's stub (line checked against stubLines); has(rel): bank-relative file exists.
// Extractor schema: {line, section, claim, label, scope, keep, quote?}; label in fact|lesson, keep boolean; `target`/`match` rejected.
// `keep: false` candidates normalize to {label: 'drop', reason: 'not-durable'}.
// Every cand gets id `<log>:<line>:<k>` (k = order among claims on one line).
// Returns {errors: ['<log>: <problem>'], cands}.
export function validateBatch(obj, unitsInfo, proj, has) {
  const errors = [], cands = [], seen = new Map();
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: ['(batch): not a JSON object keyed by log file'], cands };
  const logs = new Set(unitsInfo.map(u => u.log));
  for (const k of Object.keys(obj)) if (!logs.has(k)) errors.push(`${k}: key is not a unit of this batch`);
  for (const u of unitsInfo) {
    const arr = obj[u.log];
    if (!Array.isArray(arr)) { errors.push(`${u.log}: no key or candidate list is not an array`); continue; }
    arr.forEach((c, i) => {
      const bad = m => errors.push(`${u.log}: #${i + 1}: ${m}`);
      if (!c || typeof c !== 'object') return bad('not an object');
      if (!LABELS.includes(c.label)) return bad(`label '${c.label}' not in ${LABELS.join('|')}`);
      if (typeof c.section !== 'string' || !c.section.trim()) bad('empty or non-string section');
      if (typeof c.keep !== 'boolean') bad('keep must be a boolean');
      if (c.quote != null && typeof c.quote !== 'string') bad('quote must be a string');
      const fromStub = (c.log != null && u.stub && c.log === u.stub) || (u.orphan && (c.log == null || c.log === u.log));
      const max = fromStub && !u.orphan ? u.stubLines : u.lines, clog = fromStub && !u.orphan ? u.stub : u.log;
      const section = typeof c.section === 'string' ? c.section.trim().replace(/:$/, '').toLowerCase() : '';
      if (c.keep === false && !(fromStub && section === 'signals' && sliceSections(u.stubText || '', ['signals']).some(x => x.line === c.line))) bad('keep false is only allowed for stub signals');
      if (c.log != null && c.log !== u.log && !fromStub) return bad(`log '${c.log}' is not this unit's log or stub`);
      const lineOk = Number.isInteger(c.line) && c.line >= 1 && c.line <= max;
      if (!lineOk) bad(`line ${JSON.stringify(c.line)} not an integer in 1..${max}`);
      if (typeof c.claim !== 'string' || !c.claim.trim()) bad('empty claim');
      for (const key of ['target', 'match']) if (key in c) bad(`'${key}' is not allowed`);
      let out = { ...c, log: clog };
      delete out.quote;
      const q = typeof c.quote === 'string' ? one(c.quote) : '';
      if (q) out.quote = q;
      if (c.keep === false) {
        out = { ...out, label: DROP, reason: 'not-durable' };
      } else {
        const s = c.scope;
        if (typeof s !== 'string' || !(s === proj || s === 'global' || isProjectName(s))) bad(`${c.label} scope '${s}' must be <project>|global`);
        // D4: another project's point goes to that project when it exists; otherwise dropped, run goes on.
        else if (s !== proj && s !== 'global' && !has(`knowledge/${s}`) && !has(`work/${s}`)) {
          out = { ...out, label: DROP, reason: `unknown-project:${s}` };
        }
      }
      if (lineOk) { const key = `${clog}:${c.line}`, n = (seen.get(key) || 0) + 1; seen.set(key, n); out.id = `${key}:${n}`; }
      cands.push(out);
    });
    if (typeof u.logText === 'string' && !u.orphan) for (const l of curatableLines(u.logText, EXTRACT_SECTIONS.log)) if (!seen.has(`${u.log}:${l}`)) errors.push(`${u.log}: line ${l} of ${u.log} has no candidate`);
  }
  return { errors, cands };
}

// Writer report schema: WriterReportEntry {target: <scope>/<slug>, status: new|updated|skip, claims: string[], summary: string (over 80 chars only warns at verify), reason?: 'in-repo'|'dup-note'|'thin'|'pointer'|'unstable'|'procedure'|'user-ordered', ungrepped?: boolean, note?: string, skipped_before?: {date: 'YYYY-MM-DD', reason: string} (R5)}. Returns problems ([] = ok).
export function validateReport(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['not an object'];
  const tOk = typeof r.target === 'string' && /^[^/]+\/[^/]+$/.test(r.target) && !r.target.split('/').some(s => s === '.' || s === '..');
  if (!tOk) e.push(`target '${r.target}' must be <scope>/<slug>`);
  if (!STATUSES.includes(r.status)) e.push(`status '${r.status}' not in ${STATUSES.join('|')}`);
  if (typeof r.summary !== 'string' || !r.summary.trim()) e.push('summary missing');
  if (!Array.isArray(r.claims) || r.claims.length === 0 || !r.claims.every(id => typeof id === 'string' && id.trim())) {
    e.push('claims must be a non-empty array');
  }
  if (r.status === 'skip') {
    if (!r.reason || !SKIP_REASONS.includes(r.reason)) {
      e.push(`skip needs reason in ${SKIP_REASONS.join('|')}`);
    }
  }
  if (r.ungrepped !== undefined && typeof r.ungrepped !== 'boolean') {
    e.push('ungrepped must be boolean');
  }
  if (r.skipped_before !== undefined) {
    const sb = r.skipped_before;
    const ok = sb && typeof sb === 'object' && !Array.isArray(sb)
      && typeof sb.date === 'string' && DATE_RE.test(sb.date)
      && typeof sb.reason === 'string' && sb.reason.trim() !== '';
    if (!ok) e.push('skipped_before must be {date, reason}');
  }
  return e;
}
