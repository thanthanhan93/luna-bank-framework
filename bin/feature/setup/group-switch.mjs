// Domain module: group memory switch (on/off/status) repointing machine links and restoring them. Used by: bin/feature/setup/group.mjs.
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, rmSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { HOME, ROOT, BANK } from '../../infra/roots.mjs';
import { projectSkillsHome, skillsRoot } from '../../entity/skill.mjs';
import { readGroups, isGroupMemoryOn, readGroupMemoryState, writeGroupMemoryState, clearGroupMemoryState } from '../../entity/group-memory.mjs';

const lst = p => {
  try { return lstatSync(p); }
  catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') console.error(`bank: group switch: ${p}: ${/** @type {Error} */ (e).message}`);
    return null;
  }
};

const managedTargets = (home, root) => {
  const out = [
    { path: join(home, '.config', 'luna-bank', 'framework'), target: root },
    { path: join(home, '.config', 'opencode', 'plugins', 'memory-bank.js'), target: join(root, 'adapters', 'opencode', 'bank.js') },
    { path: join(home, '.local', 'bin', 'bank'), target: join(root, 'bin', 'bank.mjs') },
    { path: join(home, '.claude', 'CLAUDE.md'), target: join(root, 'prompts', 'global', 'CLAUDE.md') },
  ];
  if (existsSync(join(home, '.gemini'))) out.push({ path: join(home, '.gemini', 'GEMINI.md'), target: join(root, 'prompts', 'global', 'CLAUDE.md') });
  return out;
};

function ensureDir(dir, created) {
  if (existsSync(dir)) return;
  const parent = dirname(dir);
  if (parent !== dir) ensureDir(parent, created);
  mkdirSync(dir);
  if (created) created.push(dir);
}

function underSkills(targetPath, bank) {
  const roots = [skillsRoot(bank)];
  try { roots.push(skillsRoot(realpathSync(bank))); }
  catch (e) { console.error(`bank: group switch: ${bank}: ${/** @type {Error} */ (e).message}`); }
  return roots.some(r => targetPath === r || targetPath.startsWith(r + sep));
}

function skillDirs(home, bank) {
  const list = [projectSkillsHome(home)];
  const gem = join(home, '.gemini', 'config', 'skills');
  if (existsSync(gem)) list.push(gem);
  for (const g of readGroups(bank)) for (const repo of g.repos) list.push(projectSkillsHome(repo));
  return [...new Set(list)];
}

function skillLinks(home, bank) {
  const out = [];
  for (const dir of skillDirs(home, bank)) {
    if (!existsSync(dir)) continue;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); }
    catch (e) { console.error(`bank: group switch: ${dir}: ${/** @type {Error} */ (e).message}`); continue; }
    for (const e of entries) if (e.isSymbolicLink()) out.push(join(dir, e.name));
  }
  return out;
}

export function groupOn({ home = HOME, root = ROOT, bank = BANK, now = Date.now() } = {}) {
  if (isGroupMemoryOn(home)) {
    const state = readGroupMemoryState(home);
    return { ok: true, code: 0, lines: [`group memory: already on (worktree ${state?.worktree})`], errors: [] };
  }
  const targets = managedTargets(home, root);
  for (const t of targets) {
    const st = lst(t.path);
    if (st && !st.isSymbolicLink()) return { ok: false, code: 1, lines: [], errors: [`group memory: conflict: ${t.path} is not a symlink`] };
  }
  const backups = [];
  const createdDirs = [];
  for (const t of targets) {
    const st = lst(t.path);
    if (st && st.isSymbolicLink()) backups.push({ path: t.path, kind: 'symlink', target: readlinkSync(t.path) });
    else if (!st) backups.push({ path: t.path, kind: 'missing' });
    ensureDir(dirname(t.path), createdDirs);
    if (st && st.isSymbolicLink()) unlinkSync(t.path);
    symlinkSync(t.target, t.path);
  }
  const rulesLink = join(home, '.claude', 'rules', 'bank');
  const rl = lst(rulesLink);
  if (rl && rl.isSymbolicLink()) {
    backups.push({ path: rulesLink, kind: 'symlink', target: readlinkSync(rulesLink) });
    unlinkSync(rulesLink);
  }
  for (const link of skillLinks(home, bank)) {
    const st = lst(link);
    if (!st || !st.isSymbolicLink()) continue;
    const raw = readlinkSync(link);
    if (!underSkills(resolve(dirname(link), raw), bank)) continue;
    backups.push({ path: link, kind: 'symlink', target: raw });
    unlinkSync(link);
  }
  writeGroupMemoryState({ on: true, worktree: root, startedAt: new Date(now).toISOString(), backups, createdDirs }, home);
  return { ok: true, code: 0, lines: [`group memory: on (worktree ${root})`], errors: [] };
}

export function groupOff({ home = HOME } = {}) {
  const state = readGroupMemoryState(home);
  if (!state || state.on !== true) return { ok: true, code: 0, lines: ['group memory: off'], errors: [] };
  const errors = [];
  let restored = 0;
  const backups = Array.isArray(state.backups) ? [...state.backups].reverse() : [];
  for (const b of backups) {
    const st = lst(b.path);
    if (st) {
      if (st.isSymbolicLink() || st.isFile()) rmSync(b.path, { force: true });
      else {
        errors.push(`group memory: unexpected directory at ${b.path}; skipped restore`);
        continue;
      }
    }
    if (b.kind === 'symlink') {
      ensureDir(dirname(b.path), null);
      symlinkSync(b.target, b.path);
    }
    restored++;
  }
  const created = Array.isArray(state.createdDirs) ? [...state.createdDirs].reverse() : [];
  for (const d of created) {
    try { rmdirSync(d); }
    catch (e) {
      const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTEMPTY') errors.push(`group memory: could not remove ${d}: ${/** @type {Error} */ (e).message}`);
    }
  }
  clearGroupMemoryState(home);
  return { ok: errors.length === 0, code: 0, lines: [`group memory: off (restored ${restored} paths)`], errors };
}

export function groupStatus({ home = HOME } = {}) {
  const state = readGroupMemoryState(home);
  if (state && state.on === true) return { ok: true, code: 0, lines: [`group memory: on (worktree ${state.worktree})`], errors: [] };
  return { ok: true, code: 0, lines: ['group memory: off'], errors: [] };
}
