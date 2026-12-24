// Domain module: group memory switch (on/off/status) repointing machine links and restoring them. Used by: bin/feature/setup/group.mjs.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { HOME, ROOT, BANK } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { guardsDir, CHECK_FILE } from '../../entity/guard.mjs';
import { harnessSkillsHome, projectSkillsHome, skillsRoot } from '../../entity/skill.mjs';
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

const strictLstat = p => {
  try { return { st: lstatSync(p) }; }
  catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { st: null };
    return { error: `group memory: on failed: ${p}: ${/** @type {Error} */ (e).message}` };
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

const skillNudgeGuard = base => join(guardsDir(base), 'global', 'skill-nudge', CHECK_FILE);

function writeAtomicFile(path, text) {
  const tmp = `${path}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, path);
  } catch (e) {
    try { rmSync(tmp, { force: true }); }
    catch (err) { console.error(`bank: group switch: ${tmp}: ${/** @type {Error} */ (err).message}`); }
    throw e;
  }
}

function guardDirPlan(dir, path) {
  let st;
  try { st = lstatSync(dir); }
  catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { plan: null };
    return { error: `group memory: on failed: ${/** @type {Error} */ (e).message}` };
  }
  if (!st.isDirectory()) return { error: `group memory: conflict: ${dir} is not a directory` };
  return { create: true, path };
}

function planGuard(root, bank) {
  const path = skillNudgeGuard(bank);
  const st = lst(path);
  if (st && !st.isFile()) return { error: `group memory: conflict: ${path} is not a file` };
  let before = null;
  let created = false;
  if (st) {
    try { before = readFileSync(path, 'utf8'); }
    catch (e) { return { error: `group memory: on failed: ${/** @type {Error} */ (e).message}` }; }
  } else {
    const resolved = guardDirPlan(dirname(path), path);
    if (resolved.error) return resolved;
    if (!resolved.create) return { plan: null };
    created = true;
  }
  let installed;
  try { installed = readFileSync(skillNudgeGuard(root), 'utf8'); }
  catch (e) { return { error: `group memory: on failed: ${/** @type {Error} */ (e).message}` }; }
  return { plan: created ? { path, before: null, installed, created: true } : { path, before, installed } };
}

function rollbackGuard(g) {
  try {
    const st = lst(g.path);
    if (st && !st.isFile()) return [`group memory: rollback: ${g.path} is not a file; left untouched`];
    if (g.created) {
      if (!st) return [];
      const current = readFileSync(g.path, 'utf8');
      if (current !== g.installed) return [`group memory: rollback: ${g.path} changed; left untouched`];
      unlinkSync(g.path);
      return [];
    }
    if (st) {
      const current = readFileSync(g.path, 'utf8');
      if (current === g.before) return [];
      if (current !== g.installed) return [`group memory: rollback: ${g.path} changed; left untouched`];
    } else {
      ensureDir(dirname(g.path), null);
    }
    writeAtomicFile(g.path, g.before);
    return [];
  } catch (e) {
    return [`group memory: rollback ${g.path}: ${/** @type {Error} */ (e).message}`];
  }
}

function installedPluginHooksPlan(home, root) {
  const claudeDir = cfg('paths.claude_config_dir') || join(home, '.claude');
  const installedPath = join(claudeDir, 'plugins', 'installed_plugins.json');
  const installedStat = strictLstat(installedPath);
  if (installedStat.error) return { error: installedStat.error };
  const st = installedStat.st;
  if (!st) return { plan: [] };
  if (!st.isFile()) return { error: `group memory: on failed: ${installedPath} is not a file` };
  let raw;
  try { raw = readFileSync(installedPath, 'utf8'); }
  catch (e) { return { error: `group memory: on failed: ${installedPath}: ${/** @type {Error} */ (e).message}` }; }
  let installed;
  try { installed = JSON.parse(raw); }
  catch (e) { return { error: `group memory: on failed: ${installedPath}: malformed JSON: ${/** @type {Error} */ (e).message}` }; }
  if (!installed || typeof installed !== 'object' || Array.isArray(installed)) {
    return { error: `group memory: on failed: ${installedPath}: malformed installed plugins file` };
  }
  const rawEntries = installed.plugins?.['luna-bank@luna-bank'];
  if (rawEntries !== undefined && !Array.isArray(rawEntries)) {
    return { error: `group memory: on failed: ${installedPath}: malformed luna-bank plugin entries` };
  }
  const entries = rawEntries || [];
  const cacheRoot = join(claudeDir, 'plugins', 'cache', 'luna-bank', 'luna-bank');
  const candidates = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    let installPath = typeof e.installPath === 'string' && e.installPath.trim() ? e.installPath.trim() : '';
    if (!installPath && typeof e.version === 'string' && e.version.trim()) installPath = join(cacheRoot, e.version.trim());
    if (!installPath) continue;
    candidates.push(join(installPath, 'hooks', 'hooks.json'));
  }
  if (!candidates.length) return { plan: [] };
  let desired;
  try { desired = readFileSync(join(root, 'hooks', 'hooks.json'), 'utf8'); }
  catch (e) { return { error: `group memory: on failed: ${join(root, 'hooks', 'hooks.json')}: ${/** @type {Error} */ (e).message}` }; }
  const plan = [];
  const seen = new Set();
  for (const p of candidates) {
    const candidateStat = strictLstat(p);
    if (candidateStat.error) return { error: candidateStat.error };
    const pst = candidateStat.st;
    if (!pst) continue;
    if (!pst.isFile()) return { error: `group memory: on failed: ${p} is not a file` };
    let real;
    try { real = realpathSync(p); }
    catch (e) { return { error: `group memory: on failed: ${p}: ${/** @type {Error} */ (e).message}` }; }
    if (seen.has(real)) continue;
    seen.add(real);
    let before;
    try { before = readFileSync(real, 'utf8'); }
    catch (e) { return { error: `group memory: on failed: ${real}: ${/** @type {Error} */ (e).message}` }; }
    plan.push({ path: real, before, installed: desired });
  }
  return { plan };
}

function rollbackHook(h) {
  try {
    const st = lst(h.path);
    if (st && !st.isFile()) return [`group memory: rollback: ${h.path} is not a file; left untouched`];
    if (!st) {
      ensureDir(dirname(h.path), null);
      writeAtomicFile(h.path, h.before);
      return [];
    }
    const current = readFileSync(h.path, 'utf8');
    if (current === h.before) return [];
    if (current !== h.installed) return [`group memory: rollback: ${h.path} changed; left untouched`];
    writeAtomicFile(h.path, h.before);
    return [];
  } catch (e) {
    return [`group memory: rollback ${h.path}: ${/** @type {Error} */ (e).message}`];
  }
}

const HIDDEN_SKILL_NAMES = ['curate', 'clean-rules', 'audit-knowledge'];
const hiddenLinks = home => HIDDEN_SKILL_NAMES.flatMap(name => [
  join(harnessSkillsHome(home), name),
  join(home, '.gemini', 'config', 'skills', name),
  join(home, '.config', 'opencode', 'skills', name),
  join(home, '.config', 'opencode', 'commands', `${name}.md`),
]);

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
  const planned = new Set();
  /** @param {string} link */
  const planRemoved = link => {
    if (planned.has(link)) return;
    const st = lst(link);
    if (!st || !st.isSymbolicLink()) return;
    planned.add(link);
    plan.push({ path: link, kind: 'symlink', target: readlinkSync(link), newTarget: null });
  };
  for (const link of skillLinks(home, bank)) {
    const st = lst(link);
    if (!st || !st.isSymbolicLink()) continue;
    const raw = readlinkSync(link);
    if (!underSkills(resolve(dirname(link), raw), bank)) continue;
    planRemoved(link);
  }
  for (const link of hiddenLinks(home)) planRemoved(link);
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
  const guard = planGuard(root, bank);
  if (guard.error) return { ok: false, code: 1, lines: [], errors: [guard.error] };
  const hooks = installedPluginHooksPlan(home, root);
  if (hooks.error) return { ok: false, code: 1, lines: [], errors: [hooks.error] };
  const plan = planOn(home, root, bank);
  const createdDirs = [];
  for (const t of targets) for (const d of missingDirs(dirname(t.path))) if (!createdDirs.includes(d)) createdDirs.push(d);
  const state = { on: true, worktree: root, startedAt: new Date(now).toISOString(), backups: plan.map(backupOf), createdDirs, guard: guard.plan, hooks: hooks.plan };
  try { writeGroupMemoryState(state, home); }
  catch (e) {
    const msg = /** @type {Error} */ (e).message;
    return { ok: false, code: 1, lines: [], errors: [`group memory: on failed: ${msg}`] };
  }
  const applied = [];
  const appliedHooks = [];
  let guardApplied = null;
  try {
    if (guard.plan) {
      guardApplied = guard.plan;
      writeAtomicFile(guard.plan.path, guard.plan.installed);
    }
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
    for (const h of hooks.plan) {
      appliedHooks.push(h);
      writeAtomicFile(h.path, h.installed);
    }
  } catch (e) {
    const msg = /** @type {Error} */ (e).message;
    const rollbackErrors = guardApplied ? rollbackGuard(guardApplied) : [];
    for (const h of [...appliedHooks].reverse()) rollbackErrors.push(...rollbackHook(h));
    rollbackErrors.push(...rollbackOn(applied, createdDirs));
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
  const guard = state.guard && typeof state.guard === 'object' ? state.guard : null;
  if (guard) {
    try {
      const st = lst(guard.path);
      if (st && !st.isFile()) {
        errors.push(`group memory: conflict: ${guard.path} is not a file; left untouched; skipped restore`);
      } else if (guard.created) {
        if (!st) {
          restored++;
        } else {
          const current = readFileSync(guard.path, 'utf8');
          if (current === guard.installed) {
            unlinkSync(guard.path);
            restored++;
          } else {
            errors.push(`group memory: conflict: ${guard.path} changed while group memory was on; left untouched; skipped restore`);
          }
        }
      } else if (!st) {
        ensureDir(dirname(guard.path), null);
        writeAtomicFile(guard.path, guard.before);
        restored++;
      } else {
        const current = readFileSync(guard.path, 'utf8');
        if (current === guard.installed) {
          writeAtomicFile(guard.path, guard.before);
          restored++;
        } else if (current === guard.before) {
          restored++;
        } else {
          errors.push(`group memory: conflict: ${guard.path} changed while group memory was on; left untouched; skipped restore`);
        }
      }
    } catch (e) {
      errors.push(`group memory: could not restore ${guard.path}: ${/** @type {Error} */ (e).message}`);
    }
  }
  const hooks = Array.isArray(state.hooks) ? [...state.hooks].reverse() : [];
  for (const h of hooks) {
    try {
      const st = lst(h.path);
      if (!st) {
        errors.push(`group memory: conflict: ${h.path} is missing; left untouched; skipped restore`);
        continue;
      }
      if (!st.isFile()) {
        errors.push(`group memory: conflict: ${h.path} is not a file; left untouched; skipped restore`);
        continue;
      }
      const current = readFileSync(h.path, 'utf8');
      if (current === h.installed) {
        writeAtomicFile(h.path, h.before);
        restored++;
      } else if (current === h.before) {
        restored++;
      } else {
        errors.push(`group memory: conflict: ${h.path} changed while group memory was on; left untouched; skipped restore`);
      }
    } catch (e) {
      errors.push(`group memory: could not restore ${h.path}: ${/** @type {Error} */ (e).message}`);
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
