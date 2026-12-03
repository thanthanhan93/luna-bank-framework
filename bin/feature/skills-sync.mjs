// Domain module: learned-skill link sync (bank skills/global -> harness skills dir). Locations, the "ours" rule, lint and warnings live in entity/skill.mjs.
import { existsSync, lstatSync, readFileSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { dirs } from '../infra/fs.mjs';
import { git, project } from '../infra/git.mjs';
import { skillsHome, skillsDir, skillFile, isOurs, projectSkillsHome } from '../entity/skill.mjs';
import { defaultProject, readSessionProjects, sessionKey } from '../entity/session-projects.mjs';

/** @param {string} p */
const rp = p => { try { return realpathSync(p); } catch { return ''; } };
/** @param {string} p */
const lst = p => { try { return lstatSync(p); } catch { return null; } };

/** @param {string} bank @param {string} scope @param {string} dest */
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
          if (isOurs(l, bank)) { unlinkSync(l); symlinkSync(target, l); out.push(`relinked ${l}`); }
          else out.push(`conflict ${l}`);
          continue;
        }
        mkdirSync(dest, { recursive: true });
        try { symlinkSync(target, l); out.push(`created ${l}`); }
        catch (e) { if (!(/** @type {NodeJS.ErrnoException} */ (e).code === 'EEXIST' && lst(l)?.isSymbolicLink() && readlinkSync(l) === target)) out.push(`conflict ${l}`); }
      } catch (e) { console.error(`bank: skills-sync: ${l}: ${/** @type {Error} */ (e).message}`); }
    }
  } catch (e) { console.error(`bank: skills-sync: ${dest}: ${/** @type {Error} */ (e).message}`); }
  return out;
};

/** @param {string | undefined} bank @param {string} name @param {string} dest */
export const syncProjectSkills = (bank = BANK, name, dest) => linkScope(bank, name, dest);

/** @param {string} checkout @param {string[]} names */
const excludeLinks = (checkout, names) => {
  try {
    const ex = resolve(checkout, git('rev-parse', '--git-path', 'info/exclude', { cwd: checkout }));
    const text = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
    const have = new Set(text.split('\n'));
    const add = names.map(n => `/.claude/skills/${n}`).filter(l => !have.has(l));
    if (!add.length) return;
    mkdirSync(dirname(ex), { recursive: true });
    appendFileSync(ex, (text && !text.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n');
  } catch (e) { console.error(`bank: skills-sync: exclude: ${/** @type {Error} */ (e).message}`); }
};

/** @param {string} bank @param {string | null} cwd */
const syncProjectPass = (bank, cwd) => {
  /** @type {{ lines: string[], linked: boolean }} */
  const none = { lines: [], linked: false };
  if (!cwd) return none;
  const name = defaultProject(cwd, { bank }); if (!name) return none;
  const registeredPath = !project(cwd) ? readSessionProjects(sessionKey(), bank)?.projects.find(p => p.name === name)?.path : '';
  const checkout = git('rev-parse', '--show-toplevel', { cwd: registeredPath || cwd }); if (!checkout) return none;
  const pdest = projectSkillsHome(checkout);
  const lines = syncProjectSkills(bank, name, pdest);
  const pdir = skillsDir(name, bank);
  const owned = dirs(pdir).filter(n => existsSync(skillFile(pdir, n)) && isOurs(join(pdest, n), bank));
  excludeLinks(checkout, owned);
  return { lines, linked: owned.length > 0 };
};

/** @param {string} [bank] @param {string} [dest] @param {string | null} [cwd] */
export const syncSkillsReport = (bank = BANK, dest = skillsHome(), cwd = process.cwd()) => {
  const global = linkScope(bank, 'global', dest);
  /** @type {{ lines: string[], linked: boolean }} */
  let proj = { lines: [], linked: false };
  try { proj = syncProjectPass(bank, cwd); } catch (e) { console.error(`bank: skills-sync: project: ${/** @type {Error} */ (e).message}`); }
  return { lines: [...global, ...proj.lines], linked: proj.linked };
};

/** @param {string} [bank] @param {string} [dest] @param {string | null} [cwd] */
export const syncSkills = (bank = BANK, dest = skillsHome(), cwd = process.cwd()) => syncSkillsReport(bank, dest, cwd).lines;
