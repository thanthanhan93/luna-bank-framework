// Collector for kind `rule-skill-stock`: weekly rule and learned-skill stock (count + round(chars / 4) tokens) per scope.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../../infra/roots.mjs';
import { dirs, mds, load } from '../../../infra/fs.mjs';
import { rulesRoot, rulesDir } from '../../../entity/rule.mjs';
import { skillsRoot, skillsDir, skillFile, fullDesc } from '../../../entity/skill.mjs';

/** @param {number} chars */
const toTokens = chars => Math.round(chars / 4);

/**
 * @param {string} bank
 * @param {string} scope
 */
function collectScope(bank, scope) {
  const rDir = rulesDir(scope, bank);
  let ruleCount = 0, ruleChars = 0;
  for (const f of mds(rDir)) {
    const p = load(join(rDir, f));
    if (!p) continue;
    ruleCount += 1;
    ruleChars += p.raw.length;
  }

  const sDir = skillsDir(scope, bank);
  let skillCount = 0, skillDescChars = 0, skillBodyChars = 0;
  for (const name of dirs(sDir)) {
    const f = skillFile(sDir, name);
    if (!existsSync(f)) continue;
    const p = load(f);
    if (!p) continue;
    skillCount += 1;
    const descChars = fullDesc(p.raw).length;
    skillDescChars += descChars;
    skillBodyChars += Math.max(0, p.raw.length - descChars);
  }

  return {
    kind: 'rule-skill-stock',
    scope,
    ruleCount,
    ruleTokens: toTokens(ruleChars),
    skillCount,
    skillDescTokens: toTokens(skillDescChars),
    skillBodyTokens: toTokens(skillBodyChars),
  };
}

export default {
  kind: 'rule-skill-stock',
  async collect({ bank = BANK } = {}) {
    const scopes = [...new Set([...dirs(rulesRoot(bank)), ...dirs(skillsRoot(bank))])].sort();
    return scopes.map(scope => collectScope(bank, scope));
  },
};
