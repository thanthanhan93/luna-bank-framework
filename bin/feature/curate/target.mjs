// Skill and rule target parsing, matching and naming.
import { LAYER } from '../../entity/ledger.mjs';
import { FM_RE, setFm } from '../../infra/frontmatter.mjs';

export function setDraftFm(raw, old, fields, now) {
  const oldFm = old.match(FM_RE)?.[1] || '';
  const oldCreated = oldFm.match(/^created:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const oldSource = oldFm.match(/^source:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const oldMatch = oldFm.match(/^match-command:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const quote = fields.source || '';
  const source = !oldSource ? quote : (!quote || oldSource.includes(quote)) ? oldSource : `${oldSource}; ${quote}`;
  const out = { ...fields, source, created: oldCreated || now };
  if (out['match-command'] === undefined) {
    if (oldMatch) out['match-command'] = oldMatch;
    else delete out['match-command'];
  }
  return setFm(raw, out);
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
