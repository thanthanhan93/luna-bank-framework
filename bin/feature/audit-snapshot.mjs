// `bank audit snapshot [--due] [--bg]`: weekly snapshot of per-machine data into the audit history file (audit spec R6). Row shapes: bin/entity/audit-history.mjs.
// Hot path (SessionStart runs `--due --bg`): static imports are entity/infra only; check.mjs loads lazily inside the snapshot.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { BANK, ROOT } from '../infra/roots.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { takeLock, lockToken, releaseLock } from '../infra/lock.mjs';
import { tryJson } from '../infra/util.mjs';
import { appendRows, readHistory, isoWeek, lastSnapshotAt, migrateAudit, HISTORY_REL } from '../entity/audit-history.mjs';
import { auditDir, curateDir, ensureCache } from '../entity/cache.mjs';
import { RUN_RE, runFilesOrFlat } from '../entity/run.mjs';
import { countFindings } from '../entity/findings.mjs';
import { readStatus, runState, readRunEnds } from '../entity/run-state.mjs';
import { readSignals, SIGNAL_KINDS, SIGNAL_RESULTS } from '../entity/guard-signal.mjs';
import { applyLists, entryKind } from '../entity/curate-apply.mjs';
import { mergedPrs } from '../infra/gh.mjs';

const RUN_FILES = ['status', 'units', 'drafts', 'apply', 'committed', 'roles', 'findings']; // keys of runFilesOrFlat

// Run id stamp is UTC (run.mjs runStamp): yyyymmdd-hhmmss.
const runStart = run => { const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(run); return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null; };
const sum = xs => xs.reduce((a, b) => a + b, 0);

function applyCounts(a) {
  if (!a) return { applied: null, declined: null, vetoed: null, appliedByKind: null };
  const { applied, declined, vetoed } = applyLists(a);
  const byKind = { rule: 0, skill: 0, note: 0 };
  for (const e of applied) { const k = entryKind(e); if (k) byKind[k]++; }
  return { applied: applied.length, declined: declined.length, vetoed: vetoed.length, appliedByKind: byKind };
}

// One curate-run row from whatever the run left: run dir files, ledger lines, or the ledger alone for a pruned dir.
function runRow(run, dir, ends, now) {
  const F = dir ? runFilesOrFlat(dir) : null;
  const has = F ? RUN_FILES.map(k => F[k]).filter(existsSync).map(f => basename(f)) : [];
  const s = dir ? readStatus(dir) : null;
  const last = ends.at(-1);
  const committed = has.includes('committed.txt');
  const state = s ? (runState(dir, now) ?? s.state ?? 'unknown') : committed ? 'committed' : last?.state ?? 'unknown';
  const drafts = dir ? tryJson(F.drafts) : null;
  const units = dir ? tryJson(F.units) : null;
  return {
    kind: 'curate-run',
    week: isoWeek(runStart(run) ?? new Date(now)),
    run,
    project: s?.project ?? units?.project ?? last?.project ?? null,
    state,
    step: s?.step ?? last?.step ?? null,
    class: s?.class ?? last?.class ?? null,
    costUsd: s?.costUsd ?? (ends.length ? sum(ends.map(e => e.costUsd ?? 0)) : null),
    costUnknown: s?.costUnknown ?? (ends.length ? sum(ends.map(e => e.costUnknown ?? 0)) : null),
    roleCosts: s?.roleCosts ?? null,
    durationMs: ends.length ? sum(ends.map(e => e.durationMs ?? 0)) : null,
    manual: s?.manual ?? last?.manual ?? null,
    drafts: Array.isArray(drafts) ? drafts.length : s?.counts?.drafts ?? null,
    newNotes: s?.counts?.newNotes ?? null,
    updates: s?.counts?.updates ?? null,
    ...applyCounts(dir ? tryJson(F.apply) : null),
    findings: dir ? countFindings(dir) : null,
    committed,
    files: ends.length ? [...has, 'runs.jsonl'] : has,
  };
}

function curateRunRows(bank, now) {
  const cache = curateDir(bank), byRun = new Map();
  for (const e of readRunEnds(cache)) if (typeof e?.run === 'string') byRun.set(e.run, [...(byRun.get(e.run) || []), e]);
  let names = [];
  try { names = readdirSync(cache).filter(n => RUN_RE.test(n)); } catch {}
  const runs = [...new Set([...names, ...byRun.keys()])].sort();
  return runs.map(r => runRow(r, names.includes(r) ? join(cache, r) : null, byRun.get(r) || [], now));
}

function guardRows(bank, now) {
  const current = isoWeek(new Date(now)), groups = new Map();
  for (const r of readSignals(bank, { withProject: true })) {
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t) || typeof r.guard !== 'string') continue;
    const week = isoWeek(new Date(t));
    if (week >= current) continue;
    const id = `${week}|${r.project}|${r.guard}`;
    let g = groups.get(id);
    if (!g) groups.set(id, g = { kind: 'guard', week, project: r.project, guard: r.guard, kinds: Object.fromEntries(SIGNAL_KINDS.map(k => [k, 0])), results: Object.fromEntries(SIGNAL_RESULTS.map(k => [k, 0])) });
    if (Object.hasOwn(g.kinds, r.kind)) g.kinds[r.kind]++;
    if (Object.hasOwn(g.results, r.result)) g.results[r.result]++;
  }
  return [...groups.values()];
}

async function contextRows() {
  const { checkData } = await import('./check.mjs');
  const { CONTEXT_WARN } = await import('./context.mjs');
  return checkData(true).sizes.map(({ scope, rules, works, index, lines, skills, total, session }) => ({ kind: 'context-size', scope, rules, works, index, lines, skills, total, session, warn: CONTEXT_WARN }));
}

// A failed transcript scan marks the snapshot partial (as a failed measure does), so the next session retries.
async function skillUseRows(bank, now, failed) {
  try { const { weeklyUse } = await import('./skill-use.mjs'); return weeklyUse({ bank, now }); }
  catch (e) { failed.push({ id: 'skill-use', error: e.message }); return []; }
}

// session-cost rows (cost per session and agent, bin/feature/audit-session-cost.mjs, loaded lazily); a failed scan marks the snapshot partial.
// Splits a session-cost scan against the rows the history already holds: `rows` is what the history will hold (kept rows plus fresh ones), so the measures never read a resumed session's running totals twice; `fresh` is what to append. A written row keeps its totals: the calls after it are not counted.
export function foldSessionCost(scan, history) {
  const id = r => `${r.platform}|${r.session}|${r.platform === 'opencode' ? '' : r.agent}`; // the history key without its week
  const kept = history.filter(r => r.kind === 'session-cost'), written = new Set(kept.map(id));
  const fresh = scan.rows.filter(r => !written.has(id(r)));
  return { ...scan, rows: [...kept, ...fresh], fresh };
}

async function sessionCostData(bank, now, failed) {
  try { const { sessionCostRows } = await import('./audit-session-cost.mjs'); return foldSessionCost(await sessionCostRows({ now }), readHistory(bank)); }
  catch (e) { failed.push({ id: 'session-cost', error: e.message }); return { rows: [], missing: [], fresh: [] }; }
}

const isDue = (bank, now = Date.now()) => { const at = lastSnapshotAt(bank); return at === null || now - at >= cfg('audit.snapshot_days') * DAY_MS; };

export async function snapshot(bank = BANK, now = Date.now()) {
  ensureCache(bank);
  const dir = auditDir(bank);
  if (!takeLock(dir, now)) return { locked: true };
  const token = lockToken(dir);
  try {
    migrateAudit(bank);
    const context = await contextRows();
    const { measureRows } = await import('./audit-measures.mjs');
    const scFailed = [], sessionCost = await sessionCostData(bank, now, scFailed);
    let prs;
    const loadPrs = fields => { if (prs === undefined) prs = mergedPrs(ROOT, fields); if (!prs) throw new Error('gh pr list failed'); return prs; };
    const ctx = { bank, repo: ROOT, now, contextRows: context, prs: loadPrs, sessionCost };
    const measures = measureRows(ctx);
    measures.failed.push(...scFailed);
    const skillUse = await skillUseRows(bank, now, measures.failed);
    const rows = [...curateRunRows(bank, now), ...guardRows(bank, now), ...context, ...measures.rows, ...sessionCost.fresh, ...skillUse];
    const written = appendRows(bank, rows, new Date(now));
    written.push(...appendRows(bank, [{ kind: 'snapshot', ...(measures.failed.length && { partial: true }) }], new Date(now)));
    const counts = {};
    for (const r of written) counts[r.kind] = (counts[r.kind] || 0) + 1;
    return { counts, failed: measures.failed.map(f => `${f.id}: ${f.error}`) };
  } finally { releaseLock(dir, token); }
}

export async function auditMain([sub, ...args]) {
  if (sub !== 'snapshot') { console.error('usage: bank.mjs audit snapshot [--due] [--bg]'); return 2; }
  const due = args.includes('--due'), bg = args.includes('--bg');
  if (!existsSync(BANK)) { if (!bg) console.error(`bank: audit: no bank at ${BANK}`); return bg ? 0 : 1; }
  if (bg) { // hook path: cheap due check here, the snapshot in a detached child; always exit 0
    try {
      if (!due || isDue(BANK)) {
        const c = spawn(process.execPath, [join(ROOT, 'bin', 'bank.mjs'), 'audit', 'snapshot', ...(due ? ['--due'] : [])], { detached: true, stdio: 'ignore', env: process.env });
        c.on('error', () => {});
        c.unref();
      }
    } catch {}
    return 0;
  }
  if (due && !isDue(BANK)) { console.log(`audit snapshot: not due (last ${new Date(lastSnapshotAt(BANK)).toISOString()})`); return 0; }
  try {
    const r = await snapshot(BANK);
    if (r.locked) { console.error('bank: audit snapshot: another snapshot holds the lock'); return 1; }
    const total = readHistory(BANK).length;
    for (const f of r.failed) console.error(`bank: audit snapshot: measure skipped: ${f}`);
    console.log(`audit snapshot: ${Object.entries(r.counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'no new rows'} -> ${HISTORY_REL} (${total} rows)`);
    return 0;
  } catch (e) { console.error(`bank: audit snapshot: ${e.message}`); return 1; }
}
