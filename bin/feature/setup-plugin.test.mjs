import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, run, claudeEnv, seedPinnedPstack, ROOT_DIR } from './setup-helpers.mjs';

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
