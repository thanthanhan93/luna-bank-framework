// Findings entity: the one owner of a curate run's findings.jsonl, the uncapped ledger of every bad event in the run.
// Line: {at, step, role?, attempt?, severity, message, target?, src?}; src is `<log>:<line>`, target a draft or note target.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { runFiles } from './run.mjs';

export const SEVERITIES = ['retry', 'error', 'warn', 'repaired', 'dropped', 'timeout', 'fail'];

// One line per finding; a ledger write failure never fails the caller.
export function appendFinding(dir, { step, role, attempt, severity, message, target, src }) {
  const line = { at: Date.now(), step, ...(role && { role }), ...(attempt && { attempt }), severity, message, ...(target && { target }), ...(src && { src }) };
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
