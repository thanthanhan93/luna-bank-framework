// Luna-bank Claude plugin source staging, marketplace migration, and cache pruning for setup. Used by: bin/feature/setup.mjs, bin/feature/uninstall.mjs.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CFG, HOME, ROOT } from '../infra/roots.mjs';
import { cfg } from '../infra/config.mjs';
import { readJson, tryJson } from '../infra/util.mjs';

const PLUGIN_KEY = 'luna-bank@luna-bank';
const MARKETPLACE_NAME = 'luna-bank';
const PLUGIN_FILES = ['.claude-plugin/marketplace.json', 'hooks/hooks.json'];
const PLUGIN_DIRS = ['prompts/commands', 'prompts/agents'];
const PLUGIN_MANIFEST_REL = '.claude-plugin/plugin.json';

/** @param {string} [cfgDir] */
export const pluginSourceDir = (cfgDir = CFG) => join(cfgDir, 'plugin-source');

/** @param {string} p */
function safeRealpath(p) {
  try { return realpathSync(p); } catch { return resolve(p); }
}

/** @param {string} a @param {string} b */
function sameDirPath(a, b) {
  return Boolean(a && b) && safeRealpath(a) === safeRealpath(b);
}

/** @param {string} root @param {string} [dir] @param {string[]} [out] */
function listFilesSorted(root, dir = root, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) listFilesSorted(root, full, out);
    else if (st.isFile()) out.push(relative(root, full));
  }
  return out;
}

/** @param {string} dir @param {Buffer} manifestRaw */
function computePluginVersion(dir, manifestRaw) {
  const hash = createHash('sha256');
  for (const rel of listFilesSorted(dir)) {
    hash.update(rel);
    hash.update('\0');
    hash.update(readFileSync(join(dir, rel)));
    hash.update('\0');
  }
  hash.update(PLUGIN_MANIFEST_REL);
  hash.update('\0');
  hash.update(manifestRaw);
  return hash.digest('hex').slice(0, 12);
}

/** @param {string} repoRoot @param {string} stageDir */
export function stagePluginSource(repoRoot, stageDir) {
  mkdirSync(dirname(stageDir), { recursive: true });
  const tmpDir = `${stageDir}.${process.pid}.tmp`;
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  try {
    for (const rel of PLUGIN_FILES) {
      const src = join(repoRoot, rel);
      const dest = join(tmpDir, rel);
      mkdirSync(dirname(dest), { recursive: true });
      cpSync(src, dest);
    }
    for (const rel of PLUGIN_DIRS) {
      const src = join(repoRoot, rel);
      if (!existsSync(src)) continue;
      const dest = join(tmpDir, rel);
      mkdirSync(dirname(dest), { recursive: true });
      cpSync(src, dest, { recursive: true });
    }
    const manifestSrc = join(repoRoot, PLUGIN_MANIFEST_REL);
    const manifestRaw = readFileSync(manifestSrc);
    const version = computePluginVersion(tmpDir, manifestRaw);
    const manifest = readJson(manifestSrc);
    manifest.version = version;
    writeFileSync(join(tmpDir, PLUGIN_MANIFEST_REL), JSON.stringify(manifest, null, 2) + '\n');
    rmSync(stageDir, { recursive: true, force: true });
    renameSync(tmpDir, stageDir);
    return version;
  } catch (e) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw e;
  }
}

/** @param {string} claudeDir @param {string} stageDir */
function marketplaceNeedsMigration(claudeDir, stageDir) {
  const known = tryJson(join(claudeDir, 'plugins', 'known_marketplaces.json'));
  const mkt = known?.[MARKETPLACE_NAME];
  if (!mkt) return false;
  const mktPath = mkt?.source?.path || mkt?.installLocation || '';
  return !sameDirPath(mktPath, stageDir);
}

/**
 * @param {string} claudeDir
 * @param {{ dry: boolean, say: (st: string, p: string, t?: string) => void }} ctx
 */
export function prunePluginCache(claudeDir, ctx) {
  const cacheRoot = join(claudeDir, 'plugins', 'cache', MARKETPLACE_NAME, MARKETPLACE_NAME);
  if (!existsSync(cacheRoot)) return;
  const installed = tryJson(join(claudeDir, 'plugins', 'installed_plugins.json'));
  const entries = Array.isArray(installed?.plugins?.[PLUGIN_KEY]) ? installed.plugins[PLUGIN_KEY] : [];
  const realCacheRoot = safeRealpath(cacheRoot);
  /** @type {Set<string>} */
  const activeVersions = new Set();
  /** @type {Set<string>} */
  const activePaths = new Set();
  for (const e of entries) {
    if (typeof e?.version === 'string' && e.version.trim()) activeVersions.add(e.version.trim());
    if (typeof e?.installPath === 'string' && e.installPath.trim()) {
      const rp = safeRealpath(e.installPath.trim());
      activePaths.add(rp);
      if (dirname(rp) === realCacheRoot) activeVersions.add(basename(rp));
    }
  }
  if (activeVersions.size === 0 && activePaths.size === 0) return;
  const children = readdirSync(cacheRoot);
  const hasActiveChild = children.some(name => activeVersions.has(name) || activePaths.has(safeRealpath(join(cacheRoot, name))));
  if (!hasActiveChild) return;
  for (const name of children) {
    if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) continue;
    const target = join(cacheRoot, name);
    if (dirname(target) !== cacheRoot) continue;
    if (activeVersions.has(name) || activePaths.has(safeRealpath(target))) continue;
    if (ctx.dry) { ctx.say('would remove', target); continue; }
    rmSync(target, { recursive: true, force: true });
    ctx.say('removed', target);
  }
}

/**
 * @param {{
 *   dry: boolean,
 *   say: (st: string, p: string, t?: string) => void,
 *   runClaude: (cmds: string[][], ok?: string) => boolean,
 *   addConflict: () => void,
 * }} ctx
 */
export function pluginStep(ctx) {
  const stageDir = pluginSourceDir();
  const claudeDir = cfg('paths.claude_config_dir') || join(HOME, '.claude');
  if (!ctx.dry) stagePluginSource(ROOT, stageDir);
  const addCmds = [['plugin', 'marketplace', 'add', stageDir], ['plugin', 'install', PLUGIN_KEY]];
  const updateCmds = [['plugin', 'marketplace', 'update', MARKETPLACE_NAME], ['plugin', 'update', PLUGIN_KEY]];
  const list = spawnSync('claude', ['plugin', 'list'], { encoding: 'utf8' });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (list.error)?.code === 'ENOENT') {
    console.log('claude not found; run:');
    for (const c of addCmds) console.log(`  claude ${c.join(' ')}`);
    return;
  }
  if (list.error || list.status !== 0) {
    console.log('bank setup: claude plugin list failed');
    ctx.addConflict();
    return;
  }
  const installed = /luna-bank/.test(list.stdout || '');
  const migrate = marketplaceNeedsMigration(claudeDir, stageDir);
  let ok = false;
  if (installed && !migrate) {
    ctx.say('ok', 'plugin luna-bank');
    ok = ctx.runClaude(updateCmds, 'updated');
  } else if (migrate) {
    ok = ctx.runClaude([['plugin', 'marketplace', 'remove', MARKETPLACE_NAME], ...addCmds], 'updated');
  } else {
    ok = ctx.runClaude(addCmds);
  }
  if (ok) prunePluginCache(claudeDir, ctx);
}
