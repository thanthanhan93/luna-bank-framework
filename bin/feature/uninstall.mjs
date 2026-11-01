// `bank uninstall [--dry]`: reverse of `bank setup`.
// Removes symlinks into the framework root, rules/bank, and config links.
// Runs plugin uninstall and marketplace remove.
// Never touches bank data, repo files, or foreign symlinks.
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, unlinkSync, rmdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BANK, HOME, CFG, ROOT } from '../infra/roots.mjs';
import { skillsHome, isOurs } from '../entity/skill.mjs';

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

// 1. CLI link
removeLink(join(HOME, '.local', 'bin', 'bank'), ROOT);

// 2. Config links
removeLink(join(CFG, 'framework'), ROOT);
// bank link can resolve to BANK
const bankTarget = existsSync(BANK) ? realpathSync(BANK) : resolve(BANK);
removeLink(join(CFG, 'bank'), bankTarget);

// 3. Claude skills and agents pointing into ROOT
// Skills: scan ~/.claude/skills and skillsHome() (the same dir unless CLAUDE_CONFIG_DIR is set); remove links into ROOT and bank-owned skill links (isOurs, dangling included).
for (const skillsDir of new Set([skillsHome({}, HOME), skillsHome()])) {
  if (!existsSync(skillsDir)) continue;
  for (const f of readdirSync(skillsDir)) { const p = join(skillsDir, f); removeLink(p, ROOT, isOurs(p)); }
}
const agentsDir = join(HOME, '.claude', 'agents');
if (existsSync(agentsDir)) {
  for (const f of readdirSync(agentsDir)) removeLink(join(agentsDir, f), ROOT);
}

// 4. Claude rules/bank pointing into bankTarget
removeLink(join(HOME, '.claude', 'rules', 'bank'), bankTarget);

// 5. Opencode links pointing into ROOT
const oc = join(HOME, '.config', 'opencode');
if (existsSync(oc)) {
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

// 6. Pi extension link (setup links it when ~/.pi exists, ADR 0038) pointing into ROOT
removeLink(join(HOME, '.pi', 'agent', 'extensions', 'bank.ts'), ROOT);

// 7. Clean up ~/.config/luna-bank if empty
if (!DRY && existsSync(CFG)) {
  try {
    if (readdirSync(CFG).length === 0) rmdirSync(CFG);
  } catch {}
}

// 7. Claude plugin removal: only what is installed
let pluginFail = 0;
const claude = (...a) => spawnSync('claude', a, { encoding: 'utf8' });
const list = claude('plugin', 'list');
if (list.error) {
  console.log('claude not found; run:');
  console.log('  claude plugin uninstall luna-bank@luna-bank');
  console.log('  claude plugin marketplace remove luna-bank');
} else {
  const mkts = claude('plugin', 'marketplace', 'list');
  const pCmds = [];
  if (/luna-bank@luna-bank/.test(list.stdout || '')) pCmds.push(['plugin', 'uninstall', 'luna-bank@luna-bank']);
  if (/\bluna-bank\b/.test(mkts.stdout || '')) pCmds.push(['plugin', 'marketplace', 'remove', 'luna-bank']);
  for (const c of pCmds) {
    if (DRY) { say('would run', `claude ${c.join(' ')}`); continue; }
    const r = spawnSync('claude', c, { stdio: 'inherit' });
    if (r.status) { console.error(`bank uninstall: claude ${c.join(' ')} failed`); pluginFail++; }
  }
}

process.exit(pluginFail ? 1 : 0);
