// Findings entity: the one owner of a curate run's findings.jsonl, the uncapped ledger of every bad event in the run.
// Line: {at, step, role?, attempt?, severity, class?, message, target?, src?}; src is `<log>:<line>`, target a draft or note target.
// class (error lines of validate and verify): format = the next step cannot parse or use the output; omission = something left out (accepted after the retry); item = one bad item (dropped after the retry).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { runFiles } from './run.mjs';

export const SEVERITIES = ['retry', 'error', 'warn', 'repaired', 'dropped', 'timeout', 'fail'];
export const CLASSES = { format: 'format', omission: 'omission', item: 'item' };

// One line per finding; a ledger write failure never fails the caller.
export function appendFinding(dir, { step, role, attempt, severity, class: cls, message, target, src }) {
  const line = { at: Date.now(), step, ...(role && { role }), ...(attempt && { attempt }), severity, ...(cls && { class: cls }), message, ...(target && { target }), ...(src && { src }) };
  try {
    const f = runFiles(dir).findings;
    mkdirSync(dirname(f), { recursive: true });
    appendFileSync(f, JSON.stringify(line) + '\n');
  } catch { /* the ledger is best effort */ }
}

// Findings of a run in write order; an unreadable file is none, a bad line is skipped.
export function readFindings(dir) {
  let text = '';
  try { text = readFileSync(runFiles(dir).findings, 'utf8'); } catch { return []; }
  return text.split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
}

// A run in the step-folder layout has a ledger even when no bad event created the file; a flat-layout run (old, pruned 30 days after review) has none.
const stepFolders = dir => { const F = runFiles(dir); return [F.claimsFact, F.claimsGrepped, F.index, F.manifest, F.drafts, F.summary, F.apply, F.body].map(dirname); };

// Counts of a run's findings by severity and class; null for a flat-layout run, so it is not read as zero findings.
export function countFindings(dir) {
  if (!existsSync(runFiles(dir).findings) && !stepFolders(dir).some(existsSync)) return null;
  const bySeverity = {}, byClass = {};
  for (const f of readFindings(dir)) {
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    if (f.class) byClass[f.class] = (byClass[f.class] ?? 0) + 1;
  }
  return { bySeverity, byClass };
}
