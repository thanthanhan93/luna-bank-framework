#!/usr/bin/env node
// One-off LBF-123 backfill: dispatch rows for Orca retry workers were recorded with role "?"
// (and one lead as "reviewer"). The action ledger is append-only, so each correction appends a
// new dispatch row for the same dispatch id; readers take the last row per dispatch id.
// Role derivation mirrors roleFromSpec in bin/feature/ledger-hook.mjs (lead markers before
// prompts/agents/<role>.md) read from the worker's live Orca task spec.
// Usage: node tools/backfill-lbf-123-roles.mjs [--apply]
import { readdirSync, appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { BANK } from '../bin/infra/roots.mjs';
import { cfg } from '../bin/infra/config.mjs';

const DISPATCH_IDS = [
  'ctx_2027d71537dc',
  'ctx_93d2bd029e87',
  'ctx_6445b7e16688',
  'ctx_d73ce986b6e9',
  'ctx_5d6088cfd76f',
  'ctx_397f5338758d',
  'ctx_db7d465ebdae',
];

const apply = process.argv.includes('--apply');

/** @param {string[]} args */
const orcaJson = args => {
  let raw = '';
  try {
    raw = execFileSync('orca', [...args, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: cfg('timeouts.orca_ms') });
  } catch (e) {
    console.error(`orca ${args.join(' ')} failed: ${/** @type {Error} */ (e).message}`);
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && 'result' in parsed ? parsed.result : null;
  } catch (e) {
    console.error(`orca ${args.join(' ')}: unparsable output: ${/** @type {Error} */ (e).message}`);
    return null;
  }
};

/** @param {string} specText */
const roleFromSpec = specText => {
  const s = String(specText ?? '');
  if (/prompts\/commands\/lead\/SKILL\.md/i.test(s) || /^[ \t]*\/lead[ \t]+[a-z0-9][a-z0-9_-]*/im.test(s)) return 'lead';
  const m = s.match(/prompts\/agents\/([a-z0-9-]+)\.md/i);
  return m ? m[1].toLowerCase() : '?';
};

/** @param {string} dispatchId */
const taskSpec = dispatchId => {
  const info = orcaJson(['orchestration', 'worker-show', '--dispatch', dispatchId]);
  if (!info || typeof info !== 'object') return '';
  if (typeof info.spec === 'string' && info.spec) return info.spec;
  if (typeof info.task?.spec === 'string' && info.task.spec) return info.task.spec;
  if (typeof info.runId !== 'string' || !info.runId) return '';
  const taskList = orcaJson(['orchestration', 'task-list', '--run', info.runId, '--full']);
  const tasks = Array.isArray(taskList?.tasks) ? taskList.tasks : [];
  for (const t of tasks) {
    if (!t || typeof t !== 'object') continue;
    const tDisp = typeof t.dispatch_id === 'string' ? t.dispatch_id : (typeof t.dispatchId === 'string' ? t.dispatchId : '');
    if (info.taskId && t.id === info.taskId && typeof t.spec === 'string') return t.spec;
    if (!info.taskId && tDisp === dispatchId && typeof t.spec === 'string') return t.spec;
  }
  return '';
};

/** @type {Map<string, { file: string, row: Record<string, any> }>} */
const latest = new Map();
const workDir = join(BANK, 'work');
if (existsSync(workDir)) {
  for (const proj of readdirSync(workDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)) {
    const ledgerDir = join(workDir, proj, 'ledger');
    if (!existsSync(ledgerDir)) continue;
    for (const f of readdirSync(ledgerDir).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort()) {
      const file = join(ledgerDir, f);
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        let row; try { row = JSON.parse(line); } catch { continue; }
        const id = row?.action === 'dispatch' ? row.meta?.dispatch_id : null;
        if (id && DISPATCH_IDS.includes(id)) latest.set(id, { file, row });
      }
    }
  }
}

let changed = 0;
for (const id of DISPATCH_IDS) {
  const found = latest.get(id);
  if (!found) { console.log(`${id}: no dispatch row found, skipped`); continue; }
  const { file, row } = found;
  const role = roleFromSpec(taskSpec(id));
  if (role === '?') { console.log(`${id}: Orca task spec unreachable or names no role, skipped`); continue; }
  if (row.role === role) { console.log(`${id}: already ${role}, skipped`); continue; }
  const detail = `${String(row.detail).replace(/role=[^ ]*/, `role=${role}`)} (role backfilled from the Orca task spec for LBF-123)`;
  const correction = { ...row, t: new Date().toISOString(), role, detail };
  console.log(`${id}: ${row.role} -> ${role} (${file})${apply ? '' : ' [dry-run]'}`);
  if (!apply) continue;
  appendFileSync(file, JSON.stringify(correction) + '\n', 'utf8');
  changed++;
}
console.log(apply ? `appended ${changed} correction row(s)` : 'dry-run only; rerun with --apply to write');
