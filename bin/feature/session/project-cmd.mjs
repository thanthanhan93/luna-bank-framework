// Manage per-session project list (`bank project list|add|show`). Used by: bin/cmd/project.mjs.
import { BANK } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { cap } from '../../infra/fs.mjs';
import { orcaJson } from '../../infra/orca.mjs';
import { project } from '../../infra/git.mjs';
import { projectList } from '../../entity/project.mjs';
import { addSessionProject, readSessionProjects, sessionKey } from '../../entity/session-projects.mjs';
import { rulesOutput, skillsOutput } from './context.mjs';

export const PROJECT_USAGE = 'usage: bank.mjs project <list|add <bank-project>|show>';

/** @param {string} bank @param {any} orcaResult */
function matchOrcaRepos(bank, orcaResult) {
  const repos = orcaResult && Array.isArray(orcaResult.repos) ? orcaResult.repos : [];
  const known = new Set(projectList(bank));
  /** @type {{ name: string, path: string, displayName: string }[]} */
  const matches = [];
  for (const r of repos) {
    if (!r || typeof r.path !== 'string' || !r.path) continue;
    const name = project(r.path);
    if (!name || !known.has(name)) continue;
    const displayName = typeof r.displayName === 'string' && r.displayName ? r.displayName : name;
    matches.push({ name, path: r.path, displayName });
  }
  return matches;
}

/**
 * @param {string[]} [args]
 * @param {{ bank?: string, env?: NodeJS.ProcessEnv, orcaResult?: any }} [opts]
 */
export function projectMain(args = [], { bank = BANK, env = process.env, orcaResult } = {}) {
  const [sub, ...rest] = args;
  if (sub === 'list' && rest.length === 0) {
    const raw = orcaResult !== undefined ? orcaResult : orcaJson(['repo', 'list']);
    for (const m of matchOrcaRepos(bank, raw)) {
      console.log(`${m.name}\t${m.path}\t(orca: ${m.displayName})`);
    }
    return 0;
  }
  if (sub === 'add' && rest.length === 1 && rest[0]) {
    const key = sessionKey(env);
    if (!key) {
      console.error('bank: project add: no session key (ORCA_AGENT_SESSION_ID)');
      return 2;
    }
    const target = rest[0];
    const raw = orcaResult !== undefined ? orcaResult : orcaJson(['repo', 'list']);
    const match = matchOrcaRepos(bank, raw).find(m => m.name === target);
    if (!match) {
      console.error(`bank: project add: unknown project "${target}"; run \`bank project list\` to see available projects`);
      return 2;
    }
    addSessionProject(key, { name: match.name, path: match.path }, bank);
    console.log(`added ${match.name}\t${match.path}`);
    const rules = rulesOutput(match.name, false, cfg('context.slice_max_chars'), bank).trim();
    const skills = cap(skillsOutput(match.name, bank)).trim();
    const extra = [rules, skills].filter(Boolean).join('\n\n');
    if (extra) console.log('\n' + extra);
    return 0;
  }
  if (sub === 'show' && rest.length === 0) {
    const key = sessionKey(env);
    if (!key) return 0;
    const data = readSessionProjects(key, bank);
    for (const p of data?.projects ?? []) {
      console.log(`${p.name}\t${p.path}`);
    }
    return 0;
  }
  console.error(PROJECT_USAGE);
  return 2;
}
