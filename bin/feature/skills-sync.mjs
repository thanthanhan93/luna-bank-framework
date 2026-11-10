// Domain module: learned-skill link sync (bank skills/global -> harness skills dir). Locations, the "ours" rule, lint and warnings live in entity/skill.mjs.
import { existsSync, lstatSync, readFileSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { git, project } from '../infra/git.mjs';
import { skillsHome, skillsDir, skillFile, isOurs, projectSkillsHome } from '../entity/skill.mjs';

const rp = p => { try { return realpathSync(p); } catch { return ''; } };
const lst = p => { try { return lstatSync(p); } catch { return null; } };

// Links `<bank>/skills/<scope>/<name>` into dest for one scope (`global` or a project name); prunes our dangling links in dest first.
// Returns output lines: `created|relinked|conflict|removed <dest>/<name>`; a correct link yields none. Never throws.
const linkScope = (bank, scope, dest) => {
  const out = [];
  try {
    if (existsSync(dest)) for (const n of readdirSync(dest)) {
      const l = join(dest, n);
      if (isOurs(l, bank) && !existsSync(l)) try { unlinkSync(l); out.push(`removed ${l}`); } catch {}
    }
    const gdir = skillsDir(scope, bank);
    for (const n of dirs(gdir).filter(n => existsSync(skillFile(gdir, n)))) {
      const l = join(dest, n), target = join(skillsDir(scope, rp(bank)), n);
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

// Links `<bank>/skills/<project>/<name>` into a checkout's skills dir (`projectSkillsHome`); same output lines. Never throws.
export const syncProjectSkills = (bank = BANK, name, dest) => linkScope(bank, name, dest);

// Appends `/.claude/skills/<name>` lines to the checkout's info/exclude when absent. Fail-open.
const excludeLinks = (checkout, names) => {
  try {
    const ex = resolve(checkout, git('rev-parse', '--git-path', 'info/exclude', { cwd: checkout }));
    const text = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
    const have = new Set(text.split('\n'));
    const add = names.map(n => `/.claude/skills/${n}`).filter(l => !have.has(l));
    if (!add.length) return;
    mkdirSync(dirname(ex), { recursive: true });
    appendFileSync(ex, (text && !text.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n');
  } catch {}
};

// Project pass for a repo cwd: project name from project(cwd), checkout from `git rev-parse --show-toplevel`. Empty result outside a repo or with null cwd.
// `linked`: the checkout holds at least one bank-owned project link after the pass (new, relinked or already there).
const syncProjectPass = (bank, cwd) => {
  const none = { lines: [], linked: false };
  if (!cwd) return none;
  const name = project(cwd); if (!name) return none;
  const checkout = git('rev-parse', '--show-toplevel', { cwd }); if (!checkout) return none;
  const pdest = projectSkillsHome(checkout);
  const lines = syncProjectSkills(bank, name, pdest);
  const pdir = skillsDir(name, bank);
  const owned = dirs(pdir).filter(n => existsSync(skillFile(pdir, n)) && isOurs(join(pdest, n), bank));
  excludeLinks(checkout, owned);
  return { lines, linked: owned.length > 0 };
};

// Returns output lines `created|relinked|conflict|removed <dest>/<name>` (global, then project when cwd is a repo; a correct link yields none) and `linked`: a bank project link exists in cwd's checkout. Never throws.
export const syncSkillsReport = (bank = BANK, dest = skillsHome(), cwd = process.cwd()) => {
  const global = linkScope(bank, 'global', dest);
  let proj = { lines: [], linked: false };
  try { proj = syncProjectPass(bank, cwd); } catch {}
  return { lines: [...global, ...proj.lines], linked: proj.linked };
};

// Returns output lines only (see syncSkillsReport). Never throws.
export const syncSkills = (bank = BANK, dest = skillsHome(), cwd = process.cwd()) => syncSkillsReport(bank, dest, cwd).lines;
