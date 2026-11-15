// Layers entity: the one owner of the bank's layer table (rules, knowledge, skills); check, context, setup and serve loop over it.
import { dirname } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { realOrSelf } from '../infra/fs.mjs';
import { SKILLS_DIR, skillsHome } from './skill.mjs';
import { ruleProblems } from './rule.mjs';
import { noteProblems } from './note.mjs';

// dir: bank folder (the layer name); a layer with neither context nor lint lints by folder in check.mjs (guards); context: `bank context <sub>` that serves it (optional: a layer may omit it); lint: (rel, frontmatter) -> problems, for layers of <dir>/<scope>/<slug>.md files (skills lint by folder, see lintSkills).
export const LAYERS = [
  { dir: 'rules', context: 'rules', lint: ruleProblems },
  { dir: 'knowledge', context: 'index', lint: noteProblems },
  { dir: SKILLS_DIR, context: 'skills' },
  { dir: 'guards' }, // no context, no lint: guards lint by folder in check.mjs
];
export const CONTEXT_LAYERS = LAYERS.filter(l => l.context); // layers that serve a bank context <sub>; a layer without one (guards) is in LAYERS only

export const WORK_DIR = 'work'; // bank folder of task state; not a layer, but every scan of the bank walks it
export const KINDS = ['rules', 'knowledge', WORK_DIR, SKILLS_DIR]; // bank top-level folders in UI order (serve tabs)
export const layerDirs = () => LAYERS.map(l => l.dir);

// Bank item `<layer>/<scope>/<name>` (no extension: one skill folder or guard folder is one item) of a bank-relative path; '' for a path outside the layers or shallower than an item.
export const itemOfRel = rel => {
  const [l, s, n] = String(rel).split('/');
  return layerDirs().includes(l) && s && n && s !== '..' && n !== '..' ? `${l}/${s}/${n.replace(/\.md$/, '')}` : '';
};
// Bank item of an absolute path: under the bank as spelled or by realpath, or a harness symlink (`~/.claude/skills/<name>`, `~/.claude/rules/bank`) that resolves into the bank.
export const bankItemOf = (p, bank = BANK) => {
  const under = (q, b) => q.startsWith(b + '/') ? q.slice(b.length + 1) : '';
  let rel = under(p, bank);
  if (!rel && p.startsWith(dirname(skillsHome()) + '/')) rel = under(realOrSelf(p), realOrSelf(bank));
  return itemOfRel(rel);
};
