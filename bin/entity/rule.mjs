// Rule entity: the one owner of rules/<scope>/<slug>.md (paths, listing, lint of a lesson rule's frontmatter).
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { mds, load } from '../infra/fs.mjs';
import { isUrlSource } from '../infra/util.mjs';
import { fieldProblems } from './note.mjs';

export const rulesDir = scope => join(BANK, 'rules', scope);

// Bank items (`rules/<scope>/<name>`, no extension) of one scope's rule files: what a session start can print for that scope, without parsing the bodies.
export const ruleItems = scope => mds(rulesDir(scope)).map(f => `rules/${scope}/${f.replace(/\.md$/, '')}`);

// [[rel, parsed]] of the readable rules of one scope (rel = rules/<scope>/<slug>.md), in name order.
export function rulesOf(scope) {
  return mds(rulesDir(scope)).map(f => [join('rules', scope, f), load(join(rulesDir(scope), f))]).filter(([, p]) => p);
}

// Lint problems of one rule file (fm = parsed frontmatter or null). A rule needs frontmatter (protocol.md: source: required); no frontmatter is a problem.
export function ruleProblems(rel, fm) {
  if (!fm) return [`${rel}: rule needs frontmatter (source:, created:)`];
  const bad = [];
  if ('paths' in fm) bad.push(`${rel}: frontmatter 'paths:' is not supported; state when the rule applies in its text`);
  bad.push(...fieldProblems(rel, fm, ['source', 'created']));
  if (fm.source && isUrlSource(fm.source)) bad.push(`${rel}: lesson source must be external evidence, not a url`);
  return bad;
}
