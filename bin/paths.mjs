// Skill location constants (move to entity skill in migration step 3). Imports only infra.
import { join } from 'node:path';
import { HOME, ROOT } from './infra/roots.mjs';

export const SKILLS_DIR = 'skills'; // bank folder of learned skills: <bank>/skills/<scope>/<name>/SKILL.md
export const SKILL_DESC_MAX = 250; // skill frontmatter description cap, chars
export const SYSTEM_SKILLS_DIR = join(HOME, '.agents', 'skills'), FRAMEWORK_SKILLS_DIR = join(ROOT, 'agent-skills');

