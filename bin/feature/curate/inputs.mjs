// curate inputs: write the run-dir input files the drafter prompts read.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { indexItems } from '../../entity/note.mjs';
import { rulesOf } from '../../entity/rule.mjs';
import { BANK } from '../../infra/roots.mjs';
import { FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, SYSTEM_SKILLS_DIR, skillsHome, skillLines } from '../../entity/skill.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { readLedger, sliceFor } from '../../entity/ledger.mjs';
import { runFiles } from '../../entity/run.mjs';
import { INDEX_HEADER } from '../context.mjs';

/**
 * @param {{ path: string }} a
 * @param {{ path: string }} b
 */
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * @param {{ dir: string, project: string, run?: string }} R
 * @param {unknown} _ctx
 * @param {{ skillsHome?: string, systemDir?: string, frameworkDir?: string | string[] }} [opts]
 */
export function curateInputs(R, _ctx, opts = {}) {
  const F = runFiles(R.dir);
  mkdirSync(dirname(F.index), { recursive: true });
  const led = readLedger();
  const rules = [];
  for (const scope of [...new Set(['global', R.project].filter(Boolean))])
    for (const [path, p] of /** @type {Array<[string, { fm?: { summary?: string } }]>} */ (rulesOf(scope))) rules.push({ path, summary: p.fm?.summary || '' });
  rules.sort(byPath);
  writeJson(F.rules, rules);
  const factsPath = F.claimsFact;
  /** @type {Array<{ scope?: string }>} */
  const facts = existsSync(factsPath) ? readJson(factsPath) : [];
  const scopes = /** @type {string[]} */ ([...new Set([R.project, 'global', ...facts.map(f => f.scope)].filter(Boolean))]);
  const index = scopes.flatMap(scope => {
    const items = indexItems(scope, Infinity);
    return items.length ? [`## ${scope}`, ...items] : [];
  });
  writeFileSync(F.index, index.length ? `${INDEX_HEADER}\n${index.join('\n')}\n` : '');
  writeFileSync(F.decisions('rule'), sliceFor(led, 'rule'));
  writeFileSync(F.decisions('note'), sliceFor(led, 'note'));
  writeFileSync(F.decisions('skill'), sliceFor(led, 'skill'));
  const skills = skillLines({
    skillsHome: opts.skillsHome ?? skillsHome(),
    systemDir: opts.systemDir ?? SYSTEM_SKILLS_DIR,
    frameworkDir: opts.frameworkDir ?? [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR],
  }, BANK, R.project);
  const allowed = skills.filter(s => !s.includes(' | system | ')).map(s => {
    const parts = s.split(' | ');
    if (parts[1] === 'framework') parts[2] = realOrSelf(parts[2]);
    return parts.join(' | ');
  });
  writeFileSync(F.skills, allowed.map(s => `${s}\n`).join(''));
  return 0;
}
