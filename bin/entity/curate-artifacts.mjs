// Curate run-dir artifacts entity: the one reader of what a run dir holds (roles, claims, notes manifest, drafts, apply, findings) as counts. Used by: bin/feature/audit/curate-cache.mjs, bin/feature/audit/collect/curate-run.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tryJson, parseJsonLines } from '../infra/util.mjs';

/** @param {string} file */
export function readJsonLines(file) {
  let raw = '';
  try {
    raw = readFileSync(file, 'utf8');
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e)?.code !== 'ENOENT') {
      console.error(`bank: ${file}: ${/** @type {Error} */ (e).message}`);
    }
    return [];
  }
  return parseJsonLines(raw, file).filter((obj) => obj && typeof obj === 'object');
}

/** @param {{ scope?: string, target?: unknown }} item */
const isGlobalTarget = (item) =>
  item?.scope === 'global' || /^global\//.test(String(item?.target ?? '')) || /\/global\//.test(String(item?.target ?? ''));

/** @param {{ kind?: string, target?: unknown }} item */
const itemKindOf = (item) =>
  (item?.kind === 'rule' || /^rules\//.test(String(item?.target ?? ''))) ? 'rule' : 'skill';

/** @param {string} dir */
export function readRunArtifacts(dir) {
  const roles = readJsonLines(join(dir, 'roles.jsonl'));
  const cf = tryJson(join(dir, 'validate', 'claims-fact.json')) ?? tryJson(join(dir, 'claims-fact.json'));
  const claimsFact = Array.isArray(cf) ? cf.length : 0;
  const cl = tryJson(join(dir, 'validate', 'claims-lesson.json')) ?? tryJson(join(dir, 'claims-lesson.json'));
  const claimsLesson = Array.isArray(cl) ? cl.length : 0;

  let notesNew = 0, notesUpdated = 0, notesSkip = 0, manifestTotal = 0;
  const scopeCounts = { note: { project: 0, global: 0 }, skill: { project: 0, global: 0 }, rule: { project: 0, global: 0 } };
  const man = tryJson(join(dir, 'write', 'manifest.json')) ?? tryJson(join(dir, 'writer', 'manifest.json'));
  if (Array.isArray(man)) {
    manifestTotal = man.length;
    for (const m of man) {
      if (m.status === 'new') {
        notesNew++;
        scopeCounts.note[isGlobalTarget(m) ? 'global' : 'project']++;
      } else if (m.status === 'updated') {
        notesUpdated++;
        scopeCounts.note[isGlobalTarget(m) ? 'global' : 'project']++;
      } else if (m.status === 'skip') notesSkip++;
    }
  }

  let draftsTotal = 0, draftsSkipped = 0, draftsSkill = 0, draftsRule = 0;
  const dr = tryJson(join(dir, 'draft', 'drafts.json')) ?? tryJson(join(dir, 'drafts.json'));
  if (Array.isArray(dr)) {
    draftsTotal = dr.length;
    for (const d of dr) {
      if (d.skip) draftsSkipped++;
      if (itemKindOf(d) === 'rule') draftsRule++;
      else draftsSkill++;
    }
  }

  let appliedCount = 0, appliedSkill = 0, appliedRule = 0, declinedCount = 0, vetoedCount = 0;
  const declineReasons = new Map();
  const reviewMinSamples = /** @type {number[]} */ ([]);
  const ap = tryJson(join(dir, 'apply', 'apply.json')) ?? tryJson(join(dir, 'apply.json'));
  if (Array.isArray(ap)) {
    for (const item of ap) {
      if (item.outcome === 'applied') {
        appliedCount++;
        const k = itemKindOf(item);
        if (k === 'rule') appliedRule++; else appliedSkill++;
        scopeCounts[k][isGlobalTarget(item) ? 'global' : 'project']++;
      } else if (item.outcome === 'declined') {
        declinedCount++;
        const rsn = item.reason || 'other';
        declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + 1);
      } else if (item.outcome === 'vetoed') vetoedCount++;
    }
  } else if (ap && typeof ap === 'object') {
    const app = Array.isArray(ap.applied) ? ap.applied : [];
    const dec = Array.isArray(ap.declined) ? ap.declined : [];
    const vet = Array.isArray(ap.vetoed) ? ap.vetoed : [];
    appliedCount = app.length;
    declinedCount = dec.length;
    vetoedCount = vet.length;
    for (const item of app) {
      const k = itemKindOf(item);
      if (k === 'rule') appliedRule++; else appliedSkill++;
      scopeCounts[k][isGlobalTarget(item) ? 'global' : 'project']++;
    }
    for (const item of [...app, ...dec, ...vet]) {
      if (Number.isFinite(item.shownAt) && Number.isFinite(item.appliedAt) && item.appliedAt >= item.shownAt) {
        const min = (item.appliedAt - item.shownAt) / 60000;
        if (min <= 120) reviewMinSamples.push(min);
      }
    }
    for (const d of dec) {
      const rsn = d.reason || 'other';
      declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + 1);
    }
  }

  const committed = existsSync(join(dir, 'committed.txt'));
  const findings = readJsonLines(join(dir, 'findings.jsonl'));
  return {
    roles,
    claimsFact,
    claimsLesson,
    manifestTotal,
    notesNew,
    notesUpdated,
    notesSkip,
    draftsTotal,
    draftsSkipped,
    draftsNonSkip: draftsTotal - draftsSkipped,
    draftsSkill,
    draftsRule,
    appliedCount,
    appliedSkill,
    appliedRule,
    declinedCount,
    vetoedCount,
    committed,
    scopeCounts,
    declineReasons,
    reviewMinSamples,
    findings,
  };
}
