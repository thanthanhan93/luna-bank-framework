// Domain module: learned-skill links (bank skills/global -> harness skills dir). Owns the skills-dir path and the "ours" rule.
import { existsSync, lstatSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { BANK, dirs } from './paths.mjs';

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Skills dir read by Claude Code and opencode: $CLAUDE_CONFIG_DIR/skills when set, else ~/.claude/skills.
export const skillsHome = (env = process.env, home = homedir()) => env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, 'skills') : join(home, '.claude', 'skills');

// Ours = symlink whose target lies under <bank>/skills/ (realpath, or resolved readlink when dangling).
export const isOurs = (linkPath, bank = BANK) => {
  if (!lst(linkPath)?.isSymbolicLink()) return false;
  let t; try { t = realpathSync(linkPath); } catch { try { t = resolve(dirname(linkPath), readlinkSync(linkPath)); } catch { return false; } }
  return [rp(bank), bank].some(b => b && (t + sep).startsWith(join(b, 'skills') + sep));
};

// Returns output lines: `created|conflict|removed <dest>/<name>`; a correct link yields none. Never throws.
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
        if (st) { out.push(...(st.isSymbolicLink() && (readlinkSync(l) === target || rp(l) === target) ? [] : [`conflict ${l}`])); continue; }
        mkdirSync(dest, { recursive: true });
        try { symlinkSync(target, l); out.push(`created ${l}`); }
        catch (e) { if (!(e.code === 'EEXIST' && lst(l)?.isSymbolicLink() && readlinkSync(l) === target)) out.push(`conflict ${l}`); }
      } catch {}
    }
  } catch {}
  return out;
};
