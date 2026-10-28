// `bank setup [--dry]`: idempotent new-machine setup (symlinks, bank skeleton, plugin). Never overwrites; prints `ok|created|conflict <path> -> <target>`.
// Lazy-imported by bank.mjs (hook startup cost).
import { existsSync, mkdirSync, lstatSync, readdirSync, realpathSync, symlinkSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { BANK, dirs } from './paths.mjs';
import { check } from './check.mjs';

const DRY = process.argv.slice(2).includes('--dry');
const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const HOME = homedir(), CFG = join(HOME, '.config', 'luna-bank');
let conflicts = 0;
const say = (st, p, t = '') => console.log(`${st} ${p}${t ? ' -> ' + t : ''}`);

function link(path, target, isDir = false) {
  let st = null;
  try { st = lstatSync(path); } catch {}
  if (st) {
    let same = false;
    try { same = st.isSymbolicLink() && realpathSync(path) === realpathSync(target); } catch {}
    if (same) return say('ok', path, target);
    conflicts++; return say('conflict', path, target);
  }
  if (DRY) return say('would create', path, target);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, process.platform === 'win32' && isDir ? 'junction' : undefined);
  say('created', path, target);
}

// 1 bank skeleton
if (existsSync(BANK)) say('ok', BANK);
else if (DRY) say('would create', BANK);
else {
  for (const d of ['rules/global', 'knowledge/global', 'work']) mkdirSync(join(BANK, d), { recursive: true });
  spawnSync('git', ['init', '-q', BANK], { stdio: 'ignore' });
  say('created', BANK);
}
// 2 config links; 3 CLI
link(join(CFG, 'framework'), ROOT, true);
if (existsSync(BANK)) link(join(CFG, 'bank'), realpathSync(BANK), true);
else say('would create', join(CFG, 'bank'), BANK);
link(join(HOME, '.local', 'bin', 'bank'), join(ROOT, 'bin', 'bank.mjs'));
const lb = join(HOME, '.local', 'bin');
if (!(process.env.PATH || '').split(process.platform === 'win32' ? ';' : ':').includes(lb)) console.log('add to your shell profile: export PATH="$HOME/.local/bin:$PATH"');
// 4 skills, curate agents; 5 rules
for (const s of dirs(join(ROOT, 'agent-skills'))) link(join(HOME, '.claude', 'skills', s), join(ROOT, 'agent-skills', s), true);
const agentDirs = ['curate', 'orchestrate'].map(d => join(ROOT, 'agent-skills', d, 'agents')).filter(d => existsSync(d));
const agents = agentDirs.flatMap(d => readdirSync(d).filter(f => f.endsWith('.md')).map(f => [d, f]));
for (const [d, f] of agents) link(join(HOME, '.claude', 'agents', f), join(d, f));
link(join(HOME, '.claude', 'agents', 'implementer.md'), join(ROOT, 'agents', 'implementer.md'));
link(join(HOME, '.claude', 'rules', 'bank'), join(BANK, 'rules', 'global'), true);
// 6 plugin
const cmds = [['plugin', 'marketplace', 'add', ROOT], ['plugin', 'install', 'luna-bank@luna-bank']];
const list = spawnSync('claude', ['plugin', 'list'], { encoding: 'utf8' });
if (list.error) { console.log('claude not found; run:'); for (const c of cmds) console.log(`  claude ${c.join(' ')}`); }
else if (/luna-bank/.test(list.stdout || '')) say('ok', 'plugin luna-bank');
else for (const c of cmds) {
  if (DRY) { say('would run', `claude ${c.join(' ')}`); continue; }
  const r = spawnSync('claude', c, { stdio: 'inherit' });
  if (r.status) { console.log(`bank setup: claude ${c.join(' ')} failed`); conflicts++; }
}
// 7 opencode
const oc = join(HOME, '.config', 'opencode');
if (existsSync(oc)) {
  link(join(oc, 'plugins', 'memory-bank.js'), join(ROOT, 'adapters', 'opencode', 'bank.js'));
  link(join(oc, 'agents', 'critic.md'), join(ROOT, 'agents', 'critic.md'));
  link(join(oc, 'agents', 'implementer.md'), join(ROOT, 'agents', 'implementer.md'));
  for (const [d, f] of agents) link(join(oc, 'agents', f), join(d, f));
  link(join(oc, 'commands', 'handoff.md'), join(ROOT, 'agent-skills', 'handoff', 'SKILL.md'));
  link(join(oc, 'commands', 'log.md'), join(ROOT, 'agent-skills', 'log', 'SKILL.md'));
  link(join(oc, 'commands', 'overview.md'), join(ROOT, 'agent-skills', 'overview', 'SKILL.md'));
}
// 8 check
const bad = existsSync(BANK) ? check() : 0;
process.exit(conflicts || bad ? 1 : 0);
