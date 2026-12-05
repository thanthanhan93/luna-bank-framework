// Rule entity: the one owner of rules/<scope>/<slug>.md (paths, listing, lint of a lesson rule's frontmatter).
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { mds, load } from '../infra/fs.mjs';
import { isUrlSource } from '../infra/util.mjs';
import { fieldProblems } from './note.mjs';

export const rulesRoot = (bank = BANK) => join(bank, 'rules');
/** @param {string} scope @param {string} [bank] */
export const rulesDir = (scope, bank = BANK) => join(rulesRoot(bank), scope);

/** @param {string} scope */
export const ruleItems = scope => mds(rulesDir(scope)).map(f => `rules/${scope}/${f.replace(/\.md$/, '')}`);

/** @param {string} scope @param {string} [bank] */
export function rulesOf(scope, bank = BANK) {
  return mds(rulesDir(scope, bank)).map(f => [join('rules', scope, f), load(join(rulesDir(scope, bank), f))]).filter(([, p]) => p);
}

/** @param {string} rel @param {Record<string, any> | null | undefined} fm */
export function ruleProblems(rel, fm) {
  if (!fm) return [`${rel}: rule needs frontmatter (source:, created:)`];
  const bad = [];
  if ('paths' in fm) bad.push(`${rel}: frontmatter 'paths:' is not supported; state when the rule applies in its text`);
  bad.push(...fieldProblems(rel, fm, ['source', 'created']));
  if (fm.source && isUrlSource(fm.source)) bad.push(`${rel}: lesson source must be external evidence, not a url`);
  return bad;
}
