import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSandbox, envAllowlist } from './sandbox.mjs';

test('envAllowlist strips ORCA_* and keeps allowlisted keys plus ANTHROPIC_* from settings.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-env-test-'));
  try {
    const settingsPath = join(dir, 'settings.json');
    writeFileSync(settingsPath, JSON.stringify({
      env: {
        ANTHROPIC_BASE_URL: 'http://localhost:20128/v1',
        ANTHROPIC_AUTH_TOKEN: 'sk-test-token',
        OTHER_KEY: 'ignored',
      },
    }));

    const env = envAllowlist({
      baseEnv: {
        PATH: '/usr/bin',
        HOME: '/tmp/home',
        TMPDIR: '/tmp',
        ORCA_TASK_ID: 'task_secret',
        ORCA_DISPATCH_ID: 'ctx_secret',
        UNRELATED_SECRET: 'nope',
      },
      settingsPath,
      configDir: '/tmp/cfg',
      bankDir: '/tmp/bank',
    });

    assert.equal(env.PATH, '/usr/bin');
    assert.equal(env.HOME, '/tmp/home');
    assert.equal(env.TMPDIR, '/tmp');
    assert.equal(env.CLAUDE_CONFIG_DIR, '/tmp/cfg');
    assert.equal(env.MEMORY_BANK, '/tmp/bank');
    assert.equal(env.ANTHROPIC_BASE_URL, 'http://localhost:20128/v1');
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'sk-test-token');
    assert.equal(env.ORCA_TASK_ID, undefined);
    assert.equal(env.ORCA_DISPATCH_ID, undefined);
    assert.equal(env.UNRELATED_SECRET, undefined);
    assert.equal(env.OTHER_KEY, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createSandbox builds git bank with bare origin remote and isolated configDir', () => {
  const srcSkills = mkdtempSync(join(tmpdir(), 'eval-skills-src-'));
  const targetSkill = join(srcSkills, 'my-skill');
  const otherSkill = join(srcSkills, 'other-skill');
  mkdirSync(targetSkill, { recursive: true });
  mkdirSync(otherSkill, { recursive: true });
  writeFileSync(join(targetSkill, 'SKILL.md'), '---\nname: my-skill\n---\n');
  writeFileSync(join(otherSkill, 'SKILL.md'), '---\nname: other-skill\n---\n');

  const sb = createSandbox({
    skills: [{ name: 'my-skill', dir: targetSkill }],
    symlinkSkillsFrom: srcSkills,
  });

  try {
    assert.equal(existsSync(join(sb.bank, '.git')), true);
    assert.equal(existsSync(join(sb.bareRepo, 'HEAD')), true);
    assert.equal(existsSync(join(sb.configDir, 'skills', 'my-skill', 'SKILL.md')), true);
    assert.equal(existsSync(join(sb.configDir, 'skills', 'other-skill', 'SKILL.md')), true);
  } finally {
    sb.cleanup();
    rmSync(srcSkills, { recursive: true, force: true });
  }
});
