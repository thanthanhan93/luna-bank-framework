// `bank setup [--dry]`: idempotent new-machine setup (symlinks, bank skeleton, plugin, pstack pin & sheets, git hooks — a foreign real hook file gets a marked chain block, never a clobber). Never overwrites; prints `ok|created|conflict <path> -> <target>`.
import { cpSync, existsSync, mkdirSync, mkdtempSync, lstatSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { color } from '../infra/color.mjs';
import { BANK, HOME, CFG, ROOT } from '../infra/roots.mjs';
import { underDir } from '../infra/fs.mjs';
import { git, gitMs, gitLongMs } from '../infra/git.mjs';
import { cfg } from '../infra/config.mjs';
import { rulesDir } from '../entity/rule.mjs';
import { FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR, ARCHIVE_SKILLS_DIR, frameworkSkills, skillsHome } from '../entity/skill.mjs';

const LEGACY_PROMPTS_DIRS = [join(ROOT, 'agent-skills'), join(ROOT, 'commands'), join(ROOT, 'agents'), join(ROOT, 'pstack'), join(ROOT, 'archive')];
import { DEPENDENCY_SKILLS } from '../entity/dependency-skill.mjs';
import { installDependencySkills } from './dependency-install.mjs';
import { LAYERS, WORK_DIR, DOCS_DIR } from '../entity/layers.mjs';
import { parseModels, renderSheet, readPstackVersion, versionProblems, DISPATCH_REL, PSTACK_MODELS_REL, PSTACK_VERSION_REL } from '../entity/pstack-models.mjs';
import { AGY_HOOK_KEY, agyHooksFile, agyHookSpec } from '../entity/agy-hooks.mjs';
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

function staleFrameworkLink(path, st) {
  if (!st.isSymbolicLink() || existsSync(path)) return false;
  try {
    const t = resolve(dirname(path), readlinkSync(path));
    return underDir(t, FRAMEWORK_SKILLS_DIR) || underDir(t, FRAMEWORK_COMMANDS_DIR) || LEGACY_PROMPTS_DIRS.some(d => underDir(t, d));
  } catch { return false; }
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
    spawnSync('git', ['init', '-q', BANK], { stdio: 'ignore', timeout: gitMs() });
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

function globalInstructionsStep() {
  section('Global Instructions');
  const bankFile = join(BANK, 'config', 'CLAUDE.md');
  let bankExists = existsSync(bankFile);
  const missing = [];
  for (const dest of [join(HOME, '.claude', 'CLAUDE.md'), join(HOME, '.gemini', 'GEMINI.md')]) {
    let st = null;
    try { st = lstatSync(dest); } catch {}
    if (!st) {
      missing.push(dest);
      continue;
    }
    if (st.isSymbolicLink()) {
      if (bankExists && isDirectSymlink(dest, bankFile)) { say('ok', dest, bankFile); continue; }
      conflicts++;
      say('conflict', dest, bankFile);
      continue;
    }
    if (!st.isFile() || bankExists) {
      conflicts++;
      say('conflict', dest, bankFile);
      continue;
    }
    if (DRY) {
      say('would create', bankFile);
      say('would relink', dest, bankFile);
      bankExists = true;
      continue;
    }
    const content = readFileSync(dest, 'utf8');
    mkdirSync(dirname(bankFile), { recursive: true });
    writeFileSync(bankFile, content);
    bankExists = true;
    say('created', bankFile);
    unlinkSync(dest);
    symlinkSync(bankFile, dest);
    say('relinked', dest, bankFile);
  }
  for (const dest of missing) {
    if (!bankExists) { say('skipped', dest, 'nothing to migrate'); continue; }
    if (DRY) { say('would create', dest, bankFile); continue; }
    mkdirSync(dirname(dest), { recursive: true });
    symlinkSync(bankFile, dest);
    say('created', dest, bankFile);
  }
}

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

function agySkillsStep(skills) {
  const gemini = join(HOME, '.gemini');
  if (!existsSync(gemini)) return;
  section('Antigravity');
  const dest = join(gemini, 'config', 'skills');
  for (const [name, dir] of skills) link(join(dest, name), dir, true);
  removeArchivedSkillLinks(dest, skills);
}

function pstackStep() {
  link(join(HOME, '.agents', 'playbooks', 'bank.md'), join(ROOT, 'prompts', 'pstack', 'bank.md'));
  link(join(HOME, '.agents', 'playbooks', 'orca.md'), join(ROOT, 'prompts', 'pstack', 'orca.md'));
}

const claudeConfigDir = () => cfg('paths.claude_config_dir') || join(HOME, '.claude');
const PSTACK_REPO = 'michael-denyer/pstack-claude';
const PSTACK_MKT = 'pstack-claude';
const PSTACK_CLAUDE_URL = `https://github.com/${PSTACK_REPO}.git`;
const isPstackOcPlugin = x => typeof x === 'string' && /^github:michael-denyer\/pstack-claude(?:$|#)/.test(x);
const isPinnedMarketplace = (mkt, ver) =>
  mkt?.source?.source === 'git' && mkt?.source?.url === PSTACK_CLAUDE_URL && mkt?.source?.ref === `v${ver}`;

function readJsonSafe(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

function claudePstackEntry(claudeDir) {
  const j = readJsonSafe(join(claudeDir, 'plugins', 'installed_plugins.json'));
  const list = j?.plugins?.['pstack@pstack-claude'];
  return Array.isArray(list) ? list.find(x => x?.scope === 'user') || null : null;
}

function claudePstackMarketplace(claudeDir) {
  const j = readJsonSafe(join(claudeDir, 'plugins', 'known_marketplaces.json'));
  return j?.[PSTACK_MKT] || null;
}

function agyPstackVersion(geminiDir) {
  for (const rel of ['.antigravity-plugin/plugin.json', 'plugin.json']) {
    const v = readJsonSafe(join(geminiDir, 'config', 'plugins', 'pstack', rel))?.version;
    if (v) return String(v).trim();
  }
  return '';
}

const checkScriptOf = dir => join(dir, 'skills', 'poteto-mode', 'scripts', 'check-playbooks.mjs');
const hasCheckPlaybooks = dir => Boolean(dir) && existsSync(checkScriptOf(dir));
const EXCLUDED_PLUGIN_STATE = new Set(['.in_use', '.git']);

function mktMatchesVer(mktRoot, mktPlugin, ver) {
  try { if (readFileSync(join(mktRoot, 'VERSION'), 'utf8').trim() === ver) return true; } catch {}
  for (const rel of ['.antigravity-plugin/plugin.json', '.claude-plugin/plugin.json', 'plugin.json']) {
    if (String(readJsonSafe(join(mktPlugin, rel))?.version || '').trim() === ver) return true;
  }
  return false;
}

function findCheckPlaybooks(claudeDir, geminiDir, ver) {
  const inst = claudePstackEntry(claudeDir);
  if (inst?.version === ver && inst.installPath && hasCheckPlaybooks(inst.installPath)) {
    return checkScriptOf(inst.installPath);
  }
  const cached = join(claudeDir, 'plugins', 'cache', 'pstack-claude', 'pstack', ver);
  if (hasCheckPlaybooks(cached)) return checkScriptOf(cached);
  const agyDir = join(geminiDir, 'config', 'plugins', 'pstack');
  if (agyPstackVersion(geminiDir) === ver && hasCheckPlaybooks(agyDir)) return checkScriptOf(agyDir);
  return '';
}

function localPinnedPstackDir(claudeDir, ver) {
  const inst = claudePstackEntry(claudeDir);
  const mkt = claudePstackMarketplace(claudeDir);
  if (!inst || inst.version !== ver || !inst.installPath || !existsSync(inst.installPath)) return '';
  if (mkt && !isPinnedMarketplace(mkt, ver)) return '';
  const mktRoot = join(claudeDir, 'plugins', 'marketplaces', 'pstack-claude');
  const mktPlugin = join(mktRoot, 'plugins', 'pstack');
  if (hasCheckPlaybooks(mktPlugin) && mktMatchesVer(mktRoot, mktPlugin, ver)) return mktPlugin;
  if (hasCheckPlaybooks(inst.installPath)) return inst.installPath;
  const cached = join(claudeDir, 'plugins', 'cache', 'pstack-claude', 'pstack', ver);
  if (hasCheckPlaybooks(cached)) return cached;
  return '';
}

function preflightPstackSource(claudeDir, ver) {
  const local = localPinnedPstackDir(claudeDir, ver);
  if (local) return { pluginDir: local, tmpClone: '', clean: false };
  const tmpClone = mkdtempSync(join(tmpdir(), 'pstack-'));
  const cl = spawnSync('git', ['clone', '--quiet', '--depth', '1', '--branch', `v${ver}`, PSTACK_CLAUDE_URL, tmpClone], { encoding: 'utf8', timeout: gitLongMs() });
  const pluginDir = join(tmpClone, 'plugins', 'pstack');
  if (cl.error || cl.status !== 0 || !hasCheckPlaybooks(pluginDir)) {
    try { rmSync(tmpClone, { recursive: true, force: true }); } catch {}
    console.log(`bank setup: pstack v${ver} clone failed`);
    say('failed', 'check-playbooks.mjs');
    conflicts++;
    return null;
  }
  return { pluginDir, tmpClone, clean: true };
}

function runCheckPlaybooks(scriptPath) {
  const pstackDir = join(ROOT, 'prompts', 'pstack');
  if (DRY) { say('would run', `node ${shortPath(scriptPath || 'check-playbooks.mjs')} ${shortPath(pstackDir)}`); return true; }
  if (!scriptPath || !existsSync(scriptPath)) {
    say('failed', 'check-playbooks.mjs');
    conflicts++;
    return false;
  }
  let stage = '';
  try {
    stage = mkdtempSync(join(tmpdir(), 'pstack-check-'));
    const pbDir = join(stage, '.agents', 'playbooks');
    mkdirSync(pbDir, { recursive: true });
    const files = readdirSync(pstackDir).filter(n => n.endsWith('.md') && n !== 'models.md');
    if (!files.length) {
      say('failed', 'check-playbooks.mjs');
      conflicts++;
      return false;
    }
    for (const f of files) {
      writeFileSync(join(pbDir, f), readFileSync(join(pstackDir, f), 'utf8'));
    }
    const r = spawnSync(process.execPath, [scriptPath, stage], {
      encoding: 'utf8',
      env: { ...process.env, HOME: stage, USERPROFILE: stage },
    });
    if (r.error || r.status !== 0) {
      const msg = [r.error?.message, r.stdout, r.stderr].map(s => (s || '').trim()).filter(Boolean).join('\n');
      if (msg) console.log(msg);
      say('failed', 'check-playbooks.mjs');
      conflicts++;
      return false;
    }
    say('ok', 'check-playbooks.mjs');
    return true;
  } finally {
    if (stage) try { rmSync(stage, { recursive: true, force: true }); } catch {}
  }
}

function pstackClaudeStep(claudeDir, ver) {
  const inst = claudePstackEntry(claudeDir);
  const mkt = claudePstackMarketplace(claudeDir);
  if (inst?.version === ver && inst.installPath && existsSync(inst.installPath) && (!mkt || isPinnedMarketplace(mkt, ver))) {
    say('ok', `plugin pstack@${ver}`);
    return true;
  }
  const pinnedSource = `${PSTACK_CLAUDE_URL}#v${ver}`;
  const mktList = spawnSync('claude', ['plugin', 'marketplace', 'list'], { encoding: 'utf8' });
  if (mktList.error?.code === 'ENOENT') {
    console.log('claude not found; run:');
    if (mkt && !isPinnedMarketplace(mkt, ver)) console.log(`  claude plugin marketplace remove ${PSTACK_MKT}`);
    console.log(`  claude plugin marketplace add ${pinnedSource}`);
    console.log('  claude plugin install pstack@pstack-claude -s user');
    return true;
  }
  if (mktList.error || mktList.status !== 0) {
    console.log('bank setup: claude plugin marketplace list failed');
    conflicts++;
    return false;
  }
  const hasMkt = !!mkt || /\bpstack-claude\b/.test(mktList.stdout || '');
  const cmds = [];
  if (mkt && isPinnedMarketplace(mkt, ver)) {
    if (inst) cmds.push(['plugin', 'marketplace', 'update', PSTACK_MKT], ['plugin', 'update', 'pstack@pstack-claude', '-s', 'user']);
    else cmds.push(['plugin', 'install', 'pstack@pstack-claude', '-s', 'user']);
  } else {
    if (hasMkt) cmds.push(['plugin', 'marketplace', 'remove', PSTACK_MKT]);
    cmds.push(['plugin', 'marketplace', 'add', pinnedSource], ['plugin', 'install', 'pstack@pstack-claude', '-s', 'user']);
  }
  return runClaude(cmds, inst ? 'updated' : 'installed');
}

function findAgyPstackSource(claudeDir, ver) {
  const mktRoot = join(claudeDir, 'plugins', 'marketplaces', 'pstack-claude');
  const mktPlugin = join(mktRoot, 'plugins', 'pstack');
  if (existsSync(mktPlugin) && mktMatchesVer(mktRoot, mktPlugin, ver)) return mktPlugin;
  const cached = join(claudeDir, 'plugins', 'cache', 'pstack-claude', 'pstack', ver);
  if (existsSync(cached)) return cached;
  return '';
}

function stageCleanPluginDir(srcDir) {
  const stageRoot = mkdtempSync(join(tmpdir(), 'pstack-agy-'));
  const dest = join(stageRoot, 'pstack');
  cpSync(srcDir, dest, {
    recursive: true,
    filter: p => !EXCLUDED_PLUGIN_STATE.has(basename(p)),
  });
  return { stageRoot, dest };
}

function pstackAgyStep(claudeDir, geminiDir, ver, srcDir = '', isCleanClone = false) {
  if (!existsSync(geminiDir)) return true;
  if (agyPstackVersion(geminiDir) === ver) { say('ok', `agy plugin pstack@${ver}`); return true; }
  const list = spawnSync('agy', ['plugin', 'list', '--json'], { encoding: 'utf8' });
  if (list.error?.code === 'ENOENT') { console.log('agy not found; run: agy plugin install <pstack-dir>'); return true; }
  if (list.error || list.status !== 0) {
    console.log('bank setup: agy plugin list failed');
    conflicts++;
    return false;
  }
  let listed = null;
  try {
    const j = JSON.parse(list.stdout || '');
    if (Array.isArray(j)) listed = j;
  } catch {}
  if (!listed) {
    console.log('bank setup: agy plugin list failed: invalid JSON');
    conflicts++;
    return false;
  }
  const existing = listed.find(p => p?.name === 'pstack' || p?.id === 'pstack');
  if (existing?.version === ver) { say('ok', `agy plugin pstack@${ver}`); return true; }

  const rawSrc = srcDir || findAgyPstackSource(claudeDir, ver);
  if (DRY) {
    if (existing) say('would run', 'agy plugin uninstall pstack');
    say('would run', `agy plugin install ${rawSrc ? shortPath(rawSrc) : `pstack@${ver}`}`);
    return true;
  }

  let tmpClone = '';
  let stageRoot = '';
  let installSrc = rawSrc;
  try {
    if (!installSrc || !existsSync(installSrc)) {
      tmpClone = mkdtempSync(join(tmpdir(), 'pstack-'));
      const cl = spawnSync('git', ['clone', '--quiet', '--depth', '1', '--branch', `v${ver}`, PSTACK_CLAUDE_URL, tmpClone], { encoding: 'utf8', timeout: gitLongMs() });
      if (cl.error || cl.status !== 0 || !existsSync(join(tmpClone, 'plugins', 'pstack'))) {
        console.log(`bank setup: pstack v${ver} clone failed for agy`);
        conflicts++;
        return false;
      }
      installSrc = join(tmpClone, 'plugins', 'pstack');
    } else if (!isCleanClone) {
      const staged = stageCleanPluginDir(installSrc);
      stageRoot = staged.stageRoot;
      installSrc = staged.dest;
    }
    if (existing) {
      const un = spawnSync('agy', ['plugin', 'uninstall', 'pstack'], { stdio: 'inherit' });
      if (un.error || un.status !== 0) {
        console.log('bank setup: agy plugin uninstall pstack failed');
        conflicts++;
        return false;
      }
    }
    const r = spawnSync('agy', ['plugin', 'install', installSrc], { stdio: 'inherit' });
    if (r.error || r.status !== 0) {
      console.log(`bank setup: agy plugin install ${ver} failed`);
      conflicts++;
      return false;
    }
    say('installed', `agy plugin pstack@${ver}`);
    return true;
  } finally {
    if (stageRoot) try { rmSync(stageRoot, { recursive: true, force: true }); } catch {}
    if (tmpClone) try { rmSync(tmpClone, { recursive: true, force: true }); } catch {}
  }
}

function pstackPinStep() {
  section('pstack');
  const probs = versionProblems(ROOT);
  const ver = probs.length ? '' : readPstackVersion(ROOT);
  if (!ver) {
    conflicts++;
    if (probs.length) console.log(probs.join('\n'));
    say('failed', PSTACK_VERSION_REL);
    return '';
  }
  const claudeDir = claudeConfigDir(), geminiDir = join(HOME, '.gemini');
  if (DRY) {
    runCheckPlaybooks(findCheckPlaybooks(claudeDir, geminiDir, ver));
    pstackClaudeStep(claudeDir, ver);
    pstackAgyStep(claudeDir, geminiDir, ver, findAgyPstackSource(claudeDir, ver), false);
    return ver;
  }
  const preflight = preflightPstackSource(claudeDir, ver);
  if (!preflight) return '';
  try {
    if (!runCheckPlaybooks(checkScriptOf(preflight.pluginDir))) return '';
    pstackClaudeStep(claudeDir, ver);
    pstackAgyStep(claudeDir, geminiDir, ver, preflight.pluginDir, preflight.clean);
    return ver;
  } finally {
    if (preflight.tmpClone) try { rmSync(preflight.tmpClone, { recursive: true, force: true }); } catch {}
  }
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

function syncOpencodeJson(ocJson, sheetPath, pstackRef) {
  let st = null;
  try { st = lstatSync(ocJson); } catch {}
  if (!st) return;
  if (st.isSymbolicLink() || !st.isFile()) { conflicts++; return say('conflict', ocJson); }
  let obj;
  try { obj = JSON.parse(readFileSync(ocJson, 'utf8')); } catch { conflicts++; return say('conflict', ocJson); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) ||
      ('instructions' in obj && !Array.isArray(obj.instructions)) ||
      ('plugins' in obj && !Array.isArray(obj.plugins))) {
    conflicts++;
    return say('conflict', ocJson);
  }
  let changed = false;
  const list = obj.instructions || [];
  if (!list.includes(sheetPath)) {
    obj.instructions = [...list, sheetPath];
    changed = true;
  }
  if (pstackRef) {
    const plugins = obj.plugins || [];
    if (!plugins.includes(pstackRef)) {
      const replaced = plugins.some(isPstackOcPlugin);
      const next = [];
      let put = false;
      for (const entry of plugins) {
        if (isPstackOcPlugin(entry)) {
          if (!put) { next.push(pstackRef); put = true; }
        } else next.push(entry);
      }
      if (!replaced) next.push(pstackRef);
      obj.plugins = next;
      changed = true;
    }
  }
  if (!changed) return say('ok', ocJson);
  if (DRY) return say('would update', ocJson);
  writeFileSync(ocJson, JSON.stringify(obj, null, 2) + '\n');
  say('updated', ocJson);
}

function pstackSheetsStep(pinnedVer) {
  const parsed = parseModels(readFileSync(join(ROOT, PSTACK_MODELS_REL), 'utf8'), readFileSync(join(ROOT, DISPATCH_REL), 'utf8'));
  syncSheet(join(claudeConfigDir(), 'pstack-models.md'), renderSheet(parsed, 'claude'));
  const ocDir = join(HOME, '.config', 'opencode');
  if (existsSync(ocDir)) {
    const ocSheet = join(ocDir, 'pstack-models.md');
    syncSheet(ocSheet, renderSheet(parsed, 'opencode'));
    syncOpencodeJson(join(ocDir, 'opencode.json'), ocSheet, pinnedVer ? `github:${PSTACK_REPO}#v${pinnedVer}` : '');
  }
  const geminiDir = join(HOME, '.gemini');
  if (existsSync(geminiDir)) {
    syncSheet(join(geminiDir, 'config', 'pstack-models.md'), renderSheet(parsed, 'agy'));
  }
}

function runClaude(list, ok) {
  for (const c of list) {
    if (DRY) { say('would run', `claude ${c.join(' ')}`); continue; }
    const r = spawnSync('claude', c, { stdio: 'inherit' });
    if (r.error || r.status !== 0) { console.log(`bank setup: claude ${c.join(' ')} failed`); conflicts++; return false; }
    if (ok) say(ok, `claude ${c.join(' ')}`);
  }
  return true;
}

function pluginStep() {
  const cmds = [['plugin', 'marketplace', 'add', ROOT], ['plugin', 'install', 'luna-bank@luna-bank']];
  const updates = [['plugin', 'marketplace', 'update', 'luna-bank'], ['plugin', 'update', 'luna-bank@luna-bank']];
  const list = spawnSync('claude', ['plugin', 'list'], { encoding: 'utf8' });
  if (list.error?.code === 'ENOENT') { console.log('claude not found; run:'); for (const c of cmds) console.log(`  claude ${c.join(' ')}`); }
  else if (list.error || list.status !== 0) { console.log('bank setup: claude plugin list failed'); conflicts++; }
  else if (/luna-bank/.test(list.stdout || '')) { say('ok', 'plugin luna-bank'); runClaude(updates, 'updated'); }
  else runClaude(cmds);
}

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

function opencodeStep({ agents }) {
  const oc = join(HOME, '.config', 'opencode');
  if (!existsSync(oc)) return;
  section('OpenCode');
  link(join(oc, 'plugins', 'memory-bank.js'), join(ROOT, 'adapters', 'opencode', 'bank.js'));
  const repoAgents = readdirSync(join(ROOT, 'prompts', 'agents')).filter(f => f.endsWith('.md'));
  for (const f of repoAgents) link(join(oc, 'agents', f), join(ROOT, 'prompts', 'agents', f));
  for (const [d, f] of agents) link(join(oc, 'agents', f), join(d, f));
  removeDanglingAgentLinks(join(oc, 'agents'), new Set([...repoAgents, ...agents.map(([, f]) => f)]));
  for (const [name, dir] of frameworkSkills(FRAMEWORK_COMMANDS_DIR)) {
    link(join(oc, 'commands', `${name}.md`), join(dir, 'SKILL.md'));
  }
}

const GRAPHIFY_PLATFORMS = ['claude', 'opencode'];
function graphifyStep() {
  section('graphify');
  const probe = spawnSync('graphify', ['--version'], { encoding: 'utf8' });
  if (probe.error?.code === 'ENOENT' || probe.status !== 0) {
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

const hookChainBlock = hookPath => [
  HOOK_CHAIN_START,
  `[ -f '${hookPath}' ] && '${hookPath}' "$@" >/dev/null 2>&1 || true`,
  HOOK_CHAIN_END,
].join('\n') + '\n';

function installGitHook(dest, target) {
  let st = null;
  try { st = lstatSync(dest); } catch {}
  if (!st || st.isSymbolicLink()) return link(dest, target);
  let content;
  try { content = readFileSync(dest, 'utf8'); } catch { conflicts++; return say('conflict', dest, target); }
  if (content.includes(HOOK_CHAIN_START) && content.includes(HOOK_CHAIN_END)) return say('ok', dest, target);
  if (DRY) return say('would update', dest, target);
  try { appendFileSync(dest, `\n${hookChainBlock(target)}`); } catch (e) { conflicts++; return say('failed', dest, target); }
  say('updated', dest, target);
}

function gitHooksStep() {
  const gp = cfg('paths.git_hooks_dir') || git('rev-parse', '--git-path', 'hooks', { cwd: ROOT });
  if (!gp) return;
  section('Git Hooks');
  for (const h of ['post-checkout', 'post-commit', 'post-merge']) installGitHook(join(resolve(ROOT, gp), h), join(ROOT, 'hooks', 'git', h));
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
  let hooks = {};
  try { if (existsSync(file)) hooks = JSON.parse(readFileSync(file, 'utf8')); }
  catch (e) { say('conflict', file); console.error('bank: agy hooks:', e.message); conflicts++; return; }
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) { say('conflict', file); console.error('bank: agy hooks: not a JSON object'); conflicts++; return; }
  const spec = agyHookSpec();
  if (JSON.stringify(hooks[AGY_HOOK_KEY]) === JSON.stringify(spec)) { say('ok', file); return; }
  if (DRY) { say('would update', file); return; }
  hooks[AGY_HOOK_KEY] = spec;
  try { writeFileSync(file, JSON.stringify(hooks, null, 2) + '\n'); say('updated', file); }
  catch (e) { say('failed', file); console.error('bank: agy hooks:', e.message); conflicts++; }
}

export async function setup() {
  bankSkeleton();
  configAndCliLinks();
  globalInstructionsStep();
  const claude = claudeLinks();
  if (!claude) return 1;
  pluginStep();
  const pinnedVer = pstackPinStep();
  if (pinnedVer) pstackStep();
  pstackSheetsStep(pinnedVer);
  opencodeStep(claude);
  agyHooksStep();
  agySkillsStep(claude.skills);
  graphifyStep();
  gitHooksStep();
  const depFailed = await dependencyStep();
  if (existsSync(BANK)) console.log();
  const bad = existsSync(BANK) ? check() : 0;
  return conflicts || bad || depFailed ? 1 : 0;
}
