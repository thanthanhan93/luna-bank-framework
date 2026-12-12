// Collector for kind `curate-run` (row shape: bin/entity/audit-kinds.mjs): one row per run from whatever the run left (run dir files, ledger lines, or the ledger alone).
import { existsSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { tryJson } from '../../../infra/util.mjs';
import { dayOf, weekOfDay } from '../../../entity/period.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import { RUN_RE, runFilesOrFlat } from '../../../entity/run.mjs';
import { countFindings } from '../../../entity/findings.mjs';
import { readStatus, runState, readRunEndsByRun, runDay } from '../../../entity/run-state.mjs';
import { applyLists, entryKind } from '../../../entity/curate-apply.mjs';
import { readRunArtifacts } from '../../../entity/curate-artifacts.mjs';

const RUN_FILES = ['status', 'units', 'drafts', 'apply', 'committed', 'roles', 'findings'];

/** @param {number[]} xs */
const sum = xs => xs.reduce((a, b) => a + b, 0);

/** @param {Array<Record<string, unknown>>} entries */
const layerCounts = entries => {
  /** @type {Record<string, number>} */
  const c = { rule: 0, skill: 0 };
  for (const e of entries) { const k = /** @type {string} */ (entryKind(e)); if (Object.hasOwn(c, k)) c[k]++; }
  return c;
};

/**
 * @param {unknown} a
 * @param {unknown} drafts
 */
function applyCounts(a, drafts) {
  if (!a) return { applied: null, declined: null, vetoed: null, appliedByKind: null, declinedByKind: null, vetoedByKind: null, skippedByKind: null };
  const { applied, declined, vetoed } = applyLists(a);
  /** @type {Record<string, number>} */
  const byKind = { rule: 0, skill: 0, note: 0 };
  for (const e of applied) { const k = entryKind(e); if (k) byKind[k]++; }
  const skipped = Array.isArray(drafts) ? drafts.filter(e => e?.skip) : [];
  return { applied: applied.length, declined: declined.length, vetoed: vetoed.length, appliedByKind: byKind, declinedByKind: layerCounts(declined), vetoedByKind: layerCounts(vetoed), skippedByKind: layerCounts(skipped) };
}

/** Claims, drafts by kind and accepted items by kind and scope, as readRunArtifacts counts them; nulls for a run with no dir. @param {string | null} dir */
export function artifactCounts(dir) {
  if (!dir) return { claimsFact: null, claimsLesson: null, draftedByKind: null, appliedByScope: null };
  const a = readRunArtifacts(dir);
  return { claimsFact: a.claimsFact, claimsLesson: a.claimsLesson, draftedByKind: { note: a.notesNew + a.notesUpdated + a.notesSkip, skill: a.draftsSkill, rule: a.draftsRule }, appliedByScope: a.scopeCounts };
}

/**
 * @param {string} run
 * @param {string | null} dir
 * @param {Array<Record<string, any>>} ends
 * @param {number} now
 */
function runRow(run, dir, ends, now) {
  const F = dir ? runFilesOrFlat(dir) : null;
  const files = /** @type {Record<string, string>} */ (/** @type {unknown} */ (F));
  const has = F ? RUN_FILES.map(k => files[k]).filter(existsSync).map(f => basename(f)) : [];
  const s = dir ? readStatus(dir) : null;
  const last = ends.at(-1);
  const committed = has.includes('committed.txt');
  const state = s ? (runState(/** @type {string} */ (dir), now) ?? s.state ?? 'unknown') : committed ? 'committed' : last?.state ?? 'unknown';
  const drafts = dir ? tryJson(files.drafts) : null;
  const units = dir ? tryJson(files.units) : null;
  const day = runDay(run, ends) ?? dayOf(now);
  return {
    kind: 'curate-run',
    week: weekOfDay(day),
    day,
    run,
    project: s?.project ?? units?.project ?? last?.project ?? null,
    state,
    source: dir ? 'dir' : 'ledger',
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
    ...applyCounts(dir ? tryJson(files.apply) : null, drafts),
    ...artifactCounts(dir),
    findings: dir ? countFindings(dir) : null,
    committed,
    files: ends.length ? [...has, 'runs.jsonl'] : has,
  };
}

/**
 * @param {string} bank
 * @param {number} now
 */
function curateRunRows(bank, now) {
  const cache = curateDir(bank);
  const byRun = readRunEndsByRun(cache);
  /** @type {string[]} */
  let names = [];
  try { names = readdirSync(cache).filter(n => RUN_RE.test(n)); } catch {}
  const runs = [...new Set([...names, ...byRun.keys()])].sort();
  return runs.map(r => runRow(r, names.includes(r) ? join(cache, r) : null, byRun.get(r) || [], now));
}


export default {
  kind: 'curate-run',
  /** @param {{ bank: string, now: number }} ctx */
  collect({ bank, now }) { return curateRunRows(bank, now); },
};
