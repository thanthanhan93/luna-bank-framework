// Skill and rule target parsing, matching and naming.
import { LAYER } from '../../entity/ledger.mjs';
import { FM_RE, setFm } from '../../infra/frontmatter.mjs';

/**
 * @param {string} raw
 * @param {string} old
 * @param {{ source?: string, 'match-command'?: string, [k: string]: unknown }} fields
 * @param {string} now
 */
export function setDraftFm(raw, old, fields, now) {
  const oldFm = old.match(FM_RE)?.[1] || '';
  const oldCreated = oldFm.match(/^created:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const oldSource = oldFm.match(/^source:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const oldMatch = oldFm.match(/^match-command:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const quote = fields.source || '';
  const source = !oldSource ? quote : (!quote || oldSource.includes(quote)) ? oldSource : `${oldSource}; ${quote}`;
  /** @type {Record<string, unknown>} */
  const out = { ...fields, source, created: oldCreated || now };
  if (out['match-command'] === undefined) {
    if (oldMatch) out['match-command'] = oldMatch;
    else delete out['match-command'];
  }
  return setFm(raw, out);
}

const SKILL_SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
/** @param {string} scope */
const skillRe = scope => new RegExp(`^skills/(${scope})/(${SKILL_SLUG})/SKILL\\.md$`);
/** @param {string | undefined} project @param {Iterable<string>} [claimScopes] */
function skillTargetRe(project, claimScopes) {
  const scopes = [...new Set(['global', ...(project ? [project] : []), ...(claimScopes ?? [])])];
  return skillRe(scopes.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
}
/**
 * @param {unknown} target
 * @param {string} [project]
 * @param {Iterable<string>} [claimScopes]
 */
export function layerOf(target, project, claimScopes) {
  if (typeof target !== 'string') return null;
  if (target.startsWith('rules/') && !target.split('/').includes('..')) return LAYER.rule;
  return skillTargetRe(project, claimScopes).test(target) ? LAYER.skill : null;
}
const ANY_SKILL_RE = skillRe('[^/]+');
/** @param {unknown} target */
export const skillName = target => (typeof target === 'string' && ANY_SKILL_RE.exec(target)?.[2]) || null;
