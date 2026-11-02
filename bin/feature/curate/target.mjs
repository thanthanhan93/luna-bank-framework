// Skill, rule and guard target parsing, matching and naming.
import { LAYER } from '../../entity/ledger.mjs';

const SKILL_SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*'; // lowercase slug; stricter than lintSkills (which only compares frontmatter name to folder name)
const skillRe = scope => new RegExp(`^skills/(${scope})/(${SKILL_SLUG})/SKILL\\.md$`);
const guardRe = scope => new RegExp(`^guards/(${scope})/(${SKILL_SLUG})/decl\\.json$`);
const scopeAlt = project => ['global', ...(project ? [project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')] : [])].join('|');
// Layer a staged target belongs to: learned rule, learned skill or guard draft (global or this project), or none.
export function layerOf(target, project) {
  if (typeof target !== 'string') return null;
  if (target.startsWith('rules/') && !target.split('/').includes('..')) return LAYER.rule;
  if (skillRe(scopeAlt(project)).test(target)) return LAYER.skill;
  return guardRe(scopeAlt(project)).test(target) ? LAYER.guard : null;
}
// Folder name of a skill target in any scope (callers guard the scope with layerOf).
const ANY_SKILL_RE = skillRe('[^/]+');
export const skillName = target => (typeof target === 'string' && ANY_SKILL_RE.exec(target)?.[2]) || null;
// Id of a guard target in any scope (callers guard the scope with layerOf).
const ANY_GUARD_RE = guardRe('[^/]+');
export const guardId = target => (typeof target === 'string' && ANY_GUARD_RE.exec(target)?.[2]) || null;
