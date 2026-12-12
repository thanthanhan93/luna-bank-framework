// Reads and serializes curate cache run logs, role stats, funnels, and findings (run-dir counts come from bin/entity/curate-artifacts.mjs). Used by: bin/feature/live/serve.mjs.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { today } from '../../infra/time.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { RUN_RE } from '../../entity/run.mjs';
import { readJsonLines, readRunArtifacts } from '../../entity/curate-artifacts.mjs';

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
