// Findings entity: the one owner of a curate run's findings.jsonl, the uncapped ledger of every bad event in the run.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseJsonLines } from '../infra/util.mjs';
import { runFiles } from './run.mjs';

export const CLASSES = { format: 'format', omission: 'omission', item: 'item' };

/** @param {string} dir @param {{ step: string, role?: string, attempt?: number, severity: string, class?: string, message: string, target?: string, src?: string }} entry */
export function appendFinding(dir, { step, role, attempt, severity, class: cls, message, target, src }) {
  const line = { at: Date.now(), step, ...(role && { role }), ...(attempt && { attempt }), severity, ...(cls && { class: cls }), message, ...(target && { target }), ...(src && { src }) };
  try {
    const f = runFiles(dir).findings;
    mkdirSync(dirname(f), { recursive: true });
    appendFileSync(f, JSON.stringify(line) + '\n');
  } catch (e) { const err = /** @type {Error} */ (e); console.error(`bank: appendFinding: ${err.message}`); }
}

/** @param {string} dir */
export function readFindings(dir) {
  const f = runFiles(dir).findings;
  let text = '';
  try { text = readFileSync(f, 'utf8'); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`); return []; }
  return parseJsonLines(text, f);
}

/** @param {string} dir */
const stepFolders = dir => { const F = runFiles(dir); return [F.claimsFact, F.claimsGrepped, F.index, F.manifest, F.drafts, F.summary, F.apply, F.body].map(dirname); };

/** @param {string} dir */
export function countFindings(dir) {
  if (!existsSync(runFiles(dir).findings) && !stepFolders(dir).some(existsSync)) return null;
  const bySeverity = /** @type {Record<string, number>} */ ({}), byClass = /** @type {Record<string, number>} */ ({});
  for (const f of readFindings(dir)) {
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    if (f.class) byClass[f.class] = (byClass[f.class] ?? 0) + 1;
  }
  return { bySeverity, byClass };
}
