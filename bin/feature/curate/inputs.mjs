// curate inputs: write the run-dir input files the drafter prompts read.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { indexItems, INDEX_HEADER } from '../../entity/note.mjs';
import { rulesOf } from '../../entity/rule.mjs';
import { BANK } from '../../infra/roots.mjs';
import { FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, SYSTEM_SKILLS_DIR, skillsHome, skillLines } from '../../entity/skill.mjs';
import { writeJson } from '../../infra/util.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { readLedger, sliceFor } from '../../entity/ledger.mjs';
import { runFiles } from '../../entity/run.mjs';
import { claimScopes } from './reports.mjs';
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
  const claimProjs = claimScopes(R);
  const rules = [];
  for (const scope of [...new Set(['global', R.project, ...claimProjs].filter(Boolean))])
    for (const [path, p] of /** @type {Array<[string, { fm?: { summary?: string } }]>} */ (rulesOf(scope))) rules.push({ path, summary: p.fm?.summary || '' });
  rules.sort(byPath);
  writeJson(F.rules, rules);
  const scopes = [...new Set([R.project, 'global', ...claimProjs].filter(Boolean))];
  const index = scopes.flatMap(scope => {
    const items = indexItems(scope, Infinity);
    return items.length ? [`## ${scope}`, ...items] : [];
  });
  writeFileSync(F.index, index.length ? `${INDEX_HEADER}\n${index.join('\n')}\n` : '');
  writeFileSync(F.decisions('rule'), sliceFor(led, 'rule'));
  writeFileSync(F.decisions('skill'), sliceFor(led, 'skill'));
  const skills = skillLines({
    skillsHome: opts.skillsHome ?? skillsHome(),
    systemDir: opts.systemDir ?? SYSTEM_SKILLS_DIR,
    frameworkDir: opts.frameworkDir ?? [FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR],
  }, BANK, scopes);
  const allowed = skills.filter(s => !s.includes(' | system | ')).map(s => {
    const parts = s.split(' | ');
    if (parts[1] === 'framework') parts[2] = realOrSelf(parts[2]);
    return parts.join(' | ');
  });
  writeFileSync(F.skills, allowed.map(s => `${s}\n`).join(''));
  return 0;
}
