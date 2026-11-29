// Pstack plugin pinning, playbook check, and model-sheet sync for setup. Used by: bin/feature/setup.mjs.
import { cpSync, existsSync, mkdirSync, mkdtempSync, lstatSync, readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { HOME, ROOT } from '../infra/roots.mjs';
import { gitLongMs } from '../infra/git.mjs';
import { cfg } from '../infra/config.mjs';
import { parseModels, renderSheet, readPstackVersion, versionProblems, DISPATCH_REL, PSTACK_MODELS_REL, PSTACK_VERSION_REL } from '../entity/pstack-models.mjs';

export function pstackStep(ctx) {
  ctx.link(join(HOME, '.agents', 'playbooks', 'bank.md'), join(ROOT, 'prompts', 'pstack', 'bank.md'));
  ctx.link(join(HOME, '.agents', 'playbooks', 'orca.md'), join(ROOT, 'prompts', 'pstack', 'orca.md'));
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

function preflightPstackSource(claudeDir, ver, ctx) {
  const local = localPinnedPstackDir(claudeDir, ver);
  if (local) return { pluginDir: local, tmpClone: '', clean: false };
  const tmpClone = mkdtempSync(join(tmpdir(), 'pstack-'));
  const cl = spawnSync('git', ['clone', '--quiet', '--depth', '1', '--branch', `v${ver}`, PSTACK_CLAUDE_URL, tmpClone], { encoding: 'utf8', timeout: gitLongMs() });
  const pluginDir = join(tmpClone, 'plugins', 'pstack');
  if (cl.error || cl.status !== 0 || !hasCheckPlaybooks(pluginDir)) {
    try { rmSync(tmpClone, { recursive: true, force: true }); } catch {}
    console.log(`bank setup: pstack v${ver} clone failed`);
    ctx.say('failed', 'check-playbooks.mjs');
    ctx.addConflict();
    return null;
  }
  return { pluginDir, tmpClone, clean: true };
}

function runCheckPlaybooks(scriptPath, ctx) {
  const pstackDir = join(ROOT, 'prompts', 'pstack');
  if (ctx.dry) { ctx.say('would run', `node ${ctx.shortPath(scriptPath || 'check-playbooks.mjs')} ${ctx.shortPath(pstackDir)}`); return true; }
  if (!scriptPath || !existsSync(scriptPath)) {
    ctx.say('failed', 'check-playbooks.mjs');
    ctx.addConflict();
    return false;
  }
  let stage = '';
  try {
    stage = mkdtempSync(join(tmpdir(), 'pstack-check-'));
    const pbDir = join(stage, '.agents', 'playbooks');
    mkdirSync(pbDir, { recursive: true });
    const files = readdirSync(pstackDir).filter(n => n.endsWith('.md') && n !== 'models.md');
    if (!files.length) {
      ctx.say('failed', 'check-playbooks.mjs');
      ctx.addConflict();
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
      ctx.say('failed', 'check-playbooks.mjs');
      ctx.addConflict();
      return false;
    }
    ctx.say('ok', 'check-playbooks.mjs');
    return true;
  } finally {
    if (stage) try { rmSync(stage, { recursive: true, force: true }); } catch {}
  }
}

function pstackClaudeStep(claudeDir, ver, ctx) {
  const inst = claudePstackEntry(claudeDir);
  const mkt = claudePstackMarketplace(claudeDir);
  if (inst?.version === ver && inst.installPath && existsSync(inst.installPath) && (!mkt || isPinnedMarketplace(mkt, ver))) {
    ctx.say('ok', `plugin pstack@${ver}`);
    return true;
  }
  const pinnedSource = `${PSTACK_CLAUDE_URL}#v${ver}`;
  const mktList = spawnSync('claude', ['plugin', 'marketplace', 'list'], { encoding: 'utf8' });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (mktList.error)?.code === 'ENOENT') {
    console.log('claude not found; run:');
    if (mkt && !isPinnedMarketplace(mkt, ver)) console.log(`  claude plugin marketplace remove ${PSTACK_MKT}`);
    console.log(`  claude plugin marketplace add ${pinnedSource}`);
    console.log('  claude plugin install pstack@pstack-claude -s user');
    return true;
  }
  if (mktList.error || mktList.status !== 0) {
    console.log('bank setup: claude plugin marketplace list failed');
    ctx.addConflict();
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
  return ctx.runClaude(cmds, inst ? 'updated' : 'installed');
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

function pstackAgyStep(claudeDir, geminiDir, ver, srcDir = '', isCleanClone = false, ctx) {
  if (!existsSync(geminiDir)) return true;
  if (agyPstackVersion(geminiDir) === ver) { ctx.say('ok', `agy plugin pstack@${ver}`); return true; }
  const list = spawnSync('agy', ['plugin', 'list', '--json'], { encoding: 'utf8' });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (list.error)?.code === 'ENOENT') { console.log('agy not found; run: agy plugin install <pstack-dir>'); return true; }
  if (list.error || list.status !== 0) {
    console.log('bank setup: agy plugin list failed');
    ctx.addConflict();
    return false;
  }
  let listed = null;
  try {
    const j = JSON.parse(list.stdout || '');
    if (Array.isArray(j)) listed = j;
  } catch {}
  if (!listed) {
    console.log('bank setup: agy plugin list failed: invalid JSON');
    ctx.addConflict();
    return false;
  }
  const existing = listed.find(p => p?.name === 'pstack' || p?.id === 'pstack');
  if (existing?.version === ver) { ctx.say('ok', `agy plugin pstack@${ver}`); return true; }

  const rawSrc = srcDir || findAgyPstackSource(claudeDir, ver);
  if (ctx.dry) {
    if (existing) ctx.say('would run', 'agy plugin uninstall pstack');
    ctx.say('would run', `agy plugin install ${rawSrc ? ctx.shortPath(rawSrc) : `pstack@${ver}`}`);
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
        ctx.addConflict();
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
        ctx.addConflict();
        return false;
      }
    }
    const r = spawnSync('agy', ['plugin', 'install', installSrc], { stdio: 'inherit' });
    if (r.error || r.status !== 0) {
      console.log(`bank setup: agy plugin install ${ver} failed`);
      ctx.addConflict();
      return false;
    }
    ctx.say('installed', `agy plugin pstack@${ver}`);
    return true;
  } finally {
    if (stageRoot) try { rmSync(stageRoot, { recursive: true, force: true }); } catch {}
    if (tmpClone) try { rmSync(tmpClone, { recursive: true, force: true }); } catch {}
  }
}

export function pstackPinStep(ctx) {
  ctx.section('pstack');
  const probs = versionProblems(ROOT);
  const ver = probs.length ? '' : readPstackVersion(ROOT);
  if (!ver) {
    ctx.addConflict();
    if (probs.length) console.log(probs.join('\n'));
    ctx.say('failed', PSTACK_VERSION_REL);
    return '';
  }
  const claudeDir = claudeConfigDir(), geminiDir = join(HOME, '.gemini');
  if (ctx.dry) {
    runCheckPlaybooks(findCheckPlaybooks(claudeDir, geminiDir, ver), ctx);
    pstackClaudeStep(claudeDir, ver, ctx);
    pstackAgyStep(claudeDir, geminiDir, ver, findAgyPstackSource(claudeDir, ver), false, ctx);
    return ver;
  }
  const preflight = preflightPstackSource(claudeDir, ver, ctx);
  if (!preflight) return '';
  try {
    if (!runCheckPlaybooks(checkScriptOf(preflight.pluginDir), ctx)) return '';
    pstackClaudeStep(claudeDir, ver, ctx);
    pstackAgyStep(claudeDir, geminiDir, ver, preflight.pluginDir, preflight.clean, ctx);
    return ver;
  } finally {
    if (preflight.tmpClone) try { rmSync(preflight.tmpClone, { recursive: true, force: true }); } catch {}
  }
}

function syncSheet(dest, content, ctx) {
  let st = null;
  try { st = lstatSync(dest); } catch {}
  if (st) {
    if (st.isSymbolicLink() || !st.isFile()) { ctx.addConflict(); return ctx.say('conflict', dest); }
    if (readFileSync(dest, 'utf8') === content) return ctx.say('ok', dest);
    if (ctx.dry) return ctx.say('would update', dest);
    writeFileSync(dest, content);
    return ctx.say('updated', dest);
  }
  if (ctx.dry) return ctx.say('would create', dest);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content);
  ctx.say('created', dest);
}

function syncOpencodeJson(ocJson, sheetPath, pstackRef, ctx) {
  let st = null;
  try { st = lstatSync(ocJson); } catch {}
  if (!st) return;
  if (st.isSymbolicLink() || !st.isFile()) { ctx.addConflict(); return ctx.say('conflict', ocJson); }
  let obj;
  try { obj = JSON.parse(readFileSync(ocJson, 'utf8')); } catch { ctx.addConflict(); return ctx.say('conflict', ocJson); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) ||
      ('instructions' in obj && !Array.isArray(obj.instructions)) ||
      ('plugins' in obj && !Array.isArray(obj.plugins))) {
    ctx.addConflict();
    return ctx.say('conflict', ocJson);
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
  if (!changed) return ctx.say('ok', ocJson);
  if (ctx.dry) return ctx.say('would update', ocJson);
  writeFileSync(ocJson, JSON.stringify(obj, null, 2) + '\n');
  ctx.say('updated', ocJson);
}

export function pstackSheetsStep(pinnedVer, ctx) {
  const parsed = parseModels(readFileSync(join(ROOT, PSTACK_MODELS_REL), 'utf8'), readFileSync(join(ROOT, DISPATCH_REL), 'utf8'));
  syncSheet(join(claudeConfigDir(), 'pstack-models.md'), renderSheet(parsed, 'claude'), ctx);
  const ocDir = join(HOME, '.config', 'opencode');
  if (existsSync(ocDir)) {
    const ocSheet = join(ocDir, 'pstack-models.md');
    syncSheet(ocSheet, renderSheet(parsed, 'opencode'), ctx);
    syncOpencodeJson(join(ocDir, 'opencode.json'), ocSheet, pinnedVer ? `github:${PSTACK_REPO}#v${pinnedVer}` : '', ctx);
  }
  const geminiDir = join(HOME, '.gemini');
  if (existsSync(geminiDir)) {
    syncSheet(join(geminiDir, 'config', 'pstack-models.md'), renderSheet(parsed, 'agy'), ctx);
  }
}
