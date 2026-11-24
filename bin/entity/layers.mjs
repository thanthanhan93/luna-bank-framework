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
export const DOCS_DIR = 'docs'; // bank mirror of a repo `docs/` tree for repos that take no docs PRs; not a layer, free-form <project>/ subfolders, may be absent
export const AUDIT_DIR = 'audit'; // bank folder of collected audit history (audit spec R6); not a layer and not in KINDS (serve shows .md only), so no scan walks it
export const KINDS = ['rules', 'knowledge', WORK_DIR, DOCS_DIR, SKILLS_DIR]; // bank top-level folders in UI order (serve tabs)
// Work docs (work/<p>/docs/) and bank docs (docs/) take any file kind; every other bank file is .md. Dotfiles (.DS_Store) are not bank files.
export const bankFile = rel => !/(^|\/)\./.test(rel) && (rel.endsWith('.md') || new RegExp(`^(${WORK_DIR}/[^/]+/)?${DOCS_DIR}/`).test(rel));
export const layerDirs = () => LAYERS.map(l => l.dir);

export const itemOfRel = rel => {
  const [l, s, n] = String(rel).split('/');
  return layerDirs().includes(l) && s && n && s !== '..' && n !== '..' ? `${l}/${s}/${n.replace(/\.md$/, '')}` : '';
};
export const bankItemOf = (p, bank = BANK) => {
  const under = (q, b) => q.startsWith(b + '/') ? q.slice(b.length + 1) : '';
  let rel = under(p, bank);
  if (!rel && (p.startsWith(dirname(skillsHome()) + '/') || p.includes('/.claude/skills/'))) rel = under(realOrSelf(p), realOrSelf(bank));
  return itemOfRel(rel);
};
