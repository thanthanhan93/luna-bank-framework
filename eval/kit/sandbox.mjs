// Per-sample isolated bank, git remote, CLAUDE_CONFIG_DIR, and env allowlist. Used by: eval/methods/probe/probe.mjs, eval/methods/trigger/trigger.mjs, eval/suites/.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';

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

/**
 * @param {object} [opts]
 * @param {NodeJS.ProcessEnv} [opts.baseEnv]
 * @param {string} [opts.settingsPath]
 * @param {string} [opts.configDir]
 * @param {string} [opts.bankDir]
 * @param {Record<string, string | undefined>} [opts.extra]
 */
export function envAllowlist({
  baseEnv = process.env,
  settingsPath = join(homedir(), '.claude', 'settings.json'),
  configDir,
  bankDir,
  extra = {},
} = {}) {
  const out = {};
  for (const key of ALLOWED_ENV_KEYS) {
    if (baseEnv[key] !== undefined) out[key] = String(baseEnv[key]);
  }
  const anthropic = settingsPath ? readSettingsEnv(settingsPath) : {};
  for (const [k, v] of Object.entries(anthropic)) {
    out[k] = v;
  }
  for (const [k, v] of Object.entries(baseEnv)) {
    if ((k.startsWith('ANTHROPIC_') || k.startsWith('FAKE_CLAUDE_')) && v !== undefined) out[k] = String(v);
  }
  const agentTimeoutMs = cfg('curate.agent_timeout_ms', baseEnv);
  out.CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS = String(agentTimeoutMs / 10);
  out.API_TIMEOUT_MS = String(agentTimeoutMs / 6);
  if (baseEnv.NINEROUTER_URL) {
    out.ANTHROPIC_BASE_URL = baseEnv.NINEROUTER_URL;
    out.ANTHROPIC_DEFAULT_HAIKU_MODEL = cfg('external.router_haiku_model', baseEnv);
    out.ANTHROPIC_DEFAULT_SONNET_MODEL = cfg('external.router_sonnet_model', baseEnv);
    out.ANTHROPIC_DEFAULT_OPUS_MODEL = cfg('external.router_opus_model', baseEnv);
  }
  if (baseEnv.NINEROUTER_KEY) out.ANTHROPIC_API_KEY = baseEnv.NINEROUTER_KEY;
  if (configDir !== undefined) out.CLAUDE_CONFIG_DIR = configDir;
  if (bankDir !== undefined) out.MEMORY_BANK = bankDir;
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) out[k] = v;
    else delete out[k];
  }
  return out;
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000 }).trim();
}

function sleepSync(ms) {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function cleanupRoot(root, {
  maxRetries = 4,
  backoffMs = 50,
  rm = rmSync,
  rename = renameSync,
  sleep = sleepSync,
} = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      rm(root, { recursive: true, force: true });
      return;
    } catch {
      if (attempt < maxRetries) sleep(backoffMs * (attempt + 1));
    }
  }
  try {
    rename(root, `${root}.stale-${Date.now()}`);
  } catch {
  }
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
    cleanup(opts) {
      cleanupRoot(root, opts);
    },
  };
}
