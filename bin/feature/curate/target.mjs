// Skill and rule target parsing, matching and naming.
import { LAYER } from '../../entity/ledger.mjs';
import { setFm } from '../../infra/frontmatter.mjs';

export function setDraftFm(raw, old, fields, now) {
  const oldCreated = old.match(/^---\n[\s\S]*?^created:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const oldSource = old.match(/^---\n[\s\S]*?^source:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const quote = fields.source || '';
  const source = !oldSource ? quote : (!quote || oldSource.includes(quote)) ? oldSource : `${oldSource}; ${quote}`;
  return setFm(raw, { ...fields, source, created: oldCreated || now });
}

const SKILL_SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const skillRe = scope => new RegExp(`^skills/(${scope})/(${SKILL_SLUG})/SKILL\\.md$`);
function skillTargetRe(project) {
  return skillRe(['global', ...(project ? [project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')] : [])].join('|'));
}
export function layerOf(target, project) {
  if (typeof target !== 'string') return null;
  if (target.startsWith('rules/') && !target.split('/').includes('..')) return LAYER.rule;
  return skillTargetRe(project).test(target) ? LAYER.skill : null;
}
const ANY_SKILL_RE = skillRe('[^/]+');
export const skillName = target => (typeof target === 'string' && ANY_SKILL_RE.exec(target)?.[2]) || null;
