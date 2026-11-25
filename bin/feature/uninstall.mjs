// `bank uninstall [--dry]`: reverse of `bank setup`. `uninstall()` returns the exit code.
// Removes symlinks into the framework root, rules/bank, and config links.
// Runs plugin uninstall and marketplace remove.
// Never touches bank data, repo files, or foreign symlinks.
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BANK, HOME, CFG, ROOT } from '../infra/roots.mjs';
import { skillsHome, isOurs, FRAMEWORK_SKILLS_DIR, FRAMEWORK_COMMANDS_DIR } from '../entity/skill.mjs';
import { AGY_HOOK_KEY, agyHooksFile } from '../entity/agy-hooks.mjs';

const DRY = process.argv.slice(2).includes('--dry');

const say = (st, p) => console.log(`${st} ${p}`);

// Check if a path points into the expected target directory
function pointsTo(path, expectedRoot) {
  try {
    const raw = readlinkSync(path);
    const resolved = resolve(dirname(path), raw);
    if (resolved === expectedRoot || resolved.startsWith(expectedRoot + '/')) return true;
  } catch {}
  try {
    const real = realpathSync(path);
    if (real === expectedRoot || real.startsWith(expectedRoot + '/')) return true;
  } catch {}
  return false;
}

function removeLink(path, expectedRoot, owned = false) {
  let st = null;
  try { st = lstatSync(path); } catch {}
  if (!st) return; // not found, nothing to do
  if (!st.isSymbolicLink()) return say('skip', path);
  if (!owned && !pointsTo(path, expectedRoot)) return say('skip', path);

  if (DRY) return say('would remove', path);
  try {
    unlinkSync(path);
    say('removed', path);
  } catch (e) {
    console.error(`bank uninstall: failed to remove ${path}: ${e.message}`);
  }
}

function removeClaudeLinks(bankTarget) {
  // Skills: scan ~/.claude/skills and skillsHome() (the same dir unless CLAUDE_CONFIG_DIR is set); remove links into ROOT and bank-owned skill links (isOurs, dangling included).
  for (const skillsDir of new Set([skillsHome({}, HOME), skillsHome()])) {
    if (!existsSync(skillsDir)) continue;
    for (const f of readdirSync(skillsDir)) { const p = join(skillsDir, f); removeLink(p, ROOT, isOurs(p)); }
  }
  const agentsDir = join(HOME, '.claude', 'agents');
  if (existsSync(agentsDir)) {
    for (const f of readdirSync(agentsDir)) removeLink(join(agentsDir, f), ROOT);
  }
  removeLink(join(HOME, '.claude', 'rules', 'bank'), bankTarget);
}

function removeOpencodeLinks() {
  const oc = join(HOME, '.config', 'opencode');
  if (!existsSync(oc)) return;
  removeLink(join(oc, 'plugins', 'memory-bank.js'), ROOT);
  const ocAgents = join(oc, 'agents');
  if (existsSync(ocAgents)) {
    for (const f of readdirSync(ocAgents)) removeLink(join(ocAgents, f), ROOT);
  }
  const ocCmds = join(oc, 'commands');
  if (existsSync(ocCmds)) {
    for (const f of readdirSync(ocCmds)) removeLink(join(ocCmds, f), ROOT);
  }
}

// agy: drop only the bank's named entry from ~/.gemini/config/hooks.json; other named hooks (orca-status) stay. An unreadable file is left untouched.
function removeAgyHooks() {
  const file = agyHooksFile(HOME);
  let hooks;
  try { hooks = JSON.parse(readFileSync(file, 'utf8')); } catch { return; }
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks) || !Object.hasOwn(hooks, AGY_HOOK_KEY)) return;
  if (DRY) return say('would remove', `${file} ${AGY_HOOK_KEY}`);
  delete hooks[AGY_HOOK_KEY];
  try {
    writeFileSync(file, JSON.stringify(hooks, null, 2) + '\n');
    say('removed', `${file} ${AGY_HOOK_KEY}`);
  } catch (e) {
    console.error(`bank uninstall: failed to update ${file}: ${e.message}`);
  }
}

function removeAgyLinks() {
  const dir = join(HOME, '.gemini', 'config', 'skills');
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (pointsTo(path, FRAMEWORK_SKILLS_DIR) || pointsTo(path, FRAMEWORK_COMMANDS_DIR)) removeLink(path, ROOT);
  }
}

function removeEmptyConfigDir() {
  if (DRY || !existsSync(CFG)) return;
  try {
    if (readdirSync(CFG).length === 0) rmdirSync(CFG);
  } catch {}
}

// Claude plugin removal: only what is installed. Returns the number of failed commands.
function removePlugin() {
  let pluginFail = 0;
  const claude = (...a) => spawnSync('claude', a, { encoding: 'utf8' });
  const list = claude('plugin', 'list');
  if (list.error) {
    console.log('claude not found; run:');
    console.log('  claude plugin uninstall luna-bank@luna-bank');
    console.log('  claude plugin marketplace remove luna-bank');
    return pluginFail;
  }
  const mkts = claude('plugin', 'marketplace', 'list');
  const pCmds = [];
  if (/luna-bank@luna-bank/.test(list.stdout || '')) pCmds.push(['plugin', 'uninstall', 'luna-bank@luna-bank']);
  if (/\bluna-bank\b/.test(mkts.stdout || '')) pCmds.push(['plugin', 'marketplace', 'remove', 'luna-bank']);
  for (const c of pCmds) {
    if (DRY) { say('would run', `claude ${c.join(' ')}`); continue; }
    const r = spawnSync('claude', c, { stdio: 'inherit' });
    if (r.status) { console.error(`bank uninstall: claude ${c.join(' ')} failed`); pluginFail++; }
  }
  return pluginFail;
}

export function uninstall() {
  removeLink(join(HOME, '.local', 'bin', 'bank'), ROOT);
  removeLink(join(CFG, 'framework'), ROOT);
  const bankTarget = existsSync(BANK) ? realpathSync(BANK) : resolve(BANK); // the bank link can resolve to BANK
  removeLink(join(CFG, 'bank'), bankTarget);
  removeClaudeLinks(bankTarget);
  removeLink(join(HOME, '.agents', 'playbooks', 'bank.md'), ROOT);
  removeLink(join(HOME, '.agents', 'playbooks', 'orca.md'), ROOT);
  removeOpencodeLinks();
  removeAgyHooks();
  removeAgyLinks();
  removeEmptyConfigDir();
  return removePlugin() ? 1 : 0;
}
