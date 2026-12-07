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
    assert.ok(env.CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS);
    assert.ok(env.API_TIMEOUT_MS);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('envAllowlist maps NINEROUTER_* and preserves FAKE_CLAUDE_* and extra overrides', () => {
  const env = envAllowlist({
    baseEnv: {
      PATH: '/usr/bin',
      HOME: '/tmp/home',
      NINEROUTER_URL: 'http://router:4000',
      NINEROUTER_KEY: 'nr-key',
      FAKE_CLAUDE_SPEC: '/tmp/spec.json',
      ANTHROPIC_CUSTOM_HEADERS: 'x-test: 1',
    },
    settingsPath: '/nonexistent/settings.json',
    extra: { BANK_BG: '1', FAKE_CLAUDE_SPEC: undefined },
  });
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://router:4000');
  assert.equal(env.ANTHROPIC_API_KEY, 'nr-key');
  assert.equal(env.ANTHROPIC_CUSTOM_HEADERS, 'x-test: 1');
  assert.ok(env.ANTHROPIC_DEFAULT_HAIKU_MODEL);
  assert.equal(env.BANK_BG, '1');
  assert.equal('FAKE_CLAUDE_SPEC' in env, false);
});

test('envAllowlist: explicit baseEnv ANTHROPIC_* and FAKE_CLAUDE_* override settings.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-env-override-'));
  try {
    const settingsPath = join(dir, 'settings.json');
    writeFileSync(settingsPath, JSON.stringify({
      env: {
        ANTHROPIC_BASE_URL: 'http://settings:1',
        ANTHROPIC_API_KEY: 'settings-key',
      },
    }));

    const env = envAllowlist({
      baseEnv: {
        PATH: '/usr/bin',
        HOME: '/tmp/home',
        ANTHROPIC_BASE_URL: 'http://explicit:2',
        FAKE_CLAUDE_SPEC: '/tmp/spec.json',
      },
      settingsPath,
    });

    assert.equal(env.ANTHROPIC_BASE_URL, 'http://explicit:2');
    assert.equal(env.ANTHROPIC_API_KEY, 'settings-key');
    assert.equal(env.FAKE_CLAUDE_SPEC, '/tmp/spec.json');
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

test('cleanup retries on transient ENOTEMPTY when a file appears mid-delete and succeeds', () => {
  const sb = createSandbox({ prefix: 'eval-cleanup-retry-' });
  let attempts = 0;
  sb.cleanup({
    sleep: () => {},
    rm: (dir, opts) => {
      attempts += 1;
      if (attempts === 1) {
        writeFileSync(join(dir, 'late-file.txt'), 'still writing\n');
        const err = new Error('ENOTEMPTY: directory not empty');
        /** @type {any} */ (err).code = 'ENOTEMPTY';
        throw err;
      }
      rmSync(dir, opts);
    },
  });

  assert.equal(attempts, 2);
  assert.equal(existsSync(sb.root), false);
});

test('cleanup does not throw on persistent failure and renames dir aside', () => {
  const sb = createSandbox({ prefix: 'eval-cleanup-persist-' });
  const originalRoot = sb.root;
  let renamedTo = null;
  try {
    assert.doesNotThrow(() => {
      sb.cleanup({
        maxRetries: 2,
        sleep: () => {},
        rm: () => {
          const err = new Error('ENOTEMPTY: directory not empty');
          /** @type {any} */ (err).code = 'ENOTEMPTY';
          throw err;
        },
        rename: (from, to) => {
          renamedTo = to;
          // Use real renameSync via fs? Test just verifies rename fallback is invoked and doesn't throw.
          assert.equal(from, originalRoot);
        },
      });
    });
    assert.ok(renamedTo && renamedTo.startsWith(`${originalRoot}.stale-`));
  } finally {
    rmSync(originalRoot, { recursive: true, force: true });
  }
});
