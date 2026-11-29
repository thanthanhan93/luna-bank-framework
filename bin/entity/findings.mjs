// Findings entity: the one owner of a curate run's findings.jsonl, the uncapped ledger of every bad event in the run.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseJsonLines } from '../infra/util.mjs';
import { runFiles } from './run.mjs';

export const CLASSES = { format: 'format', omission: 'omission', item: 'item' };

export function appendFinding(dir, { step, role, attempt, severity, class: cls, message, target, src }) {
  const line = { at: Date.now(), step, ...(role && { role }), ...(attempt && { attempt }), severity, ...(cls && { class: cls }), message, ...(target && { target }), ...(src && { src }) };
  try {
    const f = runFiles(dir).findings;
    mkdirSync(dirname(f), { recursive: true });
    appendFileSync(f, JSON.stringify(line) + '\n');
  } catch (e) { console.error(`bank: appendFinding: ${e.message}`); }
}

export function readFindings(dir) {
  const f = runFiles(dir).findings;
  let text = '';
  try { text = readFileSync(f, 'utf8'); } catch (e) { if (e?.code !== 'ENOENT') console.error(`bank: ${f}: ${e.message}`); return []; }
  return parseJsonLines(text, f);
}

const stepFolders = dir => { const F = runFiles(dir); return [F.claimsFact, F.claimsGrepped, F.index, F.manifest, F.drafts, F.summary, F.apply, F.body].map(dirname); };

export function countFindings(dir) {
  if (!existsSync(runFiles(dir).findings) && !stepFolders(dir).some(existsSync)) return null;
  const bySeverity = {}, byClass = {};
  for (const f of readFindings(dir)) {
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    if (f.class) byClass[f.class] = (byClass[f.class] ?? 0) + 1;
  }
  return { bySeverity, byClass };
}
