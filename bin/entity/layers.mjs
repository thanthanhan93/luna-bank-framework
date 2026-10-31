// Layers entity: the one owner of the bank's layer table (rules, knowledge, skills); check, context, setup and serve loop over it.
import { SKILLS_DIR } from './skill.mjs';
import { ruleProblems } from './rule.mjs';
import { noteProblems } from './note.mjs';

// name: layer name; dir: bank folder; context: `bank context <sub>` that serves it; lint: (rel, frontmatter) -> problems, for layers of <dir>/<scope>/<slug>.md files (skills lint by folder, see lintSkills).
export const LAYERS = [
  { name: 'rules', dir: 'rules', context: 'rules', lint: ruleProblems },
  { name: 'knowledge', dir: 'knowledge', context: 'index', lint: noteProblems },
  { name: 'skills', dir: SKILLS_DIR, context: 'skills' },
];

export const WORK_DIR = 'work'; // bank folder of task state; not a layer, but every scan of the bank walks it
export const KINDS = ['rules', 'knowledge', WORK_DIR, SKILLS_DIR]; // bank top-level folders in UI order (serve tabs)
export const layerDirs = () => LAYERS.map(l => l.dir);
