// Domain module: learned-skill links (bank skills/global -> harness skills dir). Owns skillsHome, the "ours" rule, link sync and skill lint/warnings; skill constants live in paths.mjs.
import { existsSync, lstatSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { isUrlSource } from './util.mjs';
import { BANK, HOME, dirs, load, SKILL_DESC_MAX, SYSTEM_SKILLS_DIR, FRAMEWORK_SKILLS_DIR } from './paths.mjs';

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = HOME) => env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, 'skills') : join(home, '.claude', 'skills');

// Ours = symlink whose target lies under <bank>/skills/ (realpath, or resolved readlink when dangling).
export const isOurs = (linkPath, bank = BANK) => {
  if (!lst(linkPath)?.isSymbolicLink()) return false;
  let t; try { t = realpathSync(linkPath); } catch { try { t = resolve(dirname(linkPath), readlinkSync(linkPath)); } catch { return false; } }
  return [rp(bank), bank].some(b => b && (t + sep).startsWith(join(b, 'skills') + sep));
};

// Returns output lines: `created|relinked|conflict|removed <dest>/<name>`; a correct link yields none. Never throws.
export const syncSkills = (bank = BANK, dest = skillsHome()) => {
  const out = [];
  try {
    const gdir = join(bank, 'skills', 'global');
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const l = join(dest, n);
      if (isOurs(l, bank) && !existsSync(l)) try { unlinkSync(l); out.push(`removed ${l}`); } catch {}
    }
    for (const n of dirs(gdir).filter(n => existsSync(join(gdir, n, 'SKILL.md')))) {
      const l = join(dest, n), target = join(rp(bank), 'skills', 'global', n);
      try {
        const st = lst(l);
        if (st) {
          if (st.isSymbolicLink() && (readlinkSync(l) === target || rp(l) === target)) continue;
          if (isOurs(l, bank)) { unlinkSync(l); symlinkSync(target, l); out.push(`relinked ${l}`); } // our link, stale target (bank moved, skill moved scope)
          else out.push(`conflict ${l}`);
          continue;
        }
        mkdirSync(dest, { recursive: true });
        try { symlinkSync(target, l); out.push(`created ${l}`); }
        catch (e) { if (!(e.code === 'EEXIST' && lst(l)?.isSymbolicLink() && readlinkSync(l) === target)) out.push(`conflict ${l}`); }
      } catch {}
    }
  } catch {}
  return out;
};

// Lint skills/<scope>/<name>/SKILL.md for each scope; error strings prefixed `skills/<scope>/<name>/SKILL.md: `. Name is compared with the folder only.
export const lintSkills = (bank = BANK, scopes = ['global']) => {
  const bad = [];
  for (const scope of scopes) for (const n of dirs(join(bank, 'skills', scope))) {
    const rel = join('skills', scope, n, 'SKILL.md');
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
export const skillBudgetChars = (window = 200000, charsPerToken = 4, fraction = 0.01) => window * charsPerToken * fraction;

// Warning strings (never errors): description budget over the skills dir, and learned skills shadowing a system or framework skill.
export const skillsWarnings = ({ bank = BANK, dest = skillsHome(), system = SYSTEM_SKILLS_DIR, framework = FRAMEWORK_SKILLS_DIR, scopes = dirs(join(bank, 'skills')) } = {}) => {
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
  for (const scope of scopes) for (const n of dirs(join(bank, 'skills', scope))) if (taken.has(n)) w.push(`skills/${scope}/${n}: same name as a system or framework skill`);
  return w;
};
