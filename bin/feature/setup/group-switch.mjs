// Domain module: group memory switch (on/off/status) repointing machine links and restoring them. Used by: bin/feature/setup/group.mjs.
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { HOME, ROOT, BANK } from '../../infra/roots.mjs';
import { projectSkillsHome, skillsRoot } from '../../entity/skill.mjs';
import { worktrees } from '../../infra/git.mjs';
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
  for (const g of readGroups(bank)) for (const repo of g.repos) {
    list.push(projectSkillsHome(repo));
    for (const wt of worktrees(repo) || []) list.push(projectSkillsHome(wt.path));
  }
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

function missingDirs(dir) {
  const out = [];
  let p = dir;
  for (;;) {
    if (existsSync(p)) break;
    out.unshift(p);
    const parent = dirname(p);
    if (parent === p) break;
    p = parent;
  }
  return out;
}

function planOn(home, root, bank) {
  const plan = [];
  for (const t of managedTargets(home, root)) {
    const st = lst(t.path);
    if (st && st.isSymbolicLink()) plan.push({ path: t.path, kind: 'symlink', target: readlinkSync(t.path), newTarget: t.target });
    else plan.push({ path: t.path, kind: 'missing', newTarget: t.target });
  }
  const rulesLink = join(home, '.claude', 'rules', 'bank');
  const rl = lst(rulesLink);
  if (rl && rl.isSymbolicLink()) {
    plan.push({ path: rulesLink, kind: 'symlink', target: readlinkSync(rulesLink), newTarget: null });
  }
  for (const link of skillLinks(home, bank)) {
    const st = lst(link);
    if (!st || !st.isSymbolicLink()) continue;
    const raw = readlinkSync(link);
    if (!underSkills(resolve(dirname(link), raw), bank)) continue;
    plan.push({ path: link, kind: 'symlink', target: raw, newTarget: null });
  }
  return plan;
}

const backupOf = e => ({
  path: e.path,
  kind: e.kind,
  ...(e.kind === 'symlink' ? { target: e.target } : {}),
  installed: e.newTarget ? { kind: 'symlink', target: e.newTarget } : { kind: 'missing' },
});

function rollbackOn(applied, createdDirs) {
  const errors = [];
  for (const e of [...applied].reverse()) {
    try {
      const st = lst(e.path);
      if (st && st.isSymbolicLink()) unlinkSync(e.path);
      else if (st) {
        errors.push(`group memory: rollback: ${e.path} is not a symlink; left untouched`);
        continue;
      }
      if (e.kind === 'symlink') {
        ensureDir(dirname(e.path), null);
        symlinkSync(e.target, e.path);
      }
    } catch (err) {
      errors.push(`group memory: rollback ${e.path}: ${/** @type {Error} */ (err).message}`);
    }
  }
  for (const d of [...createdDirs].reverse()) {
    try { rmdirSync(d); }
    catch (err) {
      const code = /** @type {NodeJS.ErrnoException} */ (err)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'ENOTEMPTY') errors.push(`group memory: rollback ${d}: ${/** @type {Error} */ (err).message}`);
    }
  }
  return errors;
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
  const plan = planOn(home, root, bank);
  const createdDirs = [];
  for (const t of targets) for (const d of missingDirs(dirname(t.path))) if (!createdDirs.includes(d)) createdDirs.push(d);
  const state = { on: true, worktree: root, startedAt: new Date(now).toISOString(), backups: plan.map(backupOf), createdDirs };
  try { writeGroupMemoryState(state, home); }
  catch (e) {
    const msg = /** @type {Error} */ (e).message;
    return { ok: false, code: 1, lines: [], errors: [`group memory: on failed: ${msg}`] };
  }
  const applied = [];
  try {
    for (const e of plan) {
      applied.push(e);
      if (e.newTarget) {
        ensureDir(dirname(e.path), null);
        const st = lst(e.path);
        if (st && st.isSymbolicLink()) unlinkSync(e.path);
        symlinkSync(e.newTarget, e.path);
      } else {
        unlinkSync(e.path);
      }
    }
  } catch (e) {
    const msg = /** @type {Error} */ (e).message;
    const rollbackErrors = rollbackOn(applied, createdDirs);
    if (!rollbackErrors.length) {
      clearGroupMemoryState(home);
      return { ok: false, code: 1, lines: [], errors: [`group memory: on failed: ${msg}; rolled back`] };
    }
    return { ok: false, code: 1, lines: [], errors: [`group memory: on failed: ${msg}`, ...rollbackErrors] };
  }
  return { ok: true, code: 0, lines: [`group memory: on (worktree ${root})`], errors: [] };
}

function restoreBlocker(b, st) {
  const inst = b.installed;
  if (!inst || typeof inst.kind !== 'string') return 'has no installed record in state';
  const raw = st && st.isSymbolicLink() ? readlinkSync(b.path) : '';
  if (st && !st.isSymbolicLink()) return 'is not a symlink';
  if (st && inst.kind === 'missing') {
    if (b.kind === 'symlink' && raw === b.target) return '';
    return 'exists where group memory removed a link';
  }
  if (st && inst.kind === 'symlink') {
    if (raw === inst.target) return '';
    if (b.kind === 'symlink' && raw === b.target) return '';
    return 'symlink points elsewhere';
  }
  return '';
}

const alreadyRestored = (b, st) => (b.kind === 'symlink'
  ? !!st && st.isSymbolicLink() && readlinkSync(b.path) === b.target
  : !st);

export function groupOff({ home = HOME } = {}) {
  const state = readGroupMemoryState(home);
  if (!state || state.on !== true) return { ok: true, code: 0, lines: ['group memory: off'], errors: [] };
  const errors = [];
  let restored = 0;
  const backups = Array.isArray(state.backups) ? [...state.backups].reverse() : [];
  for (const b of backups) {
    try {
      const st = lst(b.path);
      const blocker = restoreBlocker(b, st);
      if (blocker) {
        errors.push(`group memory: conflict: ${b.path} ${blocker}; left untouched; skipped restore`);
        continue;
      }
      if (alreadyRestored(b, st)) {
        restored++;
        continue;
      }
      if (st) unlinkSync(b.path);
      if (b.kind === 'symlink') {
        ensureDir(dirname(b.path), null);
        symlinkSync(b.target, b.path);
      }
      restored++;
    } catch (e) {
      errors.push(`group memory: could not restore ${b.path}: ${/** @type {Error} */ (e).message}`);
    }
  }
  const created = Array.isArray(state.createdDirs) ? [...state.createdDirs].reverse() : [];
  for (const d of created) {
    try { rmdirSync(d); }
    catch (e) {
      const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'ENOTEMPTY') errors.push(`group memory: could not remove ${d}: ${/** @type {Error} */ (e).message}`);
    }
  }
  if (errors.length === 0) clearGroupMemoryState(home);
  return { ok: errors.length === 0, code: errors.length === 0 ? 0 : 1, lines: [`group memory: off (restored ${restored} paths)`], errors };
}

export function groupStatus({ home = HOME } = {}) {
  const state = readGroupMemoryState(home);
  if (state && state.on === true) return { ok: true, code: 0, lines: [`group memory: on (worktree ${state.worktree})`], errors: [] };
  return { ok: true, code: 0, lines: ['group memory: off'], errors: [] };
}
