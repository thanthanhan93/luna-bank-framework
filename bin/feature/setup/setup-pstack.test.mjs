import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, lstatSync, symlinkSync, readlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmp, run, claudeEnv, seedPinnedPstack, seedMarketplace, pstackGitFixture, PSTACK_PIN, ROOT_DIR } from './setup-helpers.mjs';

const PIN = PSTACK_PIN;
const PIN_RE = PIN.replaceAll('.', '\\.');
const OLD = '0.0.1';
const ghMarketplace = /** @type {any} */ ({ source: 'github', repo: 'michael-denyer/pstack-claude' });

test(`pstack pin: runs check-playbooks first, pins opencode #main -> #v${PIN}, installs agy plugin without copying Claude runtime state`, () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt'), stateLog = join(tmp(), 'state.txt');
  const cacheDir = seedPinnedPstack(home, PIN, 'console.log("checked:" + process.argv[2]);\n');
  mkdirSync(join(cacheDir, '.in_use'), { recursive: true });
  writeFileSync(join(cacheDir, '.in_use', '13145'), 'active-pid\n');
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({
    plugins: ['other@latest', { package: 'lumen@0.1.14' }, 'github:michael-denyer/pstack-claude#main'],
  }, null, 2) + '\n');

  const r = run(claudeEnv(home, { log: cLog, list: 'luna-bank', agy: { log: aLog, list: '[]', stateLog } }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok check-playbooks\.mjs$/m);
  assert.match(r.stdout, new RegExp(`^ok plugin pstack@${PIN_RE}$`, 'm'));
  assert.match(r.stdout, new RegExp(`^installed agy plugin pstack@${PIN_RE}$`, 'm'));
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack-claude/);
  assert.match(readFileSync(aLog, 'utf8'), /^plugin install .*\/pstack$/m);
  assert.doesNotMatch(readFileSync(aLog, 'utf8'), new RegExp(`plugin install ${cacheDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.equal(readFileSync(stateLog, 'utf8').trim(), 'clean');
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, [
    'other@latest',
    { package: 'lumen@0.1.14' },
    `github:michael-denyer/pstack-claude#v${PIN}`,
  ]);
});

test('pstack pin: failed check-playbooks halts claude, opencode and agy pstack updates', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  seedPinnedPstack(home, PIN, 'console.error("broken anchor"); process.exit(1);\n');
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#main'] }, null, 2) + '\n');

  const r = run(claudeEnv(home, { log: cLog, list: 'luna-bank\npstack@pstack-claude', agy: { log: aLog, list: '[]' } }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack/);
  assert.equal(existsSync(aLog), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#main']);
});

test('pstack pin: check-playbooks validates actual proposed playbooks in staged dir even fresh or with home conflict', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), checkLog = join(tmp(), 'chk.txt');
  const scriptBody = [
    'import { readFileSync, readdirSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'const arg = process.argv[2];',
    'const dir = join(arg, ".agents/playbooks");',
    'const files = readdirSync(dir).sort();',
    `writeFileSync(${JSON.stringify(checkLog)}, JSON.stringify({ arg, home: process.env.HOME, files, bank: readFileSync(join(dir, "bank.md"), "utf8").slice(0, 40) }));`,
  ].join('\n');
  seedPinnedPstack(home, PIN, scriptBody);

  const rFresh = run(claudeEnv(home, { log: cLog, list: 'luna-bank' }), 'setup');
  assert.equal(rFresh.status, 0, rFresh.stdout + rFresh.stderr);
  const freshSnap = JSON.parse(readFileSync(checkLog, 'utf8'));
  assert.equal(freshSnap.arg, freshSnap.home);
  assert.deepEqual(freshSnap.files, ['bank.md']);
  assert.match(freshSnap.bank, /^---\nextends: /);

  const home2 = tmp(), checkLog2 = join(tmp(), 'chk2.txt');
  seedPinnedPstack(home2, PIN, scriptBody.replace(JSON.stringify(checkLog), JSON.stringify(checkLog2)));
  const conflictPlaybook = join(home2, '.agents/playbooks/bank.md');
  mkdirSync(dirname(conflictPlaybook), { recursive: true });
  writeFileSync(conflictPlaybook, 'foreign invalid playbook without frontmatter');
  const rConf = run(claudeEnv(home2, { log: cLog, list: 'luna-bank' }), 'setup');
  assert.equal(rConf.status, 1, rConf.stdout + rConf.stderr);
  assert.match(rConf.stdout, /^ok check-playbooks\.mjs$/m);
  assert.match(rConf.stdout, /^conflict ~\/\.agents\/playbooks\/bank\.md/m);
  const confSnap = JSON.parse(readFileSync(checkLog2, 'utf8'));
  assert.match(confSnap.bank, /^---\nextends: /);
  assert.equal(readFileSync(conflictPlaybook, 'utf8'), 'foreign invalid playbook without frontmatter');
});

test('pstack pin: fresh install preflights pinned source and runs check-playbooks before any claude, agy, opencode, or playbook mutation', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  const badRepo = pstackGitFixture(PIN, 'console.error("bad proposed playbook"); process.exit(1);\n');
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#main'] }, null, 2) + '\n');

  const r = run(claudeEnv(home, {
    log: cLog,
    list: 'luna-bank',
    agy: { log: aLog, list: '[]' },
    extra: { GIT_CONFIG_KEY_0: `url.${badRepo}.insteadOf` },
  }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack-claude/);
  assert.equal(existsSync(join(home, '.agents/playbooks/bank.md')), false);
  assert.equal(existsSync(aLog), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#main']);
});

test('pstack pin: claude enforces pstack/version and selects user scope', () => {
  const home1 = tmp(), cLog1 = join(tmp(), 'c1.txt');
  const cacheDir = join(home1, `.claude/plugins/cache/pstack-claude/pstack/${PIN}`);
  mkdirSync(join(cacheDir, 'skills/poteto-mode/scripts'), { recursive: true });
  writeFileSync(join(cacheDir, 'skills/poteto-mode/scripts/check-playbooks.mjs'), 'console.log("ok");\n');
  mkdirSync(join(home1, '.claude/plugins'), { recursive: true });
  writeFileSync(join(home1, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'project', projectPath: '/other', version: PIN, installPath: cacheDir }] },
  }));
  const r1 = run(claudeEnv(home1, { log: cLog1, list: 'luna-bank' }), 'setup');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  const calls1 = readFileSync(cLog1, 'utf8');
  assert.match(calls1, new RegExp(`plugin marketplace add https://github\\.com/michael-denyer/pstack-claude\\.git#v${PIN_RE}`));
  assert.match(calls1, /plugin install pstack@pstack-claude -s user/);

  const home2 = tmp(), cLog2 = join(tmp(), 'c2.txt');
  const cache2 = seedPinnedPstack(home2, PIN);
  seedMarketplace(home2);
  writeFileSync(join(home2, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: {
      'pstack@pstack-claude': [
        { scope: 'project', projectPath: '/other', version: OLD, installPath: '/nonexistent' },
        { scope: 'user', version: PIN, installPath: cache2 },
      ],
    },
  }));
  const r2 = run(claudeEnv(home2, { log: cLog2, list: 'luna-bank' }), 'setup');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, new RegExp(`^ok plugin pstack@${PIN_RE}$`, 'm'));
  assert.doesNotMatch(readFileSync(cLog2, 'utf8'), /pstack-claude/);
});

test('pstack pin: already-pinned across claude, opencode, and agy is a clean no-op', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  seedPinnedPstack(home, PIN);
  seedMarketplace(home);
  const agyMeta = join(home, '.gemini/config/plugins/pstack/.antigravity-plugin');
  mkdirSync(agyMeta, { recursive: true });
  writeFileSync(join(agyMeta, 'plugin.json'), JSON.stringify({ name: 'pstack', version: PIN }));
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(ocJson, JSON.stringify({
    instructions: [join(ocDir, 'pstack-models.md')],
    plugins: [`github:michael-denyer/pstack-claude#v${PIN}`],
  }, null, 2) + '\n');

  const r = run(claudeEnv(home, { log: cLog, list: 'luna-bank', agy: { log: aLog, list: `[{"name":"pstack","version":"${PIN}"}]` } }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok check-playbooks\.mjs$/m);
  assert.match(r.stdout, new RegExp(`^ok plugin pstack@${PIN_RE}$`, 'm'));
  assert.match(r.stdout, new RegExp(`^ok agy plugin pstack@${PIN_RE}$`, 'm'));
  assert.match(r.stdout, /^ok ~\/\.config\/opencode\/opencode\.json$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack/);
  assert.equal(existsSync(aLog), false);
});

test(`pstack pin: upgrades claude (${OLD} -> ${PIN}), opencode, and agy after preflighting v${PIN}`, () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  const oldCache = join(home, `.claude/plugins/cache/pstack-claude/pstack/${OLD}`);
  mkdirSync(oldCache, { recursive: true });
  seedMarketplace(home, ghMarketplace);
  writeFileSync(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: OLD, installPath: oldCache }] },
  }));

  const agyMeta = join(home, '.gemini/config/plugins/pstack/.antigravity-plugin');
  mkdirSync(agyMeta, { recursive: true });
  writeFileSync(join(agyMeta, 'plugin.json'), JSON.stringify({ name: 'pstack', version: OLD }));

  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: [`github:michael-denyer/pstack-claude#v${OLD}`] }, null, 2) + '\n');

  const r = run(claudeEnv(home, { log: cLog, list: 'luna-bank', agy: { log: aLog, list: `[{"name":"pstack","version":"${OLD}"}]` } }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok check-playbooks\.mjs$/m);
  const cCalls = readFileSync(cLog, 'utf8');
  assert.match(cCalls, /plugin marketplace remove pstack-claude/);
  assert.match(cCalls, new RegExp(`plugin marketplace add https://github\\.com/michael-denyer/pstack-claude\\.git#v${PIN_RE}`));
  assert.match(cCalls, /plugin install pstack@pstack-claude -s user/);
  const aCalls = readFileSync(aLog, 'utf8');
  assert.match(aCalls, /plugin uninstall pstack/);
  assert.match(aCalls, /^plugin install .*\/plugins\/pstack$/m);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, [`github:michael-denyer/pstack-claude#v${PIN}`]);
});

test('pstack pin: agy uninstall failure aborts agy install and exits 1', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  seedPinnedPstack(home, PIN);
  seedMarketplace(home);
  mkdirSync(join(home, '.gemini'), { recursive: true });

  const r = run(claudeEnv(home, {
    log: cLog,
    list: 'luna-bank',
    agy: { log: aLog, list: `[{"name":"pstack","version":"${OLD}"}]`, fail: 'plugin uninstall' },
  }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: agy plugin uninstall pstack failed/);
  const aCalls = readFileSync(aLog, 'utf8');
  assert.match(aCalls, /plugin uninstall pstack/);
  assert.doesNotMatch(aCalls, /plugin install/);
});

test('pstack pin: preflight clone failure (unverified tag) fails closed without uninstalling existing Claude plugin or mutating any CLI', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  const oldCache = join(home, `.claude/plugins/cache/pstack-claude/pstack/${OLD}`);
  mkdirSync(oldCache, { recursive: true });
  seedMarketplace(home, ghMarketplace);
  writeFileSync(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: OLD, installPath: oldCache }] },
  }));
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: [`github:michael-denyer/pstack-claude#v${OLD}`] }, null, 2) + '\n');
  mkdirSync(join(home, '.gemini'), { recursive: true });

  const missingTagRepo = pstackGitFixture(OLD);
  const r = run(claudeEnv(home, {
    log: cLog,
    list: 'luna-bank',
    agy: { log: aLog, list: `[{"name":"pstack","version":"${OLD}"}]` },
    extra: { GIT_CONFIG_KEY_0: `url.${missingTagRepo}.insteadOf` },
  }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`bank setup: pstack v${PIN_RE} clone failed`));
  assert.match(r.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack-claude|marketplace remove/);
  assert.equal(existsSync(aLog), false);
  assert.equal(existsSync(join(home, '.agents/playbooks')), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, [`github:michael-denyer/pstack-claude#v${OLD}`]);
});

test('pstack pin: handles signal-killed check-playbooks (null status), failed agy plugin list, and invalid agy plugin list JSON', () => {
  const home1 = tmp();
  seedPinnedPstack(home1, PIN, 'process.kill(process.pid, "SIGTERM");\n');
  seedMarketplace(home1);
  const r1 = run(claudeEnv(home1, { list: 'luna-bank' }), 'setup');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.match(r1.stdout, /^failed check-playbooks\.mjs$/m);
  assert.equal(existsSync(join(home1, '.agents/playbooks')), false);

  const home2 = tmp(), aLog2 = join(tmp(), 'a2.txt');
  seedPinnedPstack(home2, PIN);
  seedMarketplace(home2);
  mkdirSync(join(home2, '.gemini'), { recursive: true });
  const r2 = run(claudeEnv(home2, { list: 'luna-bank', agy: { log: aLog2, failList: true } }), 'setup');
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /bank setup: agy plugin list failed/);
  assert.doesNotMatch(readFileSync(aLog2, 'utf8'), /plugin (install|uninstall)/);

  for (const badOut of ['No plugins installed.', '{"plugins":[]}']) {
    const home3 = tmp(), aLog3 = join(tmp(), 'a3.txt');
    seedPinnedPstack(home3, PIN);
    seedMarketplace(home3);
    mkdirSync(join(home3, '.gemini'), { recursive: true });
    const r3 = run(claudeEnv(home3, { list: 'luna-bank', agy: { log: aLog3, list: badOut } }), 'setup');
    assert.equal(r3.status, 1, r3.stdout + r3.stderr);
    assert.match(r3.stdout, /bank setup: agy plugin list failed: invalid JSON/);
    assert.doesNotMatch(readFileSync(aLog3, 'utf8'), /plugin (install|uninstall)/);
  }
});

test('pstack pin: --dry prints would run/update without mutating claude, opencode, or agy', () => {
  const home = tmp(), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  const oldCache = join(home, `.claude/plugins/cache/pstack-claude/pstack/${OLD}`);
  mkdirSync(oldCache, { recursive: true });
  seedPinnedPstack(home, PIN);
  seedMarketplace(home, ghMarketplace);
  writeFileSync(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: OLD, installPath: oldCache }] },
  }));
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#main'] }, null, 2) + '\n');

  const r = run(claudeEnv(home, { log: cLog, list: 'luna-bank', agy: { log: aLog, list: `[{"name":"pstack","version":"${OLD}"}]` } }), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^would run node .*check-playbooks\.mjs <repo>\/prompts\/pstack$/m);
  assert.match(r.stdout, /^would run claude plugin marketplace remove pstack-claude$/m);
  assert.match(r.stdout, new RegExp(`^would run claude plugin marketplace add https://github\\.com/michael-denyer/pstack-claude\\.git#v${PIN_RE}$`, 'm'));
  assert.match(r.stdout, /^would run claude plugin install pstack@pstack-claude -s user$/m);
  assert.match(r.stdout, /^would run agy plugin uninstall pstack$/m);
  assert.match(r.stdout, /^would run agy plugin install /m);
  assert.match(r.stdout, /^would update ~\/\.config\/opencode\/opencode\.json$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /marketplace (remove|add)|plugin install/);
  assert.doesNotMatch(readFileSync(aLog, 'utf8'), /plugin (uninstall|install)/);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#main']);
  assert.equal(existsSync(join(home, '.agents/playbooks')), false);
});

test('setup: pstack source or proposed playbooks preflight failure skips pstack mutations and playbook links, exits 1', () => {
  const home1 = tmp(), cLog1 = join(tmp(), 'c1.log');
  const missingTag = pstackGitFixture(OLD);
  const r1 = run(claudeEnv(home1, { log: cLog1, list: 'luna-bank', extra: { GIT_CONFIG_KEY_0: `url.${missingTag}.insteadOf` } }), 'setup');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.match(r1.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog1, 'utf8'), /pstack/);
  assert.equal(existsSync(join(home1, '.agents/playbooks/bank.md')), false);

  const home2 = tmp(), cLog2 = join(tmp(), 'c2.log');
  const badPlaybooks = pstackGitFixture(PIN, 'console.error("bad"); process.exit(1);\n');
  const r2 = run(claudeEnv(home2, { log: cLog2, list: 'luna-bank', extra: { GIT_CONFIG_KEY_0: `url.${badPlaybooks}.insteadOf` } }), 'setup');
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog2, 'utf8'), /pstack/);
  assert.equal(existsSync(join(home2, '.agents/playbooks/bank.md')), false);
});

test('setup removes the dangling orca playbook link into the framework and keeps a foreign one', () => {
  const stale = join(ROOT_DIR, 'prompts/pstack/orca.md');
  const home = tmp(), cLog = join(tmp(), 'c.txt');
  seedPinnedPstack(home, PIN);
  const link = join(home, '.agents/playbooks/orca.md');
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(stale, link);
  const r = run(claudeEnv(home, { log: cLog, list: 'luna-bank' }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(link));
  assert.match(r.stdout, /removed .*\.agents\/playbooks\/orca\.md/);

  const home2 = tmp(), foreign = join(tmp(), 'orca.md');
  writeFileSync(foreign, 'mine');
  seedPinnedPstack(home2, PIN);
  const link2 = join(home2, '.agents/playbooks/orca.md');
  mkdirSync(dirname(link2), { recursive: true });
  symlinkSync(foreign, link2);
  const r2 = run(claudeEnv(home2, { log: cLog, list: 'luna-bank' }), 'setup');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(readlinkSync(link2), foreign);
});
