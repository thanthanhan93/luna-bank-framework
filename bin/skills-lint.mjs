// Domain module: learned-skill lint and warnings (used by check.mjs). Link sync lives in skills.mjs; skill constants in paths.mjs.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isUrlSource } from './infra/util.mjs';
import { BANK } from './infra/roots.mjs';
import { dirs, load } from './infra/fs.mjs';
import { SKILLS_DIR, SKILL_DESC_MAX, SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR } from './paths.mjs';
import { skillsHome } from './skills.mjs';

// Lint skills/<scope>/<name>/SKILL.md for each scope; error strings prefixed `skills/<scope>/<name>/SKILL.md: `. Name is compared with the folder only.
export const lintSkills = (bank = BANK, scopes = ['global']) => {
  const bad = [];
  for (const scope of scopes) for (const n of dirs(join(bank, SKILLS_DIR, scope))) {
    const rel = join(SKILLS_DIR, scope, n, 'SKILL.md');
    if (!existsSync(join(bank, rel))) { bad.push(`${rel}: missing SKILL.md`); continue; }
    const p = load(join(bank, rel));
    if (!p) { bad.push(`${rel}: unreadable SKILL.md`); continue; }
    const { fm } = p;
    if (!fm) { bad.push(`${rel}: missing frontmatter`); continue; }
    for (const k of ['name', 'description', 'source', 'created']) if (!fm[k]) bad.push(`${rel}: missing frontmatter field '${k}'`);
    if (fm.name && fm.name !== n) bad.push(`${rel}: name '${fm.name}' does not match folder '${n}'`);
    const desc = String(fm.description ?? '');
    if (desc.length > SKILL_DESC_MAX) bad.push(`${rel}: description is ${desc.length} chars (max ${SKILL_DESC_MAX})`);
    if (fm.source && isUrlSource(fm.source)) bad.push(`${rel}: source must be external evidence, not a url`);
  }
  return bad;
};

// Chars the harness lists for skill descriptions: 1% of the context window; the docs give no chars-per-token ratio, so 4 is assumed.
const WINDOW_TOKENS = 200000, CHARS_PER_TOKEN = 4, BUDGET_FRACTION = 0.01;
export const skillBudgetChars = () => WINDOW_TOKENS * CHARS_PER_TOKEN * BUDGET_FRACTION;

// Warning strings (never errors): description budget over the skills dir, and learned skills shadowing a system or framework skill.
export const skillsWarnings = ({ bank = BANK, dest = skillsHome(), system = SYSTEM_SKILLS_DIR, framework = FRAMEWORK_SKILLS_DIR, scopes = dirs(join(bank, SKILLS_DIR)) } = {}) => {
  const w = [];
  let total = 0;
  try {
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const f = join(dest, n, 'SKILL.md');
      if (existsSync(f)) total += String(load(f)?.fm?.description ?? '').length;
    }
  } catch {}
  const budget = skillBudgetChars();
  if (total > budget) w.push(`skills: descriptions total ${total} chars > budget ${budget} (1% of a 200k-token window, assuming 4 chars/token; counts descriptions only, not names or bodies); raise skillListingBudgetFraction or set skillOverrides (name-only / off) for rarely used skills`);
  const taken = new Set([...dirs(system), ...dirs(framework)]);
  for (const scope of scopes) for (const n of dirs(join(bank, SKILLS_DIR, scope))) if (taken.has(n)) w.push(`${SKILLS_DIR}/${scope}/${n}: same name as a system or framework skill`);
  return w;
};
