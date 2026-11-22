// `bank setup [--dry]`: idempotent new-machine setup (symlinks, bank skeleton, plugin, git hooks). Never overwrites; prints `ok|created|conflict <path> -> <target>`.
// Lazy-imported by bin/cmd/setup.mjs (hook startup cost). `setup()` returns the exit code.
import { existsSync, mkdirSync, lstatSync, readdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { color } from '../infra/color.mjs';
import { BANK, HOME, CFG, ROOT } from '../infra/roots.mjs';
import { underDir } from '../infra/fs.mjs';
import { git } from '../infra/git.mjs';
import { cfg } from '../infra/config.mjs';
import { rulesDir } from '../entity/rule.mjs';
import { FRAMEWORK_SKILLS_DIR, ARCHIVE_SKILLS_DIR, frameworkSkills, skillsHome } from '../entity/skill.mjs';
import { DEPENDENCY_SKILLS } from '../entity/dependency-skill.mjs';
import { installDependencySkills } from './dependency-install.mjs';
import { LAYERS, WORK_DIR, DOCS_DIR } from '../entity/layers.mjs';
import { parseModels, renderSheet, PSTACK_MODELS_REL } from '../entity/pstack-models.mjs';
import { check } from './check.mjs';

const DRY = process.argv.slice(2).includes('--dry');
let conflicts = 0;

function getRealBank() {
  try { if (existsSync(BANK)) return realpathSync(BANK); } catch {}
  return '';
}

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
  conflict: 'red',
  failed: 'red',
};

const colorStatus = st => {
  const c = STATUS_COLORS[st];
  return c ? color(c, st) : st;
};

let firstSection = true;
const section = title => {
  if (!firstSection) console.log();
  firstSection = false;
  console.log(color(['bold', 'cyan'], `[${title}]`));
};

const say = (st, p, t = '') => {
  const badge = colorStatus(st);
  const shortP = shortPath(p);
  const shortTarget = t ? ' -> ' + shortPath(t) : '';
  console.log(`${badge} ${shortP}${shortTarget}`);
};

// Dangling symlink whose target lies under the framework skills dir: a link of an older layout, safe to replace.
function staleFrameworkLink(path, st) {
  if (!st.isSymbolicLink() || existsSync(path)) return false;
  try { return underDir(resolve(dirname(path), readlinkSync(path)), FRAMEWORK_SKILLS_DIR); } catch { return false; }
}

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
    spawnSync('git', ['init', '-q', BANK], { stdio: 'ignore' });
    say('created', BANK);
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

// Remove existing symlinks in skillsHome() pointing into the framework skills dir (now dangling) or the archive dir;
// live framework skills and foreign links or real directories stay untouched.
function removeArchivedSkillLinks(dest, liveSkills) {
  if (!existsSync(dest)) return;
  for (const name of readdirSync(dest)) {
    if (liveSkills.has(name)) continue;
    const p = join(dest, name);
    let st; try { st = lstatSync(p); } catch { continue; }
    if (!st.isSymbolicLink()) continue;
    let target; try { target = resolve(dirname(p), readlinkSync(p)); } catch { continue; }
    const ours = (underDir(target, FRAMEWORK_SKILLS_DIR) && !existsSync(p)) || underDir(target, ARCHIVE_SKILLS_DIR);
    if (!ours) continue;
    if (DRY) { say('would remove', p); continue; }
    unlinkSync(p);
    say('removed', p);
  }
}

// Claude Code links; null when two framework skills share a name (conflict, nothing linked).
function claudeLinks() {
  section('Claude Code');
  const skills = new Map();
  let dupes = 0;
  for (const [n, d] of frameworkSkills()) {
    if (skills.has(n)) { dupes++; conflicts++; say('conflict', n, `${shortPath(skills.get(n))} and ${shortPath(d)}: two framework skills share a name`); } else skills.set(n, d);
  }
  if (dupes) return null;
  for (const [n, d] of skills) link(join(skillsHome(), n), d, true);
  removeArchivedSkillLinks(skillsHome(), skills);
  const agentDirs = [skills.get('curate')].filter(Boolean).map(d => join(d, 'agents')).filter(d => existsSync(d));
  const agents = agentDirs.flatMap(d => readdirSync(d).filter(f => f.endsWith('.md')).map(f => [d, f]));
  for (const [d, f] of agents) link(join(HOME, '.claude', 'agents', f), join(d, f));
  link(join(HOME, '.claude', 'rules', 'bank'), rulesDir('global'), true);
  return { skills, agents };
}

// pstack bridge, every project: the bank playbook where poteto-mode reads home playbooks.
function pstackStep() {
  section('pstack');
  link(join(HOME, '.agents', 'playbooks', 'bank.md'), join(ROOT, 'pstack', 'bank.md'));
}

function syncSheet(dest, content) {
  let st = null;
  try { st = lstatSync(dest); } catch {}
  if (st) {
    if (st.isSymbolicLink() || !st.isFile()) { conflicts++; return say('conflict', dest); }
    if (readFileSync(dest, 'utf8') === content) return say('ok', dest);
    if (DRY) return say('would update', dest);
    writeFileSync(dest, content);
    return say('updated', dest);
  }
  if (DRY) return say('would create', dest);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content);
  say('created', dest);
}

function syncOpencodeInstructions(ocJson, sheetPath) {
  let st = null;
  try { st = lstatSync(ocJson); } catch {}
  if (!st) return;
  if (st.isSymbolicLink() || !st.isFile()) { conflicts++; return say('conflict', ocJson); }
  let obj;
  try { obj = JSON.parse(readFileSync(ocJson, 'utf8')); } catch { conflicts++; return say('conflict', ocJson); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || ('instructions' in obj && !Array.isArray(obj.instructions))) {
    conflicts++;
    return say('conflict', ocJson);
  }
  const list = obj.instructions || [];
  if (list.includes(sheetPath)) return say('ok', ocJson);
  if (DRY) return say('would update', ocJson);
  obj.instructions = [...list, sheetPath];
  writeFileSync(ocJson, JSON.stringify(obj, null, 2) + '\n');
  say('updated', ocJson);
}

function pstackSheetsStep() {
  const { models } = parseModels(readFileSync(join(ROOT, PSTACK_MODELS_REL), 'utf8'));
  const claudeDir = cfg('paths.claude_config_dir') || join(HOME, '.claude');
  syncSheet(join(claudeDir, 'pstack-models.md'), renderSheet(models, 'claude'));
  const ocDir = join(HOME, '.config', 'opencode');
  if (existsSync(ocDir)) {
    const ocSheet = join(ocDir, 'pstack-models.md');
    syncSheet(ocSheet, renderSheet(models, 'opencode'));
    syncOpencodeInstructions(join(ocDir, 'opencode.json'), ocSheet);
  }
  const geminiDir = join(HOME, '.gemini');
  if (existsSync(geminiDir)) {
    syncSheet(join(geminiDir, 'config', 'pstack-models.md'), renderSheet(models, 'agy'));
  }
}

function runClaude(list, ok) {
  for (const c of list) {
    if (DRY) { say('would run', `claude ${c.join(' ')}`); continue; }
    const r = spawnSync('claude', c, { stdio: 'inherit' });
    if (r.status) { console.log(`bank setup: claude ${c.join(' ')} failed`); conflicts++; }
    else if (ok) say(ok, `claude ${c.join(' ')}`);
  }
}

function pluginStep() {
  const cmds = [['plugin', 'marketplace', 'add', ROOT], ['plugin', 'install', 'luna-bank@luna-bank']];
  const updates = [['plugin', 'marketplace', 'update', 'luna-bank'], ['plugin', 'update', 'luna-bank@luna-bank']];
  const list = spawnSync('claude', ['plugin', 'list'], { encoding: 'utf8' });
  if (list.error) { console.log('claude not found; run:'); for (const c of cmds) console.log(`  claude ${c.join(' ')}`); }
  else if (/luna-bank/.test(list.stdout || '')) { say('ok', 'plugin luna-bank'); runClaude(updates, 'updated'); }
  else runClaude(cmds);
}

function opencodeStep({ skills, agents }) {
  const oc = join(HOME, '.config', 'opencode');
  if (!existsSync(oc)) return;
  section('OpenCode');
  link(join(oc, 'plugins', 'memory-bank.js'), join(ROOT, 'adapters', 'opencode', 'bank.js'));
  for (const f of readdirSync(join(ROOT, 'agents')).filter(f => f.endsWith('.md'))) link(join(oc, 'agents', f), join(ROOT, 'agents', f));
  for (const [d, f] of agents) link(join(oc, 'agents', f), join(d, f));
  link(join(oc, 'commands', 'handoff.md'), join(skills.get('handoff'), 'SKILL.md'));
  link(join(oc, 'commands', 'log.md'), join(skills.get('log'), 'SKILL.md'));
  link(join(oc, 'commands', 'overview.md'), join(skills.get('overview'), 'SKILL.md'));
  link(join(oc, 'commands', 'shot.md'), join(skills.get('shot'), 'SKILL.md'));
}

// graphify extract on new worktree and after merge (shared hooks dir of the framework checkout)
function gitHooksStep() {
  const gp = cfg('paths.git_hooks_dir') || git('rev-parse', '--git-path', 'hooks', { cwd: ROOT });
  if (!gp) return;
  section('Git Hooks');
  for (const h of ['post-checkout', 'post-merge']) link(join(resolve(ROOT, gp), h), join(ROOT, 'hooks', 'git', h));
}

// True when a dependency skill failed to install.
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

export async function setup() {
  bankSkeleton();
  configAndCliLinks();
  const claude = claudeLinks();
  if (!claude) return 1;
  pluginStep();
  pstackStep();
  pstackSheetsStep();
  opencodeStep(claude);
  gitHooksStep();
  const depFailed = await dependencyStep();
  if (existsSync(BANK)) console.log();
  const bad = existsSync(BANK) ? check() : 0;
  return conflicts || bad || depFailed ? 1 : 0;
}
