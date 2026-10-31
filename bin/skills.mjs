// Domain module: learned-skill links (bank skills/global -> harness skills dir). Owns skillsHome, the "ours" rule and link sync; lint and budget warnings live in skills-lint.mjs, skill constants in paths.mjs.
import { existsSync, lstatSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { BANK, HOME } from './infra/roots.mjs';
import { dirs } from './infra/fs.mjs';
import { SKILLS_DIR } from './paths.mjs';

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = HOME) => env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, 'skills') : join(home, '.claude', 'skills');

// Ours = symlink whose target lies under <bank>/skills/ (realpath, or resolved readlink when dangling).
export const isOurs = (linkPath, bank = BANK) => {
  if (!lst(linkPath)?.isSymbolicLink()) return false;
  let t; try { t = realpathSync(linkPath); } catch { try { t = resolve(dirname(linkPath), readlinkSync(linkPath)); } catch { return false; } }
  return [rp(bank), bank].some(b => b && (t + sep).startsWith(join(b, SKILLS_DIR) + sep));
};

// Returns output lines: `created|relinked|conflict|removed <dest>/<name>`; a correct link yields none. Never throws.
export const syncSkills = (bank = BANK, dest = skillsHome()) => {
  const out = [];
  try {
    const gdir = join(bank, SKILLS_DIR, 'global');
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const l = join(dest, n);
      if (isOurs(l, bank) && !existsSync(l)) try { unlinkSync(l); out.push(`removed ${l}`); } catch {}
    }
    for (const n of dirs(gdir).filter(n => existsSync(join(gdir, n, 'SKILL.md')))) {
      const l = join(dest, n), target = join(rp(bank), SKILLS_DIR, 'global', n);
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
