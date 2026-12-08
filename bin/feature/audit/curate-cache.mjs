// Reads and serializes curate cache run logs, role stats, funnels, and findings. Used by: bin/feature/live/serve.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { today } from '../../infra/time.mjs';
import { tryJson, parseJsonLines } from '../../infra/util.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { RUN_RE } from '../../entity/run.mjs';

/** @param {string} file */
function readJsonLines(file) {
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

/** @param {{ message?: unknown, step?: string }} f */
function classifyFinding(f) {
  const msg = String(f.message ?? '');
  if (/summary|80/.test(msg)) return 'summary > 80 chars';
  if (/quote|log line|evidence/.test(msg)) return 'quote / evidence';
  if (/frontmatter|format/.test(msg)) return 'frontmatter';
  if (/duplicate|already|overlap/.test(msg)) return 'duplicate';
  if (/path|missing|exists/.test(msg)) return 'file / path';
  return f.step || 'other';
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

/**
 * @param {string} bank
 * @param {number} [now]
 */
export function readCurateCache(bank, now = Date.now()) {
  const root = curateDir(bank);
  const empty = {
    totalRuns: 0, okRuns: 0, failRuns: 0, manualRuns: 0, totalCost: 0, failedCost: 0, totalDurationMs: 0, durCount: 0,
    runs: /** @type {unknown[]} */ ([]),
    daily: /** @type {Array<{ day: string, total: number, ok: number, fail: number, cost: number, failCost: number, isToday: boolean }>} */ ([]),
    failClasses: new Map(), failSteps: new Map(), roleStats: new Map(), roleCalls: 0, totalRoleCost: 0,
    retryCalls: 0, retryCost: 0, retryByRole: new Map(), retryCostByRole: new Map(),
    claimsFact: 0, claimsLesson: 0, notesNew: 0, notesUpdated: 0, notesSkip: 0,
    draftsTotal: 0, draftsSkipped: 0, draftsSkill: 0, draftsRule: 0,
    appliedCount: 0, appliedSkill: 0, appliedRule: 0, declinedCount: 0, vetoedCount: 0,
    scopeCounts: { note: { project: 0, global: 0 }, skill: { project: 0, global: 0 }, rule: { project: 0, global: 0 } },
    declineReasons: new Map(), reviewMinSamples: /** @type {number[]} */ ([]),
    findingsCount: 0, findingsSev: new Map(), findingsByKind: new Map(),
  };
  if (!existsSync(root)) return empty;

  const runs = readJsonLines(join(root, 'runs.jsonl'));
  const failClasses = new Map();
  const failSteps = new Map();
  const byDay = new Map();
  let okRuns = 0, failRuns = 0, manualRuns = 0, totalCost = 0, failedCost = 0, totalDurationMs = 0, durCount = 0;

  for (const r of runs) {
    const ok = r.state === 'ready' || r.state === 'ok';
    if (ok) okRuns++;
    else {
      failRuns++;
      const cls = r.class || 'unknown';
      failClasses.set(cls, (failClasses.get(cls) ?? 0) + 1);
      const st = r.step || 'unknown';
      failSteps.set(st, (failSteps.get(st) ?? 0) + 1);
      if (Number.isFinite(r.costUsd)) failedCost += r.costUsd;
    }
    if (r.manual) manualRuns++;
    if (Number.isFinite(r.costUsd)) totalCost += r.costUsd;
    if (Number.isFinite(r.durationMs)) { totalDurationMs += r.durationMs; durCount++; }

    const day = r.at ? today(new Date(r.at)) : (typeof r.run === 'string' && /^\d{8}/.test(r.run) ? `${r.run.slice(0, 4)}-${r.run.slice(4, 6)}-${r.run.slice(6, 8)}` : null);
    if (day) {
      if (!byDay.has(day)) byDay.set(day, { day, total: 0, ok: 0, fail: 0, cost: 0, failCost: 0 });
      const d = byDay.get(day);
      d.total++;
      if (ok) d.ok++; else d.fail++;
      if (Number.isFinite(r.costUsd)) { d.cost += r.costUsd; if (!ok) d.failCost += r.costUsd; }
    }
  }

  const todayKey = today(new Date(now));
  const daily = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({ ...d, isToday: d.day === todayKey }));

  const roleStats = new Map();
  const retryByRole = new Map();
  const retryCostByRole = new Map();
  let roleCalls = 0, totalRoleCost = 0, retryCalls = 0, retryCost = 0;
  let claimsFact = 0, claimsLesson = 0;
  let notesNew = 0, notesUpdated = 0, notesSkip = 0;
  let draftsTotal = 0, draftsSkipped = 0, draftsSkill = 0, draftsRule = 0;
  let appliedCount = 0, appliedSkill = 0, appliedRule = 0, declinedCount = 0, vetoedCount = 0;
  const scopeCounts = { note: { project: 0, global: 0 }, skill: { project: 0, global: 0 }, rule: { project: 0, global: 0 } };
  const declineReasons = new Map();
  const reviewMinSamples = /** @type {number[]} */ ([]);
  const findingsSev = new Map();
  const findingsByKind = new Map();
  let findingsCount = 0;

  let entries = /** @type {import('node:fs').Dirent[]} */ ([]);
  try { entries = readdirSync(root, { withFileTypes: true }); } catch {}

  for (const ent of entries) {
    if (!ent.isDirectory() || !RUN_RE.test(ent.name)) continue;
    const a = readRunArtifacts(join(root, ent.name));

    for (const rr of a.roles) {
      if (typeof rr.role !== 'string' || !rr.role) continue;
      roleCalls++;
      const role = rr.role;
      const rs = roleStats.get(role) ?? { role, calls: 0, ok: 0, cost: 0 };
      rs.calls++;
      if (rr.ok) rs.ok++;
      if (Number.isFinite(rr.costUsd)) { rs.cost += rr.costUsd; totalRoleCost += rr.costUsd; }
      roleStats.set(role, rs);
      if ((rr.attempt ?? 1) > 1) {
        retryCalls++;
        const rc = Number.isFinite(rr.costUsd) ? rr.costUsd : 0;
        retryCost += rc;
        retryByRole.set(role, (retryByRole.get(role) ?? 0) + 1);
        retryCostByRole.set(role, (retryCostByRole.get(role) ?? 0) + rc);
      }
    }

    claimsFact += a.claimsFact;
    claimsLesson += a.claimsLesson;
    notesNew += a.notesNew;
    notesUpdated += a.notesUpdated;
    notesSkip += a.notesSkip;
    draftsTotal += a.draftsTotal;
    draftsSkipped += a.draftsSkipped;
    draftsSkill += a.draftsSkill;
    draftsRule += a.draftsRule;
    appliedCount += a.appliedCount;
    appliedSkill += a.appliedSkill;
    appliedRule += a.appliedRule;
    declinedCount += a.declinedCount;
    vetoedCount += a.vetoedCount;
    for (const layer of /** @type {const} */ (['note', 'skill', 'rule'])) {
      scopeCounts[layer].project += a.scopeCounts[layer].project;
      scopeCounts[layer].global += a.scopeCounts[layer].global;
    }
    for (const [rsn, cnt] of a.declineReasons) {
      declineReasons.set(rsn, (declineReasons.get(rsn) ?? 0) + cnt);
    }
    reviewMinSamples.push(...a.reviewMinSamples);

    for (const f of a.findings) {
      findingsCount++;
      const sev = f.severity || 'unknown';
      findingsSev.set(sev, (findingsSev.get(sev) ?? 0) + 1);
      const kind = classifyFinding(f);
      findingsByKind.set(kind, (findingsByKind.get(kind) ?? 0) + 1);
    }
  }

  return {
    totalRuns: runs.length, okRuns, failRuns, manualRuns, totalCost, failedCost, totalDurationMs, durCount,
    runs, daily, failClasses, failSteps, roleStats, roleCalls, totalRoleCost, retryCalls, retryCost, retryByRole, retryCostByRole,
    claimsFact, claimsLesson, notesNew, notesUpdated, notesSkip, draftsTotal, draftsSkipped, draftsSkill, draftsRule,
    appliedCount, appliedSkill, appliedRule, declinedCount, vetoedCount, scopeCounts, declineReasons, reviewMinSamples,
    findingsCount, findingsSev, findingsByKind,
  };
}

/**
 * Serialize Map fields to entry arrays for JSON transport.
 * @param {ReturnType<typeof readCurateCache>} c
 */
export function serializeCurateCache(c) {
  return {
    ...c,
    failClasses: [...c.failClasses.entries()],
    failSteps: [...c.failSteps.entries()],
    roleStats: [...c.roleStats.entries()],
    retryByRole: [...c.retryByRole.entries()],
    retryCostByRole: [...c.retryCostByRole.entries()],
    declineReasons: [...c.declineReasons.entries()],
    findingsSev: [...c.findingsSev.entries()],
    findingsByKind: [...c.findingsByKind.entries()],
  };
}
