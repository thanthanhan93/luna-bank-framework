// Learned-skill use per week for the audit history: loads per skill, and for a skill with `match-command` the agents (main or subagent) that ran it and the misses (an agent that ran it and never loaded the skill, before or after)
import { basename, dirname } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { cfg, DAY_MS } from '../../infra/config.mjs';
import { underTmp } from '../../infra/fs.mjs';
import { project, resolveDir } from '../../infra/git.mjs';
import { learnedSkills, matchCommand, runsCommand, commandText } from '../../entity/skill.mjs';
import { recentTranscripts, toolCalls, subagentTranscripts } from '../../source/claude.mjs';
import { v2ToolSessions } from '../../source/opencode.mjs';
import { isoWeek } from '../../entity/period.mjs';

/** @param {{ name: string, input: Record<string, unknown> }} c */
const loadedSkills = c => {
  if (c.name === 'Skill') return [String(c.input.skill ?? c.input.name ?? '').replace(/^.*:/, '')];
  if (c.name === 'Read' && typeof c.input.file_path === 'string' && basename(c.input.file_path) === 'SKILL.md') return [basename(dirname(c.input.file_path))];
  if (c.name === 'Bash' && typeof c.input.command === 'string') return [...commandText(c.input.command).matchAll(/([\w.-]+)\/SKILL\.md\b/g)].map(m => m[1]);
  return [];
};

/**
 * One agent's transcript: a skill's first matching command is a hit, a miss only when that agent never loads the skill (before or after the command).
 * @param {{ proj: string, start: string, calls: { name: string, input: Record<string, unknown>, line?: number, ts?: string }[] }} ses
 * @param {ReturnType<typeof watchedSkills>} watched
 */
function sessionHits({ proj, start, calls }, watched) {
  const day = start.slice(0, 10);
  const live = watched.filter(w => (w.scope === 'global' || w.scope === proj) && (!w.created || day >= w.created));
  const loaded = new Set(calls.flatMap(loadedSkills)), hits = new Map();
  for (const c of calls) {
    if (c.name !== 'Bash' || typeof c.input.command !== 'string') continue;
    for (const w of live) if (!hits.has(w.key) && runsCommand(w.re, c.input.command)) hits.set(w.key, { key: w.key, skill: w.name, scope: w.scope, loaded: loaded.has(w.name), line: c.line, at: c.ts });
  }
  return [...hits.values()];
}

const watchedSkills = (bank = BANK) => learnedSkills(bank).flatMap(({ scope, name, fm }) => {
  let re; try { re = matchCommand(fm); } catch { return []; }
  return re ? [{ key: `${scope}/${name}`, scope, name, re, created: typeof fm.created === 'string' ? fm.created : '' }] : [];
});

const projects = new Map();
/** @param {string} cwd */
const projectOf = cwd => { if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); } return projects.get(cwd); };

/** @param {number} sinceMs @param {string | undefined} root */
function* claudeSessions(sinceMs, root) {
  for (const s of recentTranscripts(sinceMs, ...(root ? [root] : []))) {
    const calls = toolCalls(s.transcript_path), start = calls.find(c => c.ts)?.ts;
    if (start) yield { session: s.session_id, cwd: s.cwd, start, calls, subCalls: subagentTranscripts(s.transcript_path).map(toolCalls) };
  }
}

/** @param {string} bank @param {number} sinceMs @param {string | undefined} root */
function* sessions(bank, sinceMs, root) {
  for (const { cwd, ...s } of [...claudeSessions(sinceMs, root), ...v2ToolSessions(sinceMs)]) if (!(underTmp(cwd) && !underTmp(bank))) yield { ...s, proj: projectOf(cwd) };
}

/** @param {{ bank?: string, days?: number, root?: string, now?: number }} [opts] */
export function weeklyUse({ bank = BANK, days = cfg('windows.skill_use_days'), root, now = Date.now() } = {}) {
  const skills = learnedSkills(bank), watched = watchedSkills(bank), hasTrigger = new Set(watched.map(w => w.key));
  if (!skills.length) return [];
  const current = isoWeek(new Date(now)), first = isoWeek(new Date(now - days * DAY_MS)), cells = new Map();
  /** @param {string} week @param {{ scope: string, name: string }} sk */
  const cell = (week, sk) => {
    const id = `${week}|${sk.scope}/${sk.name}`;
    if (!cells.has(id)) { const t = hasTrigger.has(`${sk.scope}/${sk.name}`); cells.set(id, { kind: 'skill-use', week, scope: sk.scope, skill: sk.name, loads: 0, subLoads: 0, sessions: t ? 0 : null, misses: t ? 0 : null }); }
    return cells.get(id);
  };
  const weeks = new Set();
  for (let t = now - days * DAY_MS; isoWeek(new Date(t)) < current; t += DAY_MS) { const w = isoWeek(new Date(t)); if (w > first) weeks.add(w); }
  const since = new Map(skills.map(sk => [`${sk.scope}/${sk.name}`, typeof sk.fm.created === 'string' && Number.isFinite(Date.parse(sk.fm.created)) ? isoWeek(new Date(sk.fm.created)) : '']));
  /** @param {string} week @param {{ scope: string, name: string }} sk */
  const live = (week, sk) => week >= (since.get(`${sk.scope}/${sk.name}`) ?? '');
  for (const w of weeks) for (const sk of skills) if (live(w, sk)) cell(w, sk);
  for (const ses of sessions(bank, now - days * DAY_MS, root)) {
    const week = isoWeek(new Date(ses.start));
    if (!weeks.has(week)) continue;
    const agents = ses.subCalls.length && Array.isArray(ses.subCalls[0]) ? ses.subCalls : (ses.subCalls.length ? [ses.subCalls] : []);
    const main = new Set(ses.calls.flatMap(loadedSkills)), sub = new Set(agents.flat().flatMap(loadedSkills));
    for (const sk of skills) {
      if (!(sk.scope === 'global' || sk.scope === ses.proj) || !live(week, sk) || !(main.has(sk.name) || sub.has(sk.name))) continue;
      const c = cell(week, sk); c.loads++; if (!main.has(sk.name)) c.subLoads++;
    }
    for (const calls of [ses.calls, ...agents]) for (const h of sessionHits({ ...ses, calls }, watched)) { const c = cell(week, { scope: h.scope, name: h.skill }); c.sessions++; if (!h.loaded) c.misses++; }
  }
  return [...cells.values()];
}
