// Skill entity: the one owner of learned skills <bank>/skills/<scope>/<name>/SKILL.md and of the harness skills dirs (locations, lint, budget warnings, the ours rule, index rendering).
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { BANK, HOME, ROOT } from '../infra/roots.mjs';
import { dirs, load, clip } from '../infra/fs.mjs';
import { FM_RE } from '../infra/frontmatter.mjs';
import { isUrlSource } from '../infra/util.mjs';

export const SKILLS_DIR = 'skills'; // bank folder of learned skills: <bank>/skills/<scope>/<name>/SKILL.md
export const SKILL_DESC_MAX = 250; // skill frontmatter description cap, chars
export const SYSTEM_SKILLS_DIR = join(HOME, '.agents', 'skills'), FRAMEWORK_SKILLS_DIR = join(ROOT, 'agent-skills');

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = HOME) => env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, 'skills') : join(home, '.claude', 'skills');

export const skillsRoot = (bank = BANK) => join(bank, SKILLS_DIR); // <bank>/skills
export const skillsDir = (scope, bank = BANK) => join(skillsRoot(bank), scope); // <bank>/skills/<scope>
export const skillFile = (dir, name) => join(dir, name, 'SKILL.md'); // <dir>/<name>/SKILL.md
export const skillRel = (scope, name) => join(SKILLS_DIR, scope, name, 'SKILL.md'); // bank-relative path of one skill

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Ours = symlink whose target lies under <bank>/skills/ (realpath, or resolved readlink when dangling).
export const isOurs = (linkPath, bank = BANK) => {
  if (!lst(linkPath)?.isSymbolicLink()) return false;
  let t; try { t = realpathSync(linkPath); } catch { try { t = resolve(dirname(linkPath), readlinkSync(linkPath)); } catch { return false; } }
  return [rp(bank), bank].some(b => b && (t + sep).startsWith(skillsRoot(b) + sep));
};

// Lint skills/<scope>/<name>/SKILL.md for each scope; error strings prefixed `skills/<scope>/<name>/SKILL.md: `. Name is compared with the folder only.
export const lintSkills = (bank = BANK, scopes = ['global']) => {
  const bad = [];
  for (const scope of scopes) for (const n of dirs(skillsDir(scope, bank))) {
    const rel = skillRel(scope, n);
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
export const skillsWarnings = ({ bank = BANK, dest = skillsHome(), system = SYSTEM_SKILLS_DIR, framework = FRAMEWORK_SKILLS_DIR, scopes = dirs(skillsRoot(bank)) } = {}) => {
  const w = [];
  let total = 0;
  try {
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const f = skillFile(dest, n);
      if (existsSync(f)) total += String(load(f)?.fm?.description ?? '').length;
    }
  } catch {}
  const budget = skillBudgetChars();
  if (total > budget) w.push(`skills: descriptions total ${total} chars > budget ${budget} (1% of a 200k-token window, assuming 4 chars/token; counts descriptions only, not names or bodies); raise skillListingBudgetFraction or set skillOverrides (name-only / off) for rarely used skills`);
  const taken = new Set([...dirs(system), ...dirs(framework)]);
  for (const scope of scopes) for (const n of dirs(skillsDir(scope, bank))) if (taken.has(n)) w.push(`${SKILLS_DIR}/${scope}/${n}: same name as a system or framework skill`);
  return w;
};

// One line of `context skills`: only the description is clipped; the absolute path stays whole.
export const skillIndexLine = (name, description, file) => `- ${name}: ${clip(String(description), SKILL_DESC_MAX)} (${file})`;

// First line of a SKILL.md frontmatter `description:` (inline, or the first line of a `>`/`|` block); '' when absent.
export function firstDescLine(skillMd) {
  const m = skillMd.match(FM_RE);
  if (!m) return '';
  const ls = m[1].split(/\r?\n/), i = ls.findIndex(l => /^description:/.test(l));
  if (i < 0) return '';
  const inline = ls[i].replace(/^description:\s*/, '').trim();
  if (inline && !/^[>|][+-]?$/.test(inline)) return inline.replace(/^(["'])(.*)\1$/, '$2');
  for (let j = i + 1; j < ls.length && /^\s/.test(ls[j]); j++) if (ls[j].trim()) return ls[j].trim();
  return '';
}

// Directories (at any depth under dirs) holding a SKILL.md, as Map name -> SKILL.md path;
// symlinked dirs count (statSync follows); deduped by name.
export function skillFiles(dirs) {
  const names = new Map();
  const walk = (d, depth) => {
    if (depth > 5) return;
    let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(d, e.name);
      let dir; try { dir = statSync(p).isDirectory(); } catch { continue; }
      if (!dir) continue;
      if (existsSync(join(p, 'SKILL.md'))) names.set(e.name, join(p, 'SKILL.md')); else walk(p, depth + 1);
    }
  };
  for (const d of dirs) walk(d, 0);
  return names;
}

// Names of installed skills, deduped, sorted.
export const skillNames = dirs => [...skillFiles(dirs).keys()].sort();

// skills.txt lines `name: <first description line>`, sorted by name.
export const skillLines = dirs => [...skillFiles(dirs)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([name, f]) => `${name}: ${firstDescLine(readFileSync(f, 'utf8'))}`);
