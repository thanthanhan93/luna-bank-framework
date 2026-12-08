import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { tmp, run, mk, BASE, SCRIPT, claudeEnv, seedPinnedPstack, ROOT_DIR } from './setup-helpers.mjs';
import { stagePluginSource } from './setup-plugin.mjs';

/** @param {string} [root] */
function seedFixtureRepo(root = tmp()) {
  mkdirSync(join(root, '.claude-plugin'), { recursive: true });
  mkdirSync(join(root, 'hooks'), { recursive: true });
  mkdirSync(join(root, 'prompts', 'commands', 'curate'), { recursive: true });
  mkdirSync(join(root, 'prompts', 'agents'), { recursive: true });
  mkdirSync(join(root, '.worktrees', 'feat-a', 'hooks'), { recursive: true });
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(join(root, '.claude-plugin', 'marketplace.json'), JSON.stringify({
    name: 'luna-bank',
    plugins: [{ name: 'luna-bank', source: './' }],
  }, null, 2));
  writeFileSync(join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({
    name: 'luna-bank',
    commands: './prompts/commands/',
    agents: ['./prompts/agents/implementer.md'],
  }, null, 2));
  writeFileSync(join(root, 'hooks', 'hooks.json'), '{"hooks":[]}\n');
  writeFileSync(join(root, 'prompts', 'commands', 'curate', 'SKILL.md'), '# curate\n');
  writeFileSync(join(root, 'prompts', 'agents', 'implementer.md'), '# implementer\n');
  writeFileSync(join(root, '.worktrees', 'feat-a', 'hooks', 'hooks.json'), '{"stale":true}\n');
  writeFileSync(join(root, '.worktrees', 'feat-a', 'extra.txt'), 'worktree-file\n');
  writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  return root;
}

/** @param {string} home @param {string} activeVer @param {string[]} versions */
function seedLunaCache(home, activeVer, versions) {
  const cacheRoot = join(home, '.claude', 'plugins', 'cache', 'luna-bank', 'luna-bank');
  for (const v of versions) {
    mkdirSync(join(cacheRoot, v, 'hooks'), { recursive: true });
    writeFileSync(join(cacheRoot, v, 'hooks', 'hooks.json'), '{}');
  }
  const instFile = join(home, '.claude', 'plugins', 'installed_plugins.json');
  const existing = existsSync(instFile) ? JSON.parse(readFileSync(instFile, 'utf8')) : { version: 2, plugins: {} };
  if (activeVer) {
    existing.plugins['luna-bank@luna-bank'] = [{
      scope: 'user',
      version: activeVer,
      installPath: join(cacheRoot, activeVer),
    }];
  }
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
  writeFileSync(instFile, JSON.stringify(existing, null, 2));
  return cacheRoot;
}

/** @param {string} home @param {string} path */
function seedLunaMarketplace(home, path) {
  const mktFile = join(home, '.claude', 'plugins', 'known_marketplaces.json');
  const existing = existsSync(mktFile) ? JSON.parse(readFileSync(mktFile, 'utf8')) : {};
  existing['luna-bank'] = {
    source: { source: 'directory', path },
    installLocation: path,
  };
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
  writeFileSync(mktFile, JSON.stringify(existing, null, 2));
}

test('plugin setup stages clean plugin source without .worktrees and registers it', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  seedPinnedPstack(home);
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  const r = run(claudeEnv(home, { log }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, new RegExp(`plugin marketplace add ${stageDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.doesNotMatch(calls, new RegExp(`plugin marketplace add ${ROOT_DIR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  assert.ok(existsSync(join(stageDir, '.claude-plugin', 'marketplace.json')));
  assert.ok(existsSync(join(stageDir, '.claude-plugin', 'plugin.json')));
  assert.ok(existsSync(join(stageDir, 'hooks', 'hooks.json')));
  assert.ok(existsSync(join(stageDir, 'prompts', 'agents', 'implementer.md')));
  assert.ok(existsSync(join(stageDir, 'prompts', 'commands', 'curate', 'SKILL.md')));
  assert.equal(existsSync(join(stageDir, '.worktrees')), false);
  assert.equal(existsSync(join(stageDir, '.git')), false);
  const manifest = JSON.parse(readFileSync(join(stageDir, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.match(String(manifest.version || ''), /^[0-9a-f]{12}$/);
});

test('plugin setup migrates marketplace pointing to repo root to staged plugin source', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  seedPinnedPstack(home);
  seedLunaMarketplace(home, ROOT_DIR);
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  const r = run(claudeEnv(home, { log, list: 'luna-bank' }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(log, 'utf8');
  const iRem = calls.indexOf('plugin marketplace remove luna-bank');
  const iAdd = calls.indexOf(`plugin marketplace add ${stageDir}`);
  const iInst = calls.indexOf('plugin install luna-bank@luna-bank');
  assert.ok(iRem >= 0 && iRem < iAdd && iAdd < iInst, calls);
  assert.doesNotMatch(calls, /plugin marketplace update luna-bank/);
});

test('plugin setup updates in place when marketplace already points to staged plugin source', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  seedPinnedPstack(home);
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  seedLunaMarketplace(home, stageDir);
  const r = run(claudeEnv(home, { log, list: 'luna-bank' }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /plugin marketplace update luna-bank/);
  assert.match(calls, /plugin update luna-bank@luna-bank/);
  assert.doesNotMatch(calls, /marketplace remove|marketplace add/);
});

test('plugin setup prunes old luna-bank cache versions while keeping active version and other plugins', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  const pstackCache = seedPinnedPstack(home);
  const cacheRoot = seedLunaCache(home, 'v-active', ['v-active', 'v-old-1', 'v-old-2']);
  const r = run(claudeEnv(home, { log, list: 'luna-bank' }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(join(cacheRoot, 'v-active')), true);
  assert.equal(existsSync(join(cacheRoot, 'v-old-1')), false);
  assert.equal(existsSync(join(cacheRoot, 'v-old-2')), false);
  assert.equal(existsSync(pstackCache), true);
});

test('plugin setup does not prune when active version is unknown or absent from cache', () => {
  const home1 = tmp(), log1 = join(tmp(), 'l1.txt');
  seedPinnedPstack(home1);
  const cache1 = seedLunaCache(home1, '', ['v-old-1', 'v-old-2']);
  const r1 = run(claudeEnv(home1, { log: log1, list: 'luna-bank' }), 'setup');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.equal(existsSync(join(cache1, 'v-old-1')), true);
  assert.equal(existsSync(join(cache1, 'v-old-2')), true);

  const home2 = tmp(), log2 = join(tmp(), 'l2.txt');
  seedPinnedPstack(home2);
  const cache2 = seedLunaCache(home2, 'v-missing', ['v-old-1']);
  const r2 = run(claudeEnv(home2, { log: log2, list: 'luna-bank' }), 'setup');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(existsSync(join(cache2, 'v-old-1')), true);
});

test('plugin setup --dry leaves staging dir and old cache versions untouched', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  seedPinnedPstack(home);
  const cacheRoot = seedLunaCache(home, 'v-active', ['v-active', 'v-old-1']);
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  const r = run(claudeEnv(home, { log, list: 'luna-bank' }), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(stageDir), false);
  assert.equal(existsSync(join(cacheRoot, 'v-old-1')), true);
  assert.equal(existsSync(join(cacheRoot, 'v-active')), true);
  assert.match(r.stdout, /would remove .*v-old-1/);
});

test('stagePluginSource excludes real .worktrees/.git and updates version only on plugin input changes', () => {
  const repo = seedFixtureRepo();
  const stageDir = join(tmp(), 'plugin-source');
  const v1 = stagePluginSource(repo, stageDir);
  assert.match(v1, /^[0-9a-f]{12}$/);
  assert.equal(existsSync(join(stageDir, '.worktrees')), false);
  assert.equal(existsSync(join(stageDir, '.git')), false);
  assert.equal(existsSync(join(stageDir, 'prompts', 'agents', 'implementer.md')), true);
  assert.equal(JSON.parse(readFileSync(join(stageDir, '.claude-plugin', 'plugin.json'), 'utf8')).version, v1);

  writeFileSync(join(repo, '.worktrees', 'feat-a', 'extra.txt'), 'changed-worktree-content\n');
  const v2 = stagePluginSource(repo, stageDir);
  assert.equal(v2, v1);

  writeFileSync(join(repo, 'hooks', 'hooks.json'), '{"hooks":["changed"]}\n');
  const v3 = stagePluginSource(repo, stageDir);
  assert.notEqual(v3, v1);
  assert.equal(JSON.parse(readFileSync(join(stageDir, '.claude-plugin', 'plugin.json'), 'utf8')).version, v3);
});

test('stagePluginSource fails loudly when required plugin directories or manifest inputs are missing', () => {
  const repoMissingDir = seedFixtureRepo();
  rmSync(join(repoMissingDir, 'prompts', 'agents'), { recursive: true, force: true });
  const stageDir1 = join(tmp(), 'plugin-source');
  assert.throws(() => stagePluginSource(repoMissingDir, stageDir1), /prompts\/agents/);
  assert.equal(existsSync(stageDir1), false);

  const repoMissingAgent = seedFixtureRepo();
  rmSync(join(repoMissingAgent, 'prompts', 'agents', 'implementer.md'));
  const stageDir2 = join(tmp(), 'plugin-source');
  stagePluginSource(seedFixtureRepo(), stageDir2);
  assert.throws(() => stagePluginSource(repoMissingAgent, stageDir2), /implementer\.md/);
  assert.equal(existsSync(join(stageDir2, '.claude-plugin', 'plugin.json')), true);
});

test('concurrent stagePluginSource calls serialize without race errors', async () => {
  const repo = seedFixtureRepo();
  const stageDir = join(tmp(), 'plugin-source');
  const modUrl = new URL('./setup-plugin.mjs', import.meta.url).href;
  const workerCode = `
    import { stagePluginSource } from ${JSON.stringify(modUrl)};
    for (let i = 0; i < 10; i++) stagePluginSource(${JSON.stringify(repo)}, ${JSON.stringify(stageDir)});
  `;
  const results = await Promise.all(Array.from({ length: 6 }, () => new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', workerCode]);
    let stderr = '';
    if (child.stderr) child.stderr.on('data', d => { stderr += String(d); });
    child.on('close', code => resolve({ code, stderr }));
  })));
  for (const r of results) assert.equal(r.code, 0, r.stderr);
  assert.equal(existsSync(join(stageDir, '.claude-plugin', 'plugin.json')), true);
  assert.equal(existsSync(join(stageDir, '.worktrees')), false);
});

test('concurrent bank setup runs serialize plugin stage, claude update, and cache prune', async () => {
  const home = tmp(), binDir = join(tmp(), 'bin'), inflight = join(tmp(), 'inflight');
  mkdirSync(binDir, { recursive: true });
  seedPinnedPstack(home);
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  seedLunaMarketplace(home, stageDir);
  const cacheRoot = seedLunaCache(home, 'v-active', ['v-active', 'v-old-1']);
  const claudeBin = join(binDir, 'claude');
  writeFileSync(claudeBin, [
    '#!/bin/sh',
    'if [ "$1 $2" = "plugin list" ]; then echo "luna-bank@luna-bank"; exit 0; fi',
    'if [ "$1 $2" = "plugin update" ]; then',
    `  mkdir "${inflight}" 2>/dev/null || { echo "concurrent-plugin-update" >&2; exit 1; }`,
    `  [ -f "${stageDir}/.claude-plugin/plugin.json" ] || { rmdir "${inflight}"; echo "missing-stage" >&2; exit 1; }`,
    '  sleep 0.1',
    `  rmdir "${inflight}"`,
    'fi',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(claudeBin, 0o755);
  const env = mk(home, {}, `${binDir}:${BASE}`);

  const runs = await Promise.all([0, 1, 2, 3].map(() => new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'setup'], { env });
    let out = '';
    if (child.stdout) child.stdout.on('data', d => { out += String(d); });
    if (child.stderr) child.stderr.on('data', d => { out += String(d); });
    child.on('close', code => resolve({ code, out }));
  })));
  for (const r of runs) assert.equal(r.code, 0, r.out);
  assert.equal(existsSync(join(cacheRoot, 'v-active')), true);
  assert.equal(existsSync(join(cacheRoot, 'v-old-1')), false);
});

test('stagePluginSource waits past BANK_LOCK_WAIT_MS using setup lock wait timeout', async () => {
  const repo = seedFixtureRepo();
  const stageRoot = tmp();
  const stageDir = join(stageRoot, 'plugin-source');
  const lockModUrl = new URL('../../infra/lock.mjs', import.meta.url).href;
  const modUrl = new URL('./setup-plugin.mjs', import.meta.url).href;
  /** @param {Record<string, string>} extraEnv */
  const runStage = (extraEnv) => new Promise((resolve) => {
    const code = `import { stagePluginSource } from ${JSON.stringify(modUrl)}; stagePluginSource(${JSON.stringify(repo)}, ${JSON.stringify(stageDir)});`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...extraEnv } });
    let stderr = '';
    child.stderr.on('data', d => { stderr += String(d); });
    child.on('close', code => resolve({ code, stderr }));
  });
  /** @param {number | null} releaseAfterMs */
  const startHolder = (releaseAfterMs) => new Promise((resolve, reject) => {
    const code = `
      import { takeLock, lockToken, releaseLock } from ${JSON.stringify(lockModUrl)};
      const dir = ${JSON.stringify(stageRoot)};
      if (!takeLock(dir, Date.now(), process.pid, 60000)) process.exit(2);
      const token = lockToken(dir);
      process.stdout.write('LOCKED\\n');
      const done = () => { releaseLock(dir, token); process.exit(0); };
      if (${JSON.stringify(releaseAfterMs)} === null) {
        process.stdin.resume();
        process.stdin.on('end', done);
      } else {
        setTimeout(done, ${JSON.stringify(releaseAfterMs)});
      }
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stderr.on('data', d => { err += String(d); });
    child.stdout.on('data', d => {
      out += String(d);
      if (out.includes('LOCKED\n')) {
        const exited = new Promise(res => child.on('close', res));
        resolve({ release: () => { child.stdin.end(); return exited; }, exited });
      }
    });
    child.on('close', code => {
      if (!out.includes('LOCKED\n')) reject(new Error(`lock holder exited ${code}: ${err}`));
    });
  });

  const holder = await startHolder(250);
  const okRes = await runStage({ BANK_LOCK_WAIT_MS: '50' });
  await holder.exited;
  assert.equal(okRes.code, 0, okRes.stderr);
  assert.equal(existsSync(join(stageDir, '.claude-plugin', 'plugin.json')), true);

  const blocker = await startHolder(null);
  try {
    const failRes = await runStage({ BANK_SETUP_LOCK_WAIT_MS: '50' });
    assert.notEqual(failRes.code, 0, failRes.stderr);
    assert.match(failRes.stderr, /plugin setup: lock held by another writer/);
  } finally {
    await blocker.release();
  }
});
