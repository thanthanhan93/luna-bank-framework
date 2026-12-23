import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, lstatSync, chmodSync, symlinkSync, readlinkSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readActions } from '../../entity/action-ledger.mjs';
import { tmp, bin, BASE, run, cleanPath, claudeEnv, graphifyBin, seedPinnedPstack, seedMarketplace, gitRepoWithHook, ROOT_DIR, PSTACK_PIN } from './setup-helpers.mjs';

test('pstack bank playbook linked for every project and orca.md is not linked, rerun ok', () => {
  const home = tmp(); seedPinnedPstack(home);
  const env = claudeEnv(home);
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const src = join(ROOT_DIR, 'prompts', 'pstack', 'bank.md');
  const dst = join(home, '.agents/playbooks', 'bank.md');
  assert.ok(lstatSync(dst).isSymbolicLink());
  assert.equal(realpathSync(dst), realpathSync(src));
  assert.equal(existsSync(join(home, '.agents/playbooks', 'orca.md')), false);
  const claudeSheet = join(home, '.claude/pstack-models.md');
  assert.ok(lstatSync(claudeSheet).isFile());
  const rulesSheet = join(home, '.claude/rules/pstack-models.md');
  assert.ok(lstatSync(rulesSheet).isSymbolicLink());
  assert.equal(readlinkSync(rulesSheet), '../pstack-models.md');
  assert.equal(realpathSync(rulesSheet), realpathSync(claudeSheet));
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /^(created|updated) .*pstack/m);
  assert.match(r2.stdout, /^ok ~\/\.claude\/rules\/pstack-models\.md -> \.\.\/pstack-models\.md$/m);
});

test('pstack model sheets: claude rules link points at the claude sheet, opencode and agy get none, --dry creates nothing', () => {
  const home = tmp(); seedPinnedPstack(home);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  const env = claudeEnv(home);
  const claudeSheet = join(home, '.claude/pstack-models.md');
  const rulesSheet = join(home, '.claude/rules/pstack-models.md');

  const dry = run(env, 'setup', '--dry'); assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would create ~\/\.claude\/rules\/pstack-models\.md -> \.\.\/pstack-models\.md$/m);
  assert.equal(existsSync(rulesSheet), false);
  assert.equal(existsSync(claudeSheet), false);

  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(rulesSheet).isSymbolicLink());
  assert.equal(readlinkSync(rulesSheet), '../pstack-models.md');
  assert.match(readFileSync(claudeSheet, 'utf8'), /feature, refactoring: sonnet\n/);
  assert.equal(realpathSync(rulesSheet), realpathSync(claudeSheet));
  assert.equal(existsSync(join(home, '.config/opencode/rules/pstack-models.md')), false);
  assert.equal(existsSync(join(home, '.gemini/config/rules/pstack-models.md')), false);

  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.doesNotMatch(r2.stdout, /^(created|updated) /m);
});

test('pstack model sheets: a foreign claude rules file or symlink is conflict, content and target preserved, exits 1', () => {
  const home = tmp(); seedPinnedPstack(home);
  const rulesSheet = join(home, '.claude/rules/pstack-models.md');
  mkdirSync(dirname(rulesSheet), { recursive: true });
  writeFileSync(rulesSheet, 'my personal rule\n');
  const env = claudeEnv(home);
  const r = run(env, 'setup'); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.claude\/rules\/pstack-models\.md -> \.\.\/pstack-models\.md$/m);
  assert.ok(lstatSync(rulesSheet).isFile());
  assert.equal(readFileSync(rulesSheet, 'utf8'), 'my personal rule\n');
  assert.ok(lstatSync(join(home, '.claude/pstack-models.md')).isFile());

  unlinkSync(rulesSheet);
  symlinkSync('/nonexistent/target', rulesSheet);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^conflict ~\/\.claude\/rules\/pstack-models\.md -> \.\.\/pstack-models\.md$/m);
  assert.ok(lstatSync(rulesSheet).isSymbolicLink());
  assert.equal(readlinkSync(rulesSheet), '/nonexistent/target');
});

test('pstack model sheets: symlinked claude rules folder stores a relative target that reads the sheet beside the real rules folder', () => {
  const home = tmp();
  const prof = join(home, 'prof', '.claude'), canonical = join(home, 'canonical', '.claude');
  mkdirSync(join(canonical, 'rules'), { recursive: true });
  mkdirSync(prof, { recursive: true });
  const canonicalSheet = join(canonical, 'pstack-models.md');
  writeFileSync(canonicalSheet, 'sheet beside the real rules folder\n');
  symlinkSync(join(canonical, 'rules'), join(prof, 'rules'));
  seedPinnedPstack(home, PSTACK_PIN, undefined, prof);
  const env = claudeEnv(home, { extra: { CLAUDE_CONFIG_DIR: prof } });
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const rulesSheet = join(prof, 'rules/pstack-models.md');
  assert.ok(lstatSync(rulesSheet).isSymbolicLink());
  assert.equal(readlinkSync(rulesSheet), '../pstack-models.md');
  assert.equal(realpathSync(rulesSheet), realpathSync(canonicalSheet));
  assert.equal(readFileSync(rulesSheet, 'utf8'), 'sheet beside the real rules folder\n');
  assert.match(readFileSync(join(prof, 'pstack-models.md'), 'utf8'), /feature, refactoring: sonnet\n/);
});

test('pstack model sheets: custom non-Orca CLAUDE_CONFIG_DIR writes only its own sheet and leaves ~/.claude/pstack-models.md untouched', () => {
  const home = tmp(), cfgDir = join(home, 'custom');
  seedPinnedPstack(home, PSTACK_PIN, undefined, cfgDir);
  const privateSheet = join(home, '.claude/pstack-models.md');
  mkdirSync(dirname(privateSheet), { recursive: true });
  writeFileSync(privateSheet, 'my private custom sheet\n');
  const env = claudeEnv(home, { extra: { CLAUDE_CONFIG_DIR: cfgDir } });
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(privateSheet, 'utf8'), 'my private custom sheet\n');
  assert.match(readFileSync(join(cfgDir, 'pstack-models.md'), 'utf8'), /feature, refactoring: sonnet\n/);
  assert.match(r.stdout, /^created .*custom\/pstack-models\.md$/m);
  assert.doesNotMatch(r.stdout, /~\/\.claude\/pstack-models\.md$/m);
});

test('pstack model sheets: custom non-Orca CLAUDE_CONFIG_DIR with an Orca profile home and no canonical sheet skips the profile link', () => {
  const home = tmp(), cfgDir = join(home, 'custom');
  seedPinnedPstack(home, PSTACK_PIN, undefined, cfgDir);
  const profileHome = join(home, 'Library/Application Support/orca/claude-profiles/p1/home');
  mkdirSync(profileHome, { recursive: true });
  const env = claudeEnv(home, { extra: { CLAUDE_CONFIG_DIR: cfgDir } });
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(join(profileHome, 'pstack-models.md')), { code: 'ENOENT' });
  assert.match(r.stdout, /^skipped .*claude-profiles\/p1\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.equal(existsSync(join(home, '.claude/pstack-models.md')), false);
  assert.match(readFileSync(join(cfgDir, 'pstack-models.md'), 'utf8'), /feature, refactoring: sonnet\n/);
});

test('pstack playbook conflict leaves foreign file untouched and exits 1', () => {
  const home = tmp(); seedPinnedPstack(home);
  const dst = join(home, '.agents/playbooks/bank.md');
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, 'foreign playbook');
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.agents\/playbooks\/bank\.md -> <repo>\/prompts\/pstack\/bank\.md/m);
  assert.equal(readFileSync(dst, 'utf8'), 'foreign playbook');
});

test('pstack model sheets: created for claude, opencode, agy when present, rerun prints no created/updated', () => {
  const home = tmp(); seedPinnedPstack(home);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  const env = claudeEnv(home);
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const claude = join(home, '.claude/pstack-models.md');
  const oc = join(home, '.config/opencode/pstack-models.md');
  const agy = join(home, '.gemini/config/pstack-models.md');
  for (const p of [claude, oc, agy]) assert.ok(lstatSync(p).isFile(), p);
  assert.match(readFileSync(claude, 'utf8'), /feature, refactoring: sonnet\n/);
  assert.match(readFileSync(oc, 'utf8'), /for OpenCode 2/);
  assert.match(readFileSync(agy, 'utf8'), /for Antigravity \(`agy`\)/);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /^(created|updated) /m);
});

test('pstack model sheets: changed sheet rewritten as updated, symlink is conflict', () => {
  const home = tmp(); seedPinnedPstack(home);
  const env = claudeEnv(home);
  assert.equal(run(env, 'setup').status, 0);
  const claude = join(home, '.claude/pstack-models.md');
  const expected = readFileSync(claude, 'utf8');
  writeFileSync(claude, 'stale content\n');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^updated ~\/\.claude\/pstack-models\.md$/m);
  assert.equal(readFileSync(claude, 'utf8'), expected);

  mkdirSync(join(home, '.gemini/config'), { recursive: true });
  const agy = join(home, '.gemini/config/pstack-models.md');
  symlinkSync('/nonexistent/target', agy);
  const rc = run(env, 'setup'); assert.equal(rc.status, 1, rc.stdout + rc.stderr);
  assert.match(rc.stdout, /^conflict ~\/\.gemini\/config\/pstack-models\.md$/m);
  assert.equal(readlinkSync(agy), '/nonexistent/target');
});

test('pstack model sheets: opencode.json preserves keys and adds instructions once; unparsable -> conflict; --dry writes nothing', () => {
  const home = tmp(); seedPinnedPstack(home);
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json'), ocSheet = join(ocDir, 'pstack-models.md');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ model: 'custom', mcp: { a: 1 } }, null, 2) + '\n');
  const env = claudeEnv(home);

  const dry = run(env, 'setup', '--dry'); assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would create ~\/\.claude\/pstack-models\.md$/m);
  assert.match(dry.stdout, /^would update ~\/\.config\/opencode\/opencode\.json$/m);
  assert.equal(existsSync(ocSheet), false);
  assert.equal(existsSync(join(home, '.gemini/config')), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')), { model: 'custom', mcp: { a: 1 } });

  const r1 = run(env, 'setup'); assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.match(r1.stdout, /^updated ~\/\.config\/opencode\/opencode\.json$/m);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')), {
    model: 'custom',
    mcp: { a: 1 },
    instructions: [ocSheet],
    plugins: [`github:michael-denyer/pstack-claude#v${PSTACK_PIN}`],
  });

  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^ok ~\/\.config\/opencode\/opencode\.json$/m);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).instructions, [ocSheet]);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, [`github:michael-denyer/pstack-claude#v${PSTACK_PIN}`]);

  writeFileSync(ocJson, '{not json');
  const r3 = run(env, 'setup'); assert.equal(r3.status, 1, r3.stdout + r3.stderr);
  assert.match(r3.stdout, /^conflict ~\/\.config\/opencode\/opencode\.json$/m);
  assert.equal(readFileSync(ocJson, 'utf8'), '{not json');
});

test('pstack model sheets: symlinked opencode.json is a conflict and its target stays unchanged', () => {
  const home = tmp(); seedPinnedPstack(home);
  const ocDir = join(home, '.config/opencode'), real = join(tmp(), 'real.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(real, '{"model":"x"}\n');
  symlinkSync(real, join(ocDir, 'opencode.json'));
  const r = run(claudeEnv(home), 'setup'); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.config\/opencode\/opencode\.json$/m);
  assert.equal(readFileSync(real, 'utf8'), '{"model":"x"}\n');
});

test('pstack model sheets: Orca profile homes link to the canonical sheet, relink generated sheets, create missing, conflict on hand-edited', () => {
  const home = tmp(); seedPinnedPstack(home);
  const profiles = join(home, 'Library/Application Support/orca/claude-profiles');
  const canonical = join(home, '.claude/pstack-models.md');
  const oldHome = join(profiles, 'p-old/home'), editedHome = join(profiles, 'p-edited/home'), freshHome = join(profiles, 'p-fresh/home');
  for (const h of [oldHome, editedHome, freshHome]) mkdirSync(h, { recursive: true });
  writeFileSync(join(oldHome, 'pstack-models.md'), 'stale sheet\nGenerated by bank setup from prompts/pstack/models.md; edit that file, not this one.\n');
  const edited = 'hand edited sheet\n';
  writeFileSync(join(editedHome, 'pstack-models.md'), edited);
  const env = claudeEnv(home);

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 1, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would relink .*claude-profiles\/p-old\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.match(dry.stdout, /^would create .*claude-profiles\/p-fresh\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.match(dry.stdout, /^conflict .*claude-profiles\/p-edited\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.equal(existsSync(canonical), false);
  assert.ok(lstatSync(join(oldHome, 'pstack-models.md')).isFile());
  assert.equal(existsSync(join(freshHome, 'pstack-models.md')), false);
  assert.equal(readFileSync(join(editedHome, 'pstack-models.md'), 'utf8'), edited);

  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^relinked .*p-old\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.match(r.stdout, /^created .*p-fresh\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.match(r.stdout, /^conflict .*p-edited\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  const canonicalContent = readFileSync(canonical, 'utf8');
  assert.match(canonicalContent, /^orca seats: antigravity$/m);
  for (const h of [oldHome, freshHome]) {
    const link = join(h, 'pstack-models.md');
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(readlinkSync(link), canonical);
    assert.equal(readFileSync(link, 'utf8'), canonicalContent);
  }
  assert.ok(lstatSync(join(editedHome, 'pstack-models.md')).isFile());
  assert.equal(readFileSync(join(editedHome, 'pstack-models.md'), 'utf8'), edited);

  const r2 = run(env, 'setup');
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^ok .*p-old\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.match(r2.stdout, /^ok .*p-fresh\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
  assert.match(r2.stdout, /^conflict .*p-edited\/home\/pstack-models\.md -> ~\/\.claude\/pstack-models\.md$/m);
});

test('Orca profile settings.json: only extraKnownMarketplaces pstack-claude source.ref moves to v<PIN>, every other byte kept', () => {
  const home = tmp(); seedPinnedPstack(home);
  const profileHome = join(home, 'Library/Application Support/orca/claude-profiles/p1/home');
  mkdirSync(profileHome, { recursive: true });
  const settingsPath = join(profileHome, 'settings.json');
  const oldRef = 'v0.9.1';
  const before = [
    '{',
    '  "model" : "opus",',
    '  "extraKnownMarketplaces": {',
    '    "other": { "source": { "source": "git", "url": "https://example.com/x.git", "ref": "v8.8.8" } },',
    '    "pstack-claude": {',
    '      "source": {',
    '        "source": "git",',
    '        "url": "https://github.com/michael-denyer/pstack-claude.git",',
    `        "ref": "${oldRef}"`,
    '      }',
    '    }',
    '  },',
    '  "permissions": { "allow": ["Bash(git:*)"] }',
    '}',
    '',
  ].join('\n');
  writeFileSync(settingsPath, before);
  seedMarketplace(home);
  symlinkSync(join(home, '.claude/plugins'), join(profileHome, 'plugins'));
  const env = claudeEnv(home);

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would update .*claude-profiles\/p1\/home\/settings\.json$/m);
  assert.equal(readFileSync(settingsPath, 'utf8'), before);

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^updated .*claude-profiles\/p1\/home\/settings\.json$/m);
  const after = readFileSync(settingsPath, 'utf8');
  assert.equal(after, before.replace(`"ref": "${oldRef}"`, `"ref": "v${PSTACK_PIN}"`));
  const parsed = JSON.parse(after);
  assert.equal(parsed.extraKnownMarketplaces['pstack-claude'].source.ref, `v${PSTACK_PIN}`);
  assert.equal(parsed.extraKnownMarketplaces.other.source.ref, 'v8.8.8');
  assert.match(after, /"model" : "opus"/);
  assert.match(after, /"permissions": \{ "allow": \["Bash\(git:\*\)"\] \}/);
  assert.equal(after.endsWith('}\n'), true);

  const r2 = run(env, 'setup');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^ok .*claude-profiles\/p1\/home\/settings\.json$/m);
  assert.equal(readFileSync(settingsPath, 'utf8'), after);
});

test('Orca profile settings.json: marketplace list failure leaves the old ref and settings bytes unchanged, exits 1', () => {
  const home = tmp(); seedPinnedPstack(home);
  const oldRef = 'v0.9.1';
  seedMarketplace(home, { source: 'git', url: 'https://github.com/michael-denyer/pstack-claude.git', ref: oldRef });
  const profileHome = join(home, 'Library/Application Support/orca/claude-profiles/p1/home');
  mkdirSync(profileHome, { recursive: true });
  symlinkSync(join(home, '.claude/plugins'), join(profileHome, 'plugins'));
  const settingsPath = join(profileHome, 'settings.json');
  const before = `{"extraKnownMarketplaces":{"pstack-claude":{"source":{"source":"git","url":"https://github.com/michael-denyer/pstack-claude.git","ref":"${oldRef}"}}}}\n`;
  writeFileSync(settingsPath, before);

  const r = run(claudeEnv(home, { fail: 'plugin marketplace' }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /claude plugin marketplace list failed/);
  assert.doesNotMatch(r.stdout, /settings\.json/);
  assert.equal(readFileSync(settingsPath, 'utf8'), before);
  const mkt = JSON.parse(readFileSync(join(profileHome, 'plugins/known_marketplaces.json'), 'utf8'))['pstack-claude'];
  assert.equal(mkt.source.ref, oldRef);
});

test('Orca profile settings.json: missing file or no pstack-claude entry is left alone with no conflict', () => {
  const home = tmp(); seedPinnedPstack(home);
  const profiles = join(home, 'Library/Application Support/orca/claude-profiles');
  const plainHome = join(profiles, 'p-plain/home'), noneHome = join(profiles, 'p-none/home'), missingHome = join(profiles, 'p-missing/home');
  for (const h of [plainHome, noneHome, missingHome]) mkdirSync(h, { recursive: true });
  const plainText = '{"model": "opus"}\n';
  const noneText = '{"extraKnownMarketplaces": {"other": {"source": {"ref": "v1"}}}}\n';
  writeFileSync(join(plainHome, 'settings.json'), plainText);
  writeFileSync(join(noneHome, 'settings.json'), noneText);
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(plainHome, 'settings.json'), 'utf8'), plainText);
  assert.equal(readFileSync(join(noneHome, 'settings.json'), 'utf8'), noneText);
  assert.equal(existsSync(join(missingHome, 'settings.json')), false);
  assert.doesNotMatch(r.stdout, /settings\.json/);
});

test('Orca profile settings.json: a symlink, invalid JSON or unexpected shape is conflict and stays untouched', () => {
  for (const kind of ['symlink', 'invalid', 'shape']) {
    const home = tmp(); seedPinnedPstack(home);
    const profileHome = join(home, 'Library/Application Support/orca/claude-profiles/p-conflict/home');
    mkdirSync(profileHome, { recursive: true });
    seedMarketplace(home);
    symlinkSync(join(home, '.claude/plugins'), join(profileHome, 'plugins'));
    const settingsPath = join(profileHome, 'settings.json');
    let expected = '';
    if (kind === 'symlink') {
      const real = join(tmp(), 'real-settings.json');
      expected = '{"extraKnownMarketplaces":{"pstack-claude":{"source":{"ref":"v0.0.1"}}}}\n';
      writeFileSync(real, expected);
      symlinkSync(real, settingsPath);
    } else if (kind === 'invalid') {
      expected = '{not json';
      writeFileSync(settingsPath, expected);
    } else {
      expected = '{"extraKnownMarketplaces":{"pstack-claude":{"source":{"source":"git"}}}}\n';
      writeFileSync(settingsPath, expected);
    }
    const r = run(claudeEnv(home), 'setup');
    assert.equal(r.status, 1, `${kind}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^conflict .*p-conflict\/home\/settings\.json$/m, kind);
    if (kind === 'symlink') {
      assert.ok(lstatSync(settingsPath).isSymbolicLink());
    } else {
      assert.ok(lstatSync(settingsPath).isFile());
    }
    assert.equal(readFileSync(settingsPath, 'utf8'), expected);
  }
});

test('git hooks: post-checkout, post-commit and post-merge linked into the hooks dir, rerun ok', () => {
  const home = tmp(); seedPinnedPstack(home);
  const env = claudeEnv(home), src = join(ROOT_DIR, 'hooks/git');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const h of ['post-checkout', 'post-commit', 'post-merge']) {
    const p = join(home, '.git-hooks', h); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, h)));
  }
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*\.git-hooks/m);
});

/** @param {string} foreignLog */
const FOREIGN_HOOK_BODY = foreignLog => `#!/bin/sh
echo foreign >> ${foreignLog}
`;

const foreignHookFixture = () => {
  const home = tmp();
  seedPinnedPstack(home);
  const { root, main } = gitRepoWithHook('post-commit');
  const hooksDir = join(main, '.git/hooks'), hook = join(hooksDir, 'post-commit');
  unlinkSync(hook);
  writeFileSync(hook, FOREIGN_HOOK_BODY(join(root, 'foreign.log')), { mode: 0o755 });
  return { home, root, main, hooksDir, hook, env: claudeEnv(home, { extra: { BANK_GIT_HOOKS_DIR: hooksDir } }) };
};

test('git hooks: foreign real post-commit is chained without conflict; one commit fires foreign then ledger; rerun does not duplicate', () => {
  const { home, root, main, hook, env } = foreignHookFixture();
  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^updated .*post-commit$/m);
  let body = readFileSync(hook, 'utf8');
  assert.match(body, /echo foreign/);
  const m1 = body.match(/bank-hook-chain-start/g);
  assert.ok(m1);
  assert.equal(m1.length, 1);

  const r2 = run(env, 'setup');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^ok .*post-commit$/m);
  body = readFileSync(hook, 'utf8');
  const m2 = body.match(/bank-hook-chain-start/g);
  assert.ok(m2);
  assert.equal(m2.length, 1);

  writeFileSync(join(main, 'f.txt'), 'x\n');
  /** @param {...string} a */
  const gitWithEnv = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: main, env, encoding: 'utf8' });
  assert.equal(gitWithEnv('add', '-A').status, 0);
  const c = gitWithEnv('commit', '-q', '-m', 'chained commit');
  assert.equal(c.status, 0, c.stderr);
  assert.equal(readFileSync(join(root, 'foreign.log'), 'utf8').trim(), 'foreign');
  const commits = readActions({ project: 'main', bank: join(home, 'bank') }).filter(a => a.action === 'commit');
  assert.equal(commits.length, 1, JSON.stringify(commits));
  assert.match(commits[0].detail, /chained commit/);
});

test('post-commit hook: finds bank.mjs only through BANK_FRAMEWORK or the framework link, as hooks.json does', () => {
  const home = tmp(), bank = join(home, 'bank');
  mkdirSync(bank, { recursive: true });
  const { main } = gitRepoWithHook('post-commit');
  /** @type {Record<string, string | undefined>} */
  const env = claudeEnv(home);
  delete env.BANK_FRAMEWORK;
  /** @param {string} msg @param {Record<string, string | undefined>} e */
  const commit = (msg, e) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', msg], { cwd: main, env: e, encoding: 'utf8' });
  const commits = () => readActions({ project: 'main', bank }).filter(a => a.action === 'commit').map(a => a.detail);

  assert.equal(commit('no framework', env).status, 0);
  assert.deepEqual(commits(), [], 'no ledger row when neither BANK_FRAMEWORK nor the framework link exists');

  assert.equal(commit('with framework', { ...env, BANK_FRAMEWORK: ROOT_DIR }).status, 0);
  const rows = commits();
  assert.equal(rows.length, 1, JSON.stringify(rows));
  assert.match(rows[0], /with framework/);
});

test('git hooks: setup re-appends a dropped chain block and leaves foreign content intact', () => {
  const { hook, env } = foreignHookFixture();
  assert.equal(run(env, 'setup').status, 0);
  writeFileSync(hook, readFileSync(hook, 'utf8').split('# bank-hook-chain-start')[0]);
  const stripped = readFileSync(hook, 'utf8');
  assert.doesNotMatch(stripped, /bank-hook-chain/);

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^updated .*post-commit$/m);
  const body = readFileSync(hook, 'utf8');
  assert.match(body, /echo foreign/);
  assert.equal(body.startsWith(stripped), true, 're-appended after the foreign content');
  const m = body.match(/bank-hook-chain-start/g);
  assert.ok(m);
  assert.equal(m.length, 1);
});

/** @param {string} mode */
const hookEnv = (mode, extra = {}, pathTail = BASE) => ({
  ...process.env,
  BANK_FRAMEWORK: ROOT_DIR,
  MEMORY_BANK: '/nonexistent/bank-test-memory-bank',
  PATH: `${graphifyBin()}:${pathTail}`,
  STUB_GRAPHIFY_MODE: mode,
  ...extra,
});

test('post-checkout hook: extracts synchronously in a new worktree, fail-open without graphify', () => {
  const { root, main } = gitRepoWithHook('post-checkout'), wt = join(root, 'wt'), marker = join(root, 'extracted');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('sync-marker', { STUB_GRAPHIFY_MARKER: marker }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(marker), 'extract finished before worktree add returned');
  assert.match(readFileSync(marker, 'utf8'), /extract \. --code-only --no-viz/);
  const wt2 = join(root, 'wt2'), p = spawnSync('git', ['worktree', 'add', '-q', wt2, '-b', 'w2'], {
    cwd: main,
    encoding: 'utf8',
    env: { ...process.env, PATH: cleanPath() },
  });
  assert.equal(p.status, 0, p.stderr);
});

test('post-checkout hook: matching main graph stamp copies main graph and stamps the copy without invoking graphify', () => {
  const { root, main, log, g } = gitRepoWithHook('post-checkout');
  const head = g(main, 'rev-parse', 'HEAD').stdout.trim();
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":[1]}\n');
  writeFileSync(join(main, 'graphify-out/.graphify_root'), '/old/root');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ head_sha: head, graph_sha256: 'abc', ok: true }));
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-copy'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('fail-log', { STUB_GRAPHIFY_LOG: log }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(log), false, 'graphify must not run when main stamp matches HEAD');
  assert.equal(existsSync(join(wt, 'graphify-out/.graphify_root')), false);
  assert.equal(readFileSync(join(wt, 'graphify-out/graph.json'), 'utf8'), '{"nodes":[1]}\n');
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.equal(meta.head_sha, head);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('post-checkout hook: stale main graph stamp with update available copies main graph, runs update, and stamps', () => {
  const { root, main, log } = gitRepoWithHook('post-checkout');
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":["main"]}\n');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ head_sha: '0000000', ok: true }));
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-upd'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('update', { STUB_GRAPHIFY_LOG: log }),
  });
  assert.equal(r.status, 0, r.stderr);
  const lines = readFileSync(log, 'utf8').trim().split('\n');
  assert.deepEqual(lines, ['update .', 'copied-first']);
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('post-checkout hook: stale main graph stamp without update copies main graph, runs extract, and stamps', () => {
  const { root, main, log } = gitRepoWithHook('post-checkout');
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":["main"]}\n');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ head_sha: '0000000', ok: true }));
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-ext'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('extract-copied', { STUB_GRAPHIFY_LOG: log }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['extract . --code-only --no-viz', 'copied-first']);
  assert.equal(JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8')).ok, true);
});

test('post-checkout hook: main graph unavailable extracts a graph and stamps it', () => {
  const { root, main, log } = gitRepoWithHook('post-checkout');
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-fresh'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('extract-fresh', { STUB_GRAPHIFY_LOG: log }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(log, 'utf8').trim(), 'extract . --code-only --no-viz');
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('post-merge hook: extracts graph, attempts clustering, and stamps extraction result', () => {
  const { main, log, g } = gitRepoWithHook('post-merge');
  g(main, 'checkout', '-q', '-b', 'side');
  writeFileSync(join(main, 'f.txt'), 'hi\n');
  g(main, 'add', 'f.txt');
  g(main, 'commit', '-q', '-m', 'side');
  g(main, 'checkout', '-q', 'main');
  const r = spawnSync('git', ['merge', '--no-ff', '-q', 'side', '-m', 'merge'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('post-merge', { STUB_GRAPHIFY_LOG: log }),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['extract . --code-only --no-viz', 'cluster-only . --no-label']);
  const meta = JSON.parse(readFileSync(join(main, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('git graph hooks: copy or graphify failure writes failed stamp when possible, a hook without node writes none, and none blocks git', () => {
  const { root, main } = gitRepoWithHook('post-checkout');
  const wt1 = join(root, 'wt1');
  const r1 = spawnSync('git', ['worktree', 'add', '-q', wt1, '-b', 'w-gfail'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('exit2'),
  });
  assert.equal(r1.status, 0, r1.stderr);
  const m1 = JSON.parse(readFileSync(join(wt1, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(m1.ok, false);
  assert.match(m1.error, /extract failed \(exit 2\)/);

  if (process.getuid?.() !== 0) {
    mkdirSync(join(main, 'graphify-out'), { recursive: true });
    chmodSync(join(main, 'graphify-out'), 0o000);
    const wt2 = join(root, 'wt2');
    try {
      const r2 = spawnSync('git', ['worktree', 'add', '-q', wt2, '-b', 'w-cfail'], {
        cwd: main,
        encoding: 'utf8',
        env: hookEnv('exit2'),
      });
      assert.equal(r2.status, 0, r2.stderr);
      // GNU cp can leave the copied dir with the source's 0o000 mode, so the
      // stamp is not possible there; assert it only where it was written.
      let m2 = null;
      try { m2 = JSON.parse(readFileSync(join(wt2, 'graphify-out/meta.json'), 'utf8')); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code !== 'EACCES' && err?.code !== 'ENOENT') throw e; }
      if (m2) {
        assert.equal(m2.ok, false);
        assert.equal(m2.error, 'copy failed');
      }
    } finally {
      chmodSync(join(main, 'graphify-out'), 0o755);
      if (existsSync(join(wt2, 'graphify-out'))) chmodSync(join(wt2, 'graphify-out'), 0o755);
    }
  }

  const wt3 = join(root, 'wt3'), minBin = tmp();
  for (const n of ['git', 'mkdir', 'rm', 'cp', 'date', 'cat', 'mv', 'tr']) {
    const d = bin(n);
    if (d) symlinkSync(join(d, n), join(minBin, n));
  }
  const r3 = spawnSync('git', ['worktree', 'add', '-q', wt3, '-b', 'w-hfail'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('write-empty', {}, minBin),
  });
  assert.equal(r3.status, 0, r3.stderr);
  assert.equal(existsSync(join(wt3, 'graphify-out/meta.json')), false, 'no stamp without node to run graphify-fresh');
});

test('git graph hooks: graphify timeout writes failed timeout stamp and does not block git', () => {
  const { root, main } = gitRepoWithHook('post-checkout');
  const wt = join(root, 'wt-to');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-to'], {
    cwd: main,
    encoding: 'utf8',
    env: hookEnv('sleep', { GRAPHIFY_HOOK_TIMEOUT: '0.2' }),
  });
  assert.equal(r.status, 0, r.stderr);
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, false);
  assert.equal(meta.error, 'extract timeout');
});
