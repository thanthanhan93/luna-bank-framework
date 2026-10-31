// Domain module: learned-skill link sync (bank skills/global -> harness skills dir). Locations, the "ours" rule, lint and warnings live in entity/skill.mjs.
import { existsSync, lstatSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { skillsHome, skillsDir, skillFile, isOurs } from '../entity/skill.mjs';

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Returns output lines: `created|relinked|conflict|removed <dest>/<name>`; a correct link yields none. Never throws.
export const syncSkills = (bank = BANK, dest = skillsHome()) => {
  const out = [];
  try {
    const gdir = skillsDir('global', bank);
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const l = join(dest, n);
      if (isOurs(l, bank) && !existsSync(l)) try { unlinkSync(l); out.push(`removed ${l}`); } catch {}
    }
    for (const n of dirs(gdir).filter(n => existsSync(skillFile(gdir, n)))) {
      const l = join(dest, n), target = join(skillsDir('global', rp(bank)), n);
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
