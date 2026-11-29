// Per-sample isolated bank, git remote, CLAUDE_CONFIG_DIR, and env allowlist. Used by: eval/probe/probe.mjs, eval/trigger/trigger.mjs.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const ALLOWED_ENV_KEYS = ['PATH', 'HOME', 'TMPDIR', 'CLAUDE_CONFIG_DIR', 'MEMORY_BANK'];

export function readSettingsEnv(settingsPath = join(homedir(), '.claude', 'settings.json')) {
  try {
    const raw = JSON.parse(readFileSync(settingsPath, 'utf8'));
    const envBlock = raw?.env;
    if (!envBlock || typeof envBlock !== 'object') return {};
    const out = {};
    for (const [k, v] of Object.entries(envBlock)) {
      if (k.startsWith('ANTHROPIC_') && typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function envAllowlist({
  baseEnv = process.env,
  settingsPath = join(homedir(), '.claude', 'settings.json'),
  configDir,
  bankDir,
} = {}) {
  const out = {};
  for (const key of ALLOWED_ENV_KEYS) {
    if (baseEnv[key] !== undefined) out[key] = String(baseEnv[key]);
  }
  const anthropic = readSettingsEnv(settingsPath);
  for (const [k, v] of Object.entries(anthropic)) {
    out[k] = v;
  }
  if (configDir !== undefined) out.CLAUDE_CONFIG_DIR = configDir;
  if (bankDir !== undefined) out.MEMORY_BANK = bankDir;
  return out;
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function createSandbox({
  prefix = 'eval-sandbox-',
  skills = [],
  symlinkSkillsFrom = null,
  excludeSkills = [],
} = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const bareRepo = join(root, 'origin.git');
  const bank = join(root, 'bank');
  const configDir = join(root, 'claude-config');

  mkdirSync(bareRepo, { recursive: true });
  git(bareRepo, ['init', '--bare', '-q', '-b', 'main']);

  mkdirSync(bank, { recursive: true });
  git(bank, ['init', '-q', '-b', 'main']);
  git(bank, ['config', 'user.name', 'eval']);
  git(bank, ['config', 'user.email', 'eval@example.invalid']);
  git(bank, ['remote', 'add', 'origin', bareRepo]);
  git(bank, ['commit', '-q', '--allow-empty', '-m', 'init']);
  git(bank, ['push', '-q', '-u', 'origin', 'main']);

  mkdirSync(configDir, { recursive: true });
  const skillsRoot = join(configDir, 'skills');
  if (skills.length > 0 || symlinkSkillsFrom) {
    mkdirSync(skillsRoot, { recursive: true });
  }

  const excluded = new Set(excludeSkills);
  for (const s of skills) {
    if (!s?.name || !s?.dir) continue;
    excluded.add(s.name);
    cpSync(s.dir, join(skillsRoot, s.name), { recursive: true });
  }

  if (symlinkSkillsFrom && existsSync(symlinkSkillsFrom)) {
    for (const entry of readdirSync(symlinkSkillsFrom, { withFileTypes: true })) {
      if (excluded.has(entry.name)) continue;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const target = join(symlinkSkillsFrom, entry.name);
      const dest = join(skillsRoot, entry.name);
      if (!existsSync(dest)) symlinkSync(target, dest);
    }
  }

  return {
    root,
    bareRepo,
    bank,
    configDir,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
