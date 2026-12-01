// Layers entity: the one owner of the bank's layer table (rules, knowledge, skills); check, context, setup and serve loop over it.
import { dirname, join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { realOrSelf, mdsDeep } from '../infra/fs.mjs';
import { SKILLS_DIR, skillsHome } from './skill.mjs';
import { ruleProblems } from './rule.mjs';
import { noteProblems, knowledgeFiles } from './note.mjs';

export const LAYERS = [
  { dir: 'rules', context: 'rules', lint: ruleProblems },
  { dir: 'knowledge', context: 'index', lint: noteProblems },
  { dir: SKILLS_DIR, context: 'skills' },
  { dir: 'guards' },
];
export const CONTEXT_LAYERS = LAYERS.filter(l => l.context);

export const WORK_DIR = 'work';
export const DOCS_DIR = 'docs';
export const AUDIT_DIR = 'audit';
export const KINDS = ['rules', 'knowledge', WORK_DIR, DOCS_DIR, SKILLS_DIR];
/** @param {string} rel */
export const bankFile = rel => !/(^|\/)\./.test(rel) && (rel.endsWith('.md') || new RegExp(`^(${WORK_DIR}/[^/]+/)?${DOCS_DIR}/`).test(rel));
export const layerDirs = () => LAYERS.map(l => l.dir);

/** @param {string} rel */
export const itemOfRel = rel => {
  const [l, s, n] = String(rel).split('/');
  return layerDirs().includes(l) && s && n && s !== '..' && n !== '..' ? `${l}/${s}/${n.replace(/\.md$/, '')}` : '';
};
/** @param {string} p @param {string} [bank] */
export const bankItemOf = (p, bank = BANK) => {
  /** @param {string} q @param {string} b */
  const under = (q, b) => q.startsWith(b + '/') ? q.slice(b.length + 1) : '';
  let rel = under(p, bank);
  if (!rel && (p.startsWith(dirname(skillsHome()) + '/') || p.includes('/.claude/skills/'))) rel = under(realOrSelf(p), realOrSelf(bank));
  return itemOfRel(rel);
};

/** Files bank search indexes: knowledge notes plus Markdown under bank docs/, bank-relative.
 * @param {string} [bank] */
export function searchSources(bank = BANK) {
  return [
    ...knowledgeFiles(bank).map(f => join('knowledge', f)),
    ...mdsDeep(join(bank, DOCS_DIR)).map(f => join(DOCS_DIR, f)),
  ];
}
