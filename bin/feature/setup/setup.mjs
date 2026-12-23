// `bank setup [--dry]`: idempotent new-machine setup (symlinks, bank skeleton, plugin, pstack pin & sheets, git hooks — a foreign real hook file gets a marked chain block, never a clobber). Never overwrites; prints `ok|created|conflict <path> -> <target>`.
import { existsSync, mkdirSync, lstatSync, readdirSync, readlinkSync, realpathSync, rmdirSync, symlinkSync, unlinkSync, appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { color } from '../../infra/color.mjs';
import { BANK, HOME, CFG, ROOT } from '../../infra/roots.mjs';
import { underDir } from '../../infra/fs.mjs';
import { git, gitMs } from '../../infra/git.mjs';
import { cfg } from '../../infra/config.mjs';
import { lockPath, lockToken, releaseLock, takeLock } from '../../infra/lock.mjs';
import { rulesDir } from '../../entity/rule.mjs';
import { FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, ARCHIVE_SKILLS_DIR, SYSTEM_SKILLS_DIR, frameworkSkills, skillFile, skillsHome } from '../../entity/skill.mjs';

const LEGACY_PROMPTS_DIRS = [join(ROOT, 'agent-skills'), join(ROOT, 'commands'), join(ROOT, 'agents'), join(ROOT, 'pstack'), join(ROOT, 'archive')];
import { DEPENDENCY_SKILLS, validateSkillContent } from '../../entity/dependency-skill.mjs';
import { installDependencySkills } from './dependency-install.mjs';
import { LAYERS, WORK_DIR, DOCS_DIR } from '../../entity/layers.mjs';
import { AGY_HOOK_KEY, agyHooksFile, agyHookSpec } from '../../entity/agy-hooks.mjs';
import { guardDeployState, deployGuardFolder } from '../../entity/guard.mjs';
import { check } from '../bank/check.mjs';
import { pstackPinStep, pstackStep, pstackSheetsStep } from './setup-pstack.mjs';
import { botsStep } from './setup-bots.mjs';
import { pluginStep } from './setup-plugin.mjs';

const DRY = process.argv.slice(2).includes('--dry');
let conflicts = 0;

function getRealBank() {
  try { if (existsSync(BANK)) return realpathSync(BANK); } catch {}
  return '';
}

/** @param {string} pathStr @param {string} prefix @param {string} replacement */
function replacePrefix(pathStr, prefix, replacement) {
  if (!pathStr || !prefix) return pathStr;
  if (pathStr === prefix) return replacement;
  const sep = pathStr.includes('\\') ? '\\' : '/';
  const prefixWithSep = prefix.endsWith(sep) ? prefix : prefix + sep;
  if (pathStr.startsWith(prefixWithSep)) {
    return replacement + sep + pathStr.slice(prefixWithSep.length);
  }
  return pathStr;
}

/** @param {string} p */
function shortPath(p) {
  if (!p || typeof p !== 'string') return p;
  const realBank = getRealBank();
  if (realBank) {
    const s = replacePrefix(p, realBank, '<bank>');
    if (s !== p) return s;
  }
  if (BANK) {
    const s = replacePrefix(p, BANK, '<bank>');
    if (s !== p) return s;
  }
  if (ROOT) {
    const s = replacePrefix(p, ROOT, '<repo>');
    if (s !== p) return s;
  }
  if (HOME) {
    const s = replacePrefix(p, HOME, '~');
    if (s !== p) return s;
  }
  return p;
}


/** @type {Record<string, string>} */
const STATUS_COLORS = {
  ok: 'green',
  updated: 'green',
  created: 'cyan',
  installed: 'cyan',
  relinked: 'yellow',
  removed: 'yellow',
  preserved: 'yellow',
  'would create': 'yellow',
  'would update': 'yellow',
  'would relink': 'yellow',
  'would remove': 'yellow',
  'would run': 'yellow',
  'would install': 'yellow',
  'would check': 'yellow',
  conflict: 'red',
  failed: 'red',
};

/** @param {string} st */
const colorStatus = st => {
  const c = STATUS_COLORS[st];
  return c ? color(c, st) : st;
};

let firstSection = true;
/** @param {string} title */
const section = title => {
  if (!firstSection) console.log();
  firstSection = false;
  console.log(color(['bold', 'cyan'], `[${title}]`));
};

/** @param {string} st @param {string} p @param {string} [t] */
const say = (st, p, t = '') => {
  const badge = colorStatus(st);
  const shortP = shortPath(p);
  const shortTarget = t ? ' -> ' + shortPath(t) : '';
  console.log(`${badge} ${shortP}${shortTarget}`);
};

/** @param {string} path @param {import('node:fs').Stats} st */
function staleFrameworkLink(path, st) {
  if (!st.isSymbolicLink() || existsSync(path)) return false;
  try {
    const t = resolve(dirname(path), readlinkSync(path));
    return underDir(t, FRAMEWORK_SKILLS_DIR) || underDir(t, FRAMEWORK_COMMANDS_DIR) || LEGACY_PROMPTS_DIRS.some(d => underDir(t, d));
  } catch { return false; }
}

/** @param {string} path @param {string} target @param {boolean} [isDir] */
function link(path, target, isDir = false) {
  let st = null;
  try { st = lstatSync(path); } catch {}
  if (st) {
    let same = false;
    try { same = st.isSymbolicLink() && realpathSync(path) === realpathSync(target); } catch {}
    if (same) return say('ok', path, target);
    if (staleFrameworkLink(path, st)) {
      if (DRY) return say('would relink', path, target);
      unlinkSync(path);
      symlinkSync(target, path, process.platform === 'win32' && isDir ? 'junction' : undefined);
      return say('relinked', path, target);
    }
    conflicts++; return say('conflict', path, target);
  }
  if (DRY) return say('would create', path, target);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, process.platform === 'win32' && isDir ? 'junction' : undefined);
  say('created', path, target);
}

function bankSkeleton() {
  section('Core & Bank');
  if (existsSync(BANK)) say('ok', BANK);
  else if (DRY) say('would create', BANK);
  else {
    for (const d of [...LAYERS.map(l => join(l.dir, 'global')), WORK_DIR, DOCS_DIR]) mkdirSync(join(BANK, d), { recursive: true });
    spawnSync('git', ['init', '-q', BANK], { stdio: 'ignore', timeout: gitMs() });
    say('created', BANK);
  }
}

function guardsStep() {
  section('Guards');
  for (const r of guardDeployState(ROOT)) {
    if (r.state === 'same') { say('ok', r.dest); continue; }
    const verb = r.state === 'missing' ? 'create' : 'update';
    if (DRY) { say(`would ${verb}`, r.dest); continue; }
    deployGuardFolder(r.src, r.dest);
    say(verb === 'create' ? 'created' : 'updated', r.dest);
  }
}

function configAndCliLinks() {
  link(join(CFG, 'framework'), ROOT, true);
  if (existsSync(BANK)) link(join(CFG, 'bank'), realpathSync(BANK), true);
  else say('would create', join(CFG, 'bank'), BANK);
  link(join(HOME, '.local', 'bin', 'bank'), join(ROOT, 'bin', 'bank.mjs'));
  const lb = join(HOME, '.local', 'bin');
  if (!(process.env.PATH || '').split(process.platform === 'win32' ? ';' : ':').includes(lb)) console.log('add to your shell profile: export PATH="$HOME/.local/bin:$PATH"');
}

/** @param {string} dest @param {string} target */
function isDirectSymlink(dest, target) {
  try {
    const st = lstatSync(dest);
    if (!st.isSymbolicLink()) return false;
    const raw = resolve(dirname(dest), readlinkSync(dest));
    return realpathSync(dest) === realpathSync(target) &&
      realpathSync(dirname(raw)) === realpathSync(dirname(target)) &&
      basename(raw) === basename(target);
  } catch { return false; }
}

/** @param {string} dest @param {string} target true when dest is a symlink whose link text resolves to target, even when target no longer exists */
function linksTo(dest, target) {
  try {
    const st = lstatSync(dest);
    if (!st.isSymbolicLink()) return false;
    const raw = resolve(dirname(dest), readlinkSync(dest));
    if (raw === resolve(target)) return true;
    let rawReal = '';
    try { rawReal = realpathSync(raw); } catch { rawReal = join(realpathSync(dirname(raw)), basename(raw)); }
    let targetReal = '';
    try { targetReal = realpathSync(target); } catch { targetReal = join(realpathSync(dirname(target)), basename(target)); }
    return rawReal === targetReal;
  } catch { return false; }
}

/** @param {string} path @param {string} target */
function unlinkStale(path, target) {
  if (!linksTo(path, target)) return;
  if (DRY) return say('would remove', path);
  unlinkSync(path);
  say('removed', path);
}

function globalInstructionsStep() {
  section('Global Instructions');
  const target = join(ROOT, 'prompts', 'global', 'CLAUDE.md');
  if (!existsSync(target)) { say('skipped', 'global instructions', 'this checkout has no prompts/global/CLAUDE.md'); return; }
  const bankFile = join(BANK, 'config', 'CLAUDE.md');
  const opencodeMd = join(HOME, '.config', 'opencode', 'AGENTS.md');
  for (const [dest, homeDir] of [
    [join(HOME, '.claude', 'CLAUDE.md'), ''],
    [join(HOME, '.gemini', 'GEMINI.md'), join(HOME, '.gemini')],
    [opencodeMd, dirname(opencodeMd)],
  ]) {
    if (homeDir && !existsSync(homeDir)) { say('skipped', dest, `${shortPath(homeDir)} absent`); continue; }
    let st = null;
    try { st = lstatSync(dest); } catch {}
    if (!st) {
      if (DRY) { say('would create', dest, target); continue; }
      mkdirSync(dirname(dest), { recursive: true });
      symlinkSync(target, dest);
      say('created', dest, target);
      continue;
    }
    if (st.isSymbolicLink()) {
      if (isDirectSymlink(dest, target)) { say('ok', dest, target); continue; }
      if (linksTo(dest, bankFile) || (dest === opencodeMd && linksTo(dest, target))) {
        if (DRY) { say('would relink', dest, target); continue; }
        unlinkSync(dest);
        symlinkSync(target, dest);
        say('relinked', dest, target);
        continue;
      }
    }
    conflicts++;
    say('conflict', dest, target);
  }
}

/** @param {string} dest @param {Map<string, string>} liveSkills */
function removeArchivedSkillLinks(dest, liveSkills) {
  if (!existsSync(dest)) return;
  for (const name of readdirSync(dest)) {
    if (liveSkills.has(name)) continue;
    const p = join(dest, name);
    let st; try { st = lstatSync(p); } catch { continue; }
    if (!st.isSymbolicLink()) continue;
    let target; try { target = resolve(dirname(p), readlinkSync(p)); } catch { continue; }
    const ours = ((underDir(target, FRAMEWORK_SKILLS_DIR) || underDir(target, FRAMEWORK_COMMANDS_DIR) || LEGACY_PROMPTS_DIRS.some(d => underDir(target, d))) && !existsSync(p)) || underDir(target, ARCHIVE_SKILLS_DIR);
    if (!ours) continue;
    if (DRY) { say('would remove', p); continue; }
    unlinkSync(p);
    say('removed', p);
  }
}

function claudeLinks() {
  section('Claude Code');
  /** @type {Map<string, string>} */
  const skills = new Map();
  let dupes = 0;
  for (const [n, d] of frameworkSkills()) {
    if (skills.has(n)) { dupes++; conflicts++; say('conflict', n, `${shortPath(/** @type {string} */ (skills.get(n)))} and ${shortPath(d)}: two framework skills share a name`); } else skills.set(n, d);
  }
  if (dupes) return null;
  for (const [n, d] of skills) link(join(skillsHome(), n), d, true);
  removeArchivedSkillLinks(skillsHome(), skills);
  const agentDirs = /** @type {string[]} */ ([skills.get('curate')].filter(Boolean)).map(d => join(d, 'agents')).filter(d => existsSync(d));
  /** @type {Array<[string, string]>} */
  const agents = agentDirs.flatMap(d => readdirSync(d).filter(f => f.endsWith('.md')).map(f => /** @type {[string, string]} */ ([d, f])));
  for (const [d, f] of agents) link(join(HOME, '.claude', 'agents', f), join(d, f));
  removeDanglingAgentLinks(join(HOME, '.claude', 'agents'), new Set(agents.map(([, f]) => f)));
  link(join(HOME, '.claude', 'rules', 'bank'), rulesDir('global'), true);
  return { skills, agents };
}

/** @param {Map<string, string>} skills */
function agySkillsStep(skills) {
  const gemini = join(HOME, '.gemini');
  if (!existsSync(gemini)) return;
  section('Antigravity');
  const dest = join(gemini, 'config', 'skills');
  for (const [name, dir] of skills) link(join(dest, name), dir, true);
  removeArchivedSkillLinks(dest, skills);
}

/** @param {string[][]} list @param {string} [ok] */
function runClaude(list, ok) {
  for (const c of list) {
    if (DRY) { say('would run', `claude ${c.join(' ')}`); continue; }
    const r = spawnSync('claude', c, { stdio: 'inherit' });
    if (r.error || r.status !== 0) { console.log(`bank setup: claude ${c.join(' ')} failed`); conflicts++; return false; }
    if (ok) say(ok, `claude ${c.join(' ')}`);
  }
  return true;
}

/** @param {string} dest @param {Set<string>} liveNames */
function removeDanglingAgentLinks(dest, liveNames) {
  if (!existsSync(dest)) return;
  const agentsDir = join(ROOT, 'prompts', 'agents');
  for (const name of readdirSync(dest)) {
    if (liveNames.has(name)) continue;
    const p = join(dest, name);
    let st; try { st = lstatSync(p); } catch { continue; }
    if (!st.isSymbolicLink() || existsSync(p)) continue;
    let target; try { target = resolve(dirname(p), readlinkSync(p)); } catch { continue; }
    if (!LEGACY_PROMPTS_DIRS.some(d => underDir(target, d)) && !underDir(target, agentsDir) && !underDir(target, FRAMEWORK_SKILLS_DIR) && !underDir(target, FRAMEWORK_COMMANDS_DIR)) continue;
    if (DRY) { say('would remove', p); continue; }
    unlinkSync(p);
    say('removed', p);
  }
}

/** @param {string} dest @param {Set<string>} liveNames */
function removeDanglingCommandLinks(dest, liveNames) {
  if (!existsSync(dest)) return;
  for (const name of readdirSync(dest)) {
    if (liveNames.has(name)) continue;
    const p = join(dest, name);
    let st; try { st = lstatSync(p); } catch { continue; }
    if (!st.isSymbolicLink() || existsSync(p)) continue;
    let target; try { target = resolve(dirname(p), readlinkSync(p)); } catch { continue; }
    if (!underDir(target, FRAMEWORK_COMMANDS_DIR) && !LEGACY_PROMPTS_DIRS.some(d => underDir(target, d))) continue;
    if (DRY) { say('would remove', p); continue; }
    unlinkSync(p);
    say('removed', p);
  }
}

const OPENCODE_SESSION_HANDLE_PLUGIN = './bank-session-handle';

/** @param {string} cliJson */
function syncOpencodeCliJson(cliJson) {
  let st = null;
  try { st = lstatSync(cliJson); } catch {}
  if (!st) return;
  if (st.isSymbolicLink() || !st.isFile()) { conflicts++; say('conflict', cliJson); return; }
  let obj;
  try { obj = JSON.parse(readFileSync(cliJson, 'utf8')); } catch { conflicts++; say('conflict', cliJson); return; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || ('plugins' in obj && !Array.isArray(obj.plugins))) {
    conflicts++;
    say('conflict', cliJson);
    return;
  }
  const plugins = obj.plugins || [];
  if (plugins.includes(OPENCODE_SESSION_HANDLE_PLUGIN)) { say('ok', cliJson); return; }
  if (DRY) { say('would update', cliJson); return; }
  obj.plugins = [...plugins, OPENCODE_SESSION_HANDLE_PLUGIN];
  try { writeFileSync(cliJson, JSON.stringify(obj, null, 2) + '\n'); say('updated', cliJson); }
  catch (e) { const err = /** @type {Error} */ (e); say('failed', cliJson); console.error('bank: opencode cli.json:', err.message); conflicts++; }
}

/** @param {{ agents: Array<[string, string]> }} opts */
function opencodeStep({ agents }) {
  const oc = join(HOME, '.config', 'opencode');
  if (!existsSync(oc)) return;
  section('OpenCode');
  link(join(oc, 'plugins', 'memory-bank.js'), join(ROOT, 'adapters', 'opencode', 'bank.js'));
  link(join(oc, 'bank-session-handle'), join(ROOT, 'adapters', 'opencode', 'session-handle'), true);
  syncOpencodeCliJson(join(oc, 'cli.json'));
  const repoAgents = readdirSync(join(ROOT, 'prompts', 'agents')).filter(f => f.endsWith('.md'));
  for (const f of repoAgents) link(join(oc, 'agents', f), join(ROOT, 'prompts', 'agents', f));
  for (const [d, f] of agents) link(join(oc, 'agents', f), join(d, f));
  removeDanglingAgentLinks(join(oc, 'agents'), new Set([...repoAgents, ...agents.map(([, f]) => f)]));
  const commands = /** @type {(dirs?: string | string[]) => Array<[string, string]>} */ (frameworkSkills)(FRAMEWORK_COMMANDS_DIR);
  for (const [name, dir] of commands) {
    link(join(oc, 'commands', `${name}.md`), join(dir, 'SKILL.md'));
  }
  removeDanglingCommandLinks(join(oc, 'commands'), new Set(commands.map(([name]) => `${name}.md`)));
}

const GRAPHIFY_PLATFORMS = ['claude', 'opencode'];
function graphifyStep() {
  section('graphify');
  const probe = spawnSync('graphify', ['--version'], { encoding: 'utf8' });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (probe.error)?.code === 'ENOENT' || probe.status !== 0) {
    console.log('graphify not found; run:');
    console.log('  uv tool install graphifyy');
    for (const p of GRAPHIFY_PLATFORMS) console.log(`  graphify install --platform ${p}`);
    return;
  }
  for (const p of GRAPHIFY_PLATFORMS) {
    if (DRY) { say('would run', `graphify install --platform ${p}`); continue; }
    const r = spawnSync('graphify', ['install', '--platform', p], { stdio: 'ignore' });
    if (r.error || r.status !== 0) { console.log(`bank setup: graphify install --platform ${p} failed`); conflicts++; continue; }
    say('installed', `graphify install --platform ${p}`);
  }
}

const HOOK_CHAIN_START = '# bank-hook-chain-start (luna-bank: appended by `bank setup`, do not edit inside)';
const HOOK_CHAIN_END = '# bank-hook-chain-end';

/** @param {string} hookPath */
export const hookChainBlock = hookPath => [
  HOOK_CHAIN_START,
  `[ -f '${hookPath}' ] && '${hookPath}' "$@" >/dev/null 2>&1 || true`,
  HOOK_CHAIN_END,
].join('\n') + '\n';

/** @param {string} dest @param {string} target */
function installGitHook(dest, target) {
  let st = null;
  try { st = lstatSync(dest); } catch {}
  if (!st || st.isSymbolicLink()) return link(dest, target);
  let content;
  try { content = readFileSync(dest, 'utf8'); } catch { conflicts++; return say('conflict', dest, target); }
  if (content.includes(HOOK_CHAIN_START) && content.includes(HOOK_CHAIN_END)) return say('ok', dest, target);
  if (DRY) return say('would update', dest, target);
  try { appendFileSync(dest, `\n${hookChainBlock(target)}`); } catch { conflicts++; return say('failed', dest, target); }
  say('updated', dest, target);
}

export const GIT_HOOKS = ['post-checkout', 'post-commit', 'post-merge'];

export function gitHooksDir() {
  const gp = cfg('paths.git_hooks_dir') || git('rev-parse', '--git-path', 'hooks', { cwd: ROOT });
  return gp ? resolve(ROOT, gp) : '';
}

function gitHooksStep() {
  const dir = gitHooksDir();
  if (!dir) return;
  section('Git Hooks');
  for (const h of GIT_HOOKS) installGitHook(join(dir, h), join(ROOT, 'hooks', 'git', h));
}

/** @param {string} file @param {string} name */
function isValidSkillFile(file, name) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { return false; }
  return validateSkillContent(name, text).valid;
}

function systemSkillsStep() {
  section('System Skills');
  const file = skillFile(SYSTEM_SKILLS_DIR, 'tdd');
  const label = `system skill tdd: ${shortPath(file)}`;
  if (DRY) return say('would check', label);
  if (isValidSkillFile(file, 'tdd')) return say('ok', label);
  conflicts++;
  say('failed', `${label} ${existsSync(file) ? 'invalid' : 'missing'} (install the system tdd skill)`);
}

async function dependencyStep() {
  const depEnv = process.env.BANK_DEPENDENCY_FETCH;
  if (DRY || depEnv !== 'off') {
    section('Dependencies');
  }
  if (DRY) {
    for (const dep of DEPENDENCY_SKILLS) {
      console.log(`${colorStatus('would install')} dependency skill ${dep.name}`);
    }
    return false;
  }
  if (depEnv === 'off') return false;
  /** @type {{ destDir: string, dryRun: boolean, timeoutMs: any, fetchFn?: () => Promise<never> }} */
  const fetchOpts = {
    destDir: skillsHome(),
    dryRun: false,
    timeoutMs: cfg('timeouts.fetch_skill_ms'),
  };
  if (depEnv === 'fail') {
    fetchOpts.fetchFn = () => Promise.reject(new Error('simulated network failure'));
  }
  const depRes = await installDependencySkills(fetchOpts);
  const warnings = [...depRes.warnings], errors = [...depRes.errors];
  for (const r of depRes.results) {
    const detail = r.status === 'preserved' ? `; warning: ${warnings.shift()}` : r.status === 'failed' ? `; ${errors.shift()}` : '';
    console.log(`dependency skill ${r.name}: ${colorStatus(r.status)}, overwritten: ${r.overwritten}, source: ${r.source}${detail}`);
  }
  return !depRes.ok;
}

function agyHooksStep() {
  const file = agyHooksFile(HOME);
  if (!existsSync(dirname(file))) return;
  section('agy');
  /** @type {Record<string, unknown>} */
  let hooks = {};
  try { if (existsSync(file)) hooks = JSON.parse(readFileSync(file, 'utf8')); }
  catch (e) { const err = /** @type {Error} */ (e); say('conflict', file); console.error('bank: agy hooks:', err.message); conflicts++; return; }
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) { say('conflict', file); console.error('bank: agy hooks: not a JSON object'); conflicts++; return; }
  const spec = agyHookSpec();
  if (JSON.stringify(hooks[AGY_HOOK_KEY]) === JSON.stringify(spec)) { say('ok', file); return; }
  if (DRY) { say('would update', file); return; }
  hooks[AGY_HOOK_KEY] = spec;
  try { writeFileSync(file, JSON.stringify(hooks, null, 2) + '\n'); say('updated', file); }
  catch (e) { const err = /** @type {Error} */ (e); say('failed', file); console.error('bank: agy hooks:', err.message); conflicts++; }
}

/** @param {string} [cfgDir] */
export const setupLockDir = (cfgDir = CFG) => join(cfgDir, 'setup-lock');

/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
async function withSetupLock(fn) {
  const dir = setupLockDir();
  const waitMs = cfg('timeouts.setup_lock_wait_ms');
  const staleMs = cfg('timeouts.lock_stale_ms');
  const pollMs = cfg('timeouts.lock_poll_ms');
  const until = Date.now() + waitMs;
  while (!takeLock(dir, Date.now(), process.pid, staleMs)) {
    if (Date.now() > until) throw new Error(`bank setup: lock held by another writer (${lockPath(dir)})`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pollMs);
  }
  const token = lockToken(dir);
  try { return await fn(); } finally {
    releaseLock(dir, token);
    try { rmdirSync(dir); } catch {}
  }
}

async function runSetup() {
  bankSkeleton();
  configAndCliLinks();
  globalInstructionsStep();
  if (existsSync(BANK)) guardsStep();
  const claude = claudeLinks();
  if (!claude) return 1;
  const pstackCtx = { dry: DRY, say, section, shortPath, link, unlinkStale, runClaude, addConflict: () => { conflicts++; } };
  pluginStep(pstackCtx);
  const pinnedVer = pstackPinStep(pstackCtx);
  if (pinnedVer) pstackStep(pstackCtx);
  pstackSheetsStep(pinnedVer, pstackCtx);
  opencodeStep(claude);
  agyHooksStep();
  botsStep(pstackCtx);
  agySkillsStep(claude.skills);
  graphifyStep();
  gitHooksStep();
  systemSkillsStep();
  const depFailed = await dependencyStep();
  if (existsSync(BANK)) console.log();
  const bad = existsSync(BANK) ? check() : 0;
  return conflicts || bad || depFailed ? 1 : 0;
}

export async function setup() {
  if (DRY) return runSetup();
  return withSetupLock(runSetup);
}
