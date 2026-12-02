// Skill idle report: lists per-learned-skill idle weeks, misses, and status from audit history. Used by: bin/cmd/audit.mjs.
import { resolve } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { readHistory } from '../../entity/audit-history.mjs';
import { learnedSkills, matchCommand } from '../../entity/skill.mjs';

const USAGE = 'usage: bank.mjs audit skill-idle [--weeks <n>] [--bank <dir>] [--json]';

/** @param {{ platform: string, agent?: string | null, parent?: string | null }} r */
const isRootRow = r => (r.platform === 'claude-code' ? !r.agent || r.agent === 'main' : !r.parent);

/**
 * @param {any[]} rows
 * @returns {{ all: Map<string, Set<string>>, byProj: Map<string, Map<string, Set<string>>> }}
 */
function indexRootSessions(rows) {
  /** @type {Map<string, Set<string>>} */
  const all = new Map();
  /** @type {Map<string, Map<string, Set<string>>>} */
  const byProj = new Map();
  for (const r of rows) {
    if (r.kind !== 'session-cost' || !r.week) continue;
    if (r.platform !== 'claude-code' && r.platform !== 'opencode') continue;
    if (!isRootRow(r)) continue;
    const id = `${r.platform}|${r.session}`;
    let wAll = all.get(r.week);
    if (!wAll) { wAll = new Set(); all.set(r.week, wAll); }
    wAll.add(id);
    if (r.project) {
      let wProj = byProj.get(r.week);
      if (!wProj) { wProj = new Map(); byProj.set(r.week, wProj); }
      let pSet = wProj.get(r.project);
      if (!pSet) { pSet = new Set(); wProj.set(r.project, pSet); }
      pSet.add(id);
    }
  }
  return { all, byProj };
}

/**
 * @param {string} scope
 * @param {string} week
 * @param {{ all: Map<string, Set<string>>, byProj: Map<string, Map<string, Set<string>>> }} sessions
 */
function hasInScopeSession(scope, week, sessions) {
  if (scope === 'global') return (sessions.all.get(week)?.size ?? 0) > 0;
  return (sessions.byProj.get(week)?.get(scope)?.size ?? 0) > 0;
}

/** @param {Record<string, unknown>} fm */
function hasMatchCmd(fm) {
  try { return matchCommand(fm) !== null; } catch { return false; }
}

/**
 * @param {number} weeks
 * @param {number} n
 * @param {number} sessionWeeks
 * @param {number} idleWeeks
 * @param {number | null} misses
 * @param {boolean} hasMatchCommand
 */
function classify(weeks, n, sessionWeeks, idleWeeks, misses, hasMatchCommand) {
  let status = 'ok';
  if (weeks >= n && sessionWeeks > 0 && idleWeeks >= n) status = 'idle';
  else if (misses !== null && misses > 0) status = 'missed';
  else if (weeks < n) status = 'too-new';
  else if (sessionWeeks === 0) status = 'no-session';

  let label = /** @type {string | null} */ (null);
  if (status === 'idle') {
    if (!hasMatchCommand) label = 'add match-command';
    else if (misses !== null && misses > 0) label = 'description fix';
    else if (misses === 0) label = 'remove';
  } else if (status === 'missed') {
    label = 'description fix';
  }
  return { status, label };
}

/**
 * @param {{ bank?: string, weeks?: number }} [opts]
 */
export function idleReport({ bank = BANK, weeks = cfg('windows.skill_idle_weeks') } = {}) {
  const history = readHistory(bank);
  const sessions = indexRootSessions(history);
  /** @type {Map<string, Map<string, { loads: number, misses: number | null }>>} */
  const useBySkill = new Map();
  for (const r of history) {
    if (r.kind !== 'skill-use' || !r.week) continue;
    const key = `${r.scope}/${r.skill}`;
    let byWeek = useBySkill.get(key);
    if (!byWeek) { byWeek = new Map(); useBySkill.set(key, byWeek); }
    byWeek.set(r.week, {
      loads: r.loads ?? 0,
      misses: r.misses ?? null,
    });
  }

  const out = [];
  for (const { scope, name, fm } of learnedSkills(bank)) {
    const created = typeof fm.created === 'string' ? fm.created : '';
    const hasMatchCommand = hasMatchCmd(fm);
    const byWeek = useBySkill.get(`${scope}/${name}`);
    const entries = byWeek ? [...byWeek.entries()].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0)) : [];

    let sessionWeeks = 0;
    let idleWeeks = 0;
    let idleDone = false;
    let loads = 0;
    let missesSum = 0;
    let hasMeasuredMisses = false;

    for (const [week, row] of entries) {
      const weekLoads = row.loads;
      loads += weekLoads;
      if (row.misses !== null) {
        missesSum += row.misses;
        hasMeasuredMisses = true;
      }
      if (!hasInScopeSession(scope, week, sessions)) continue;
      sessionWeeks++;
      if (!idleDone) {
        if (weekLoads === 0) idleWeeks++;
        else idleDone = true;
      }
    }

    const misses = hasMatchCommand && hasMeasuredMisses ? missesSum : null;
    const { status, label } = classify(entries.length, weeks, sessionWeeks, idleWeeks, misses, hasMatchCommand);
    out.push({
      scope,
      skill: name,
      created,
      hasMatchCommand,
      weeks: entries.length,
      sessionWeeks,
      idleWeeks,
      loads,
      misses,
      status,
      label,
    });
  }
  return out.sort((a, b) => a.scope.localeCompare(b.scope) || a.skill.localeCompare(b.skill));
}

/** @param {string[]} argv */
function parseArgs(argv) {
  let bank = BANK;
  let weeks = cfg('windows.skill_idle_weeks');
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') continue;
    if (a === '--bank') bank = argv[++i] ?? '';
    else if (a.startsWith('--bank=')) bank = a.slice(7);
    else if (a === '--weeks') weeks = Number(argv[++i]);
    else if (a.startsWith('--weeks=')) weeks = Number(a.slice(8));
    else return null;
  }
  if (!bank || !Number.isInteger(weeks) || weeks < 1) return null;
  return { bank: resolve(bank), weeks };
}

/** @param {string[]} args */
export async function skillIdleMain(args) {
  const opts = parseArgs(args);
  if (!opts) { console.error(USAGE); return 2; }
  console.log(JSON.stringify(idleReport(opts), null, 2));
  return 0;
}
