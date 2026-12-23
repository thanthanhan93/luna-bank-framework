import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnProc } from '../../testkit/proc.mjs';
import { mkdirSync, writeFileSync, readFileSync, readlinkSync, existsSync, realpathSync, lstatSync, symlinkSync, rmSync, readdirSync, statSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmp, mk, run, cleanPath, claudeEnv, seedPinnedPstack, ROOT_DIR, SCRIPT } from './setup-helpers.mjs';
import { putGuard } from '../../testkit.mjs';
import { frameworkSkills } from '../../entity/skill.mjs';

test('agy setup preserves other hooks and is repeatable', () => {
  const home = tmp(); seedPinnedPstack(home);
  const file = join(home, '.gemini/config/hooks.json'); mkdirSync(dirname(file), { recursive: true });
  const other = { PreInvocation: [{ command: 'orca-status' }] };
  writeFileSync(file, JSON.stringify({ 'orca-status': other }));
  const env = claudeEnv(home);
  const first = run(env, 'setup'); assert.equal(first.status, 0, first.stdout + first.stderr);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(data['orca-status'], other);
  assert.match(data['luna-bank'].SessionStart[0].command, /adapters\/agy\/bank.mjs/);
  const before = readFileSync(file, 'utf8');
  const second = run(env, 'setup'); assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('fresh run creates all, rerun all ok', () => {
  const home = tmp(), log = join(tmp(), 'l.txt'); seedPinnedPstack(home);
  const env = claudeEnv(home, { log });
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /created .*\.config\/luna-bank\/framework/);
  assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink());
  assert.ok(existsSync(join(home, 'bank/rules/global')) && existsSync(join(home, '.claude/skills/curate')) && existsSync(join(home, '.claude/rules/bank')));
  assert.ok(existsSync(join(home, 'bank/skills/global')));
  const calls = readFileSync(log, 'utf8'); assert.match(calls, /plugin marketplace add/); assert.match(calls, /plugin install luna-bank@luna-bank/);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /^created /m); assert.match(r2.stdout, /^ok .*bin\/bank/m);
});

test('agy links framework skills idempotently and uninstall preserves unrelated configuration', () => {
  const home = tmp(); seedPinnedPstack(home);
  const skills = join(home, '.gemini/config/skills'); mkdirSync(join(skills, 'graphify'), { recursive: true });
  const hooks = join(home, '.gemini/config/hooks.json'); writeFileSync(hooks, '{"hooks":"keep"}');
  const foreign = join(tmp(), 'foreign'); mkdirSync(foreign); symlinkSync(foreign, join(skills, 'orchestration'));
  const env = claudeEnv(home);
  const first = run(env, 'setup'); assert.equal(first.status, 0, first.stdout + first.stderr);
  for (const name of ['curate', 'audit-knowledge']) assert.ok(lstatSync(join(skills, name)).isSymbolicLink());
  const second = run(env, 'setup'); assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(second.stdout, /^created .*\.gemini\/config\/skills/m);
  const after = JSON.parse(readFileSync(hooks, 'utf8'));
  assert.equal(after.hooks, 'keep'); assert.ok(after['luna-bank']);
  const result = run(env, 'uninstall'); assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const name of ['curate', 'audit-knowledge']) assert.equal(existsSync(join(skills, name)), false);
  assert.equal(realpathSync(join(skills, 'orchestration')), realpathSync(foreign));
  assert.ok(existsSync(join(skills, 'graphify'))); assert.deepEqual(JSON.parse(readFileSync(hooks, 'utf8')), { hooks: 'keep' });
});

test('conflict leaves foreign file, exit 1', () => {
  const home = tmp(); seedPinnedPstack(home); mkdirSync(join(home, '.local/bin'), { recursive: true });
  writeFileSync(join(home, '.local/bin/bank'), 'mine');
  const r = run(mk(home, {}, cleanPath()), 'setup'); assert.equal(r.status, 1);
  assert.match(r.stdout, /conflict .*\.local\/bin\/bank/); assert.equal(readFileSync(join(home, '.local/bin/bank'), 'utf8'), 'mine');
});

test('--dry creates nothing', () => {
  const home = tmp(), r = run(mk(home, {}, cleanPath()), 'setup', '--dry');
  assert.match(r.stdout, /would create/); assert.equal(existsSync(join(home, '.local')), false); assert.equal(existsSync(join(home, 'bank')), false); assert.equal(existsSync(join(home, '.agents')), false);
});

test('setup --dry on a machine with no bank reports would create for every repo guard folder, exits 0 and creates no bank', () => {
  const home = tmp(), r = run(claudeEnv(home), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const guards = join(ROOT_DIR, 'guards');
  const folders = readdirSync(guards).filter(scope => !scope.startsWith('.')).flatMap(scope => readdirSync(join(guards, scope)).map(id => `would create <bank>/guards/${scope}/${id}`)).sort();
  assert.ok(folders.includes('would create <bank>/guards/global/tool-cap-block'));
  assert.deepEqual(r.stdout.split('\n').filter((/** @type {string} */ l) => l.includes('<bank>/guards/')).sort(), folders);
  assert.equal(existsSync(join(home, 'bank')), false);
});

test('no claude: commands printed', () => {
  const home = tmp(); seedPinnedPstack(home);
  const r = run(mk(home, {}, cleanPath()), 'setup'); assert.match(r.stdout, /claude plugin marketplace add/); assert.match(r.stdout, /claude plugin install luna-bank@luna-bank/);
});

test('installed plugin: marketplace update then plugin update, no add/install', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  seedPinnedPstack(home);
  const r = run(claudeEnv(home, { log, list: 'luna-bank' }), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(log, 'utf8');
  assert.ok(calls.indexOf('plugin marketplace update luna-bank') >= 0 && calls.indexOf('plugin marketplace update luna-bank') < calls.indexOf('plugin update luna-bank@luna-bank'), calls);
  assert.doesNotMatch(calls, /marketplace add|plugin install/);
  assert.match(r.stdout, /updated claude plugin marketplace update luna-bank/); assert.match(r.stdout, /updated claude plugin update luna-bank@luna-bank/);
});

test('installed plugin: failing plugin update -> failed, exit 1', () => {
  const home = tmp(), log = join(tmp(), 'l.txt'); seedPinnedPstack(home);
  const r = run(claudeEnv(home, { log, list: 'luna-bank', fail: 'plugin update' }), 'setup'); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: claude plugin update luna-bank@luna-bank failed/);
});

test('installed plugin: --dry prints would run, spawns no update', () => {
  const home = tmp(), log = join(tmp(), 'l.txt');
  const r = run(claudeEnv(home, { log, list: 'luna-bank' }), 'setup', '--dry');
  assert.match(r.stdout, /would run claude plugin marketplace update luna-bank/);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /plugin (marketplace )?update/);
});

test('no claude: no update output', () => {
  const home = tmp(); seedPinnedPstack(home);
  const r = run(mk(home, {}, cleanPath()), 'setup'); assert.doesNotMatch(r.stdout, /plugin marketplace update|plugin update/);
});

test('fresh plugin install: no update call', () => {
  const home = tmp(), log = join(tmp(), 'l.txt'); seedPinnedPstack(home);
  const r = run(claudeEnv(home, { log }), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /plugin (marketplace )?update/);
});

test('bank resolved via config link; MEMORY_BANK overrides', () => {
  const home = tmp(), real = join(tmp(), 'b'); mkdirSync(join(real, 'rules/global'), { recursive: true }); writeFileSync(join(real, 'rules/global/g.md'), 'VIA CFG\n');
  mkdirSync(join(home, '.config/luna-bank'), { recursive: true });
  symlinkSync(real, join(home, '.config/luna-bank/bank'));
  const o = run(mk(home), 'context', 'rules', '--global').stdout;
  assert.match(o, /VIA CFG/); assert.ok(run(mk(home), 'context', 'protocol').stdout.includes(real));
  const other = join(tmp(), 'o'); mkdirSync(join(other, 'rules/global'), { recursive: true }); writeFileSync(join(other, 'rules/global/g.md'), 'VIA ENV\n');
  assert.match(run(mk(home, { MEMORY_BANK: other }), 'context', 'rules', '--global').stdout, /VIA ENV/);
});

test('bank setup --dry prints would install dependency skill <name> without network call', () => {
  const home = tmp();
  const r = run(claudeEnv(home), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /would install dependency skill 9router-web-search/);
  assert.match(r.stdout, /would install dependency skill 9router-web-fetch/);
});

test('bank setup preserves valid old dependency version on fetch error and exits 0 with warning', () => {
  const home = tmp(); seedPinnedPstack(home);
  const skillsDir = join(home, '.claude', 'skills');
  mkdirSync(join(skillsDir, '9router-web-search'), { recursive: true });
  mkdirSync(join(skillsDir, '9router-web-fetch'), { recursive: true });
  writeFileSync(join(skillsDir, '9router-web-search', 'SKILL.md'), '---\nname: 9router-web-search\ndescription: Search\n---\n# Old valid body\n');
  writeFileSync(join(skillsDir, '9router-web-fetch', 'SKILL.md'), '---\nname: 9router-web-fetch\ndescription: Fetch\n---\n# Old valid body\n');
  const r = run(claudeEnv(home, { extra: { BANK_DEPENDENCY_FETCH: 'fail' } }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warning.*preserved existing valid version|Failed to update dependency skill/i);
  assert.match(r.stdout, /9router-web-search.*preserved.*overwritten: false.*https:\/\/raw\.githubusercontent\.com\/.*simulated network failure/);
  assert.ok(readFileSync(join(skillsDir, '9router-web-search', 'SKILL.md'), 'utf8').includes('Old valid body'));
});

test('bank setup reports dependency file conflict and continues with other dependencies and check', () => {
  const home = tmp(); seedPinnedPstack(home);
  const skillPath = join(home, '.claude/skills/9router-web-search');
  mkdirSync(dirname(skillPath), { recursive: true });
  writeFileSync(skillPath, 'user file');
  const r = run(claudeEnv(home, { extra: { BANK_DEPENDENCY_FETCH: 'fail' } }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /9router-web-search.*conflict.*overwritten: false.*https:\/\/raw\.githubusercontent\.com\//);
  assert.match(r.stdout, /9router-web-fetch.*failed.*simulated network failure/);
  assert.match(r.stdout, /bank check:/);
  assert.equal(readFileSync(skillPath, 'utf8'), 'user file');
});

test('bank setup missing dependency version on fetch error continues setup but exits 1', () => {
  const home = tmp(); seedPinnedPstack(home);
  const r = run(claudeEnv(home, { extra: { BANK_DEPENDENCY_FETCH: 'fail' } }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Failed to install dependency skill/i);
  assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink());
});

test('setup output includes section groups and shorthand path tokens', () => {
  const home = tmp();
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const r = run(claudeEnv(home), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[Core & Bank\]/);
  assert.match(r.stdout, /\[Claude Code\]/);
  assert.match(r.stdout, /\[pstack\]/);
  assert.match(r.stdout, /\[OpenCode\]/);
  assert.match(r.stdout, /\[Git Hooks\]/);
  assert.match(r.stdout, /\[Dependencies\]/);
  assert.match(r.stdout, /would create <bank>/);
  assert.match(r.stdout, /~\/\.config\/luna-bank\/framework -> <repo>/);
  assert.match(r.stdout, /~\/\.config\/luna-bank\/bank -> <bank>/);
  assert.match(r.stdout, /~\/\.local\/bin\/bank -> <repo>\/bin\/bank\.mjs/);
  assert.match(r.stdout, /~\/\.claude\/rules\/bank -> <bank>\/rules\/global/);
  assert.match(r.stdout, /~\/\.agents\/playbooks\/bank\.md -> <repo>\/prompts\/pstack\/bank\.md/);
  assert.doesNotMatch(r.stdout, /playbooks\/orca\.md/);
});

test('setup: conflicting link or configuration entry reports conflict, leaves entry unchanged, and exits 1', () => {
  const home = tmp(); seedPinnedPstack(home);
  mkdirSync(join(home, '.local/bin'), { recursive: true });
  writeFileSync(join(home, '.local/bin/bank'), 'custom-cli');
  const ocJson = join(home, '.config/opencode/opencode.json');
  mkdirSync(dirname(ocJson), { recursive: true });
  writeFileSync(ocJson, '{invalid');
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.local\/bin\/bank/m);
  assert.match(r.stdout, /^conflict ~\/\.config\/opencode\/opencode\.json/m);
  assert.equal(readFileSync(join(home, '.local/bin/bank'), 'utf8'), 'custom-cli');
  assert.equal(readFileSync(ocJson, 'utf8'), '{invalid');
});

test('setup: failing final bank check reports findings and exits 1', () => {
  const home = tmp(); seedPinnedPstack(home);
  mkdirSync(join(home, 'bank/knowledge/global'), { recursive: true });
  writeFileSync(join(home, 'bank/knowledge/global/broken.md'), 'no frontmatter\n');
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /knowledge\/global\/broken\.md: missing frontmatter/);
});

test('global instructions: links both CLIs to prompts/global/CLAUDE.md and is idempotent', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude/CLAUDE.md');
  const geminiMd = join(home, '.gemini/GEMINI.md');
  const target = join(ROOT_DIR, 'prompts/global/CLAUDE.md');
  mkdirSync(join(home, '.gemini'), { recursive: true });
  const env = claudeEnv(home);

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /\[Global Instructions\]/);
  assert.match(dry.stdout, /^would create ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.match(dry.stdout, /^would create ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(existsSync(claudeMd), false);
  assert.equal(existsSync(geminiMd), false);

  const first = run(env, 'setup');
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(lstatSync(claudeMd).isSymbolicLink());
  assert.ok(lstatSync(geminiMd).isSymbolicLink());
  assert.equal(realpathSync(claudeMd), realpathSync(target));
  assert.equal(realpathSync(geminiMd), realpathSync(target));
  assert.equal(existsSync(join(home, 'bank/config/CLAUDE.md')), false);

  const second = run(env, 'setup');
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /^ok ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.match(second.stdout, /^ok ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
});

test('global instructions: relinks a link to the bank file, never seeds the bank', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude/CLAUDE.md');
  const geminiMd = join(home, '.gemini/GEMINI.md');
  const bankMd = join(home, 'bank/config/CLAUDE.md');
  const target = join(ROOT_DIR, 'prompts/global/CLAUDE.md');
  mkdirSync(join(home, 'bank/config'), { recursive: true });
  mkdirSync(dirname(claudeMd), { recursive: true });
  mkdirSync(dirname(geminiMd), { recursive: true });
  writeFileSync(bankMd, 'bank content\n');
  symlinkSync(bankMd, claudeMd);
  symlinkSync(bankMd, geminiMd);
  const env = claudeEnv(home);

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would relink ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.match(dry.stdout, /^would relink ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(readlinkSync(claudeMd), bankMd);

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^relinked ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.match(r.stdout, /^relinked ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(realpathSync(claudeMd), realpathSync(target));
  assert.equal(realpathSync(geminiMd), realpathSync(target));
  assert.equal(readFileSync(bankMd, 'utf8'), 'bank content\n');
});

test('global instructions: conflict on a real file leaves it unchanged', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude/CLAUDE.md');
  const geminiMd = join(home, '.gemini/GEMINI.md');
  mkdirSync(dirname(claudeMd), { recursive: true });
  mkdirSync(dirname(geminiMd), { recursive: true });
  writeFileSync(claudeMd, 'claude local\n');
  writeFileSync(geminiMd, 'gemini local\n');
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.match(r.stdout, /^conflict ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(lstatSync(claudeMd).isSymbolicLink(), false);
  assert.equal(readFileSync(claudeMd, 'utf8'), 'claude local\n');
  assert.equal(readFileSync(geminiMd, 'utf8'), 'gemini local\n');
  assert.equal(existsSync(join(home, 'bank/config/CLAUDE.md')), false);
});

test('global instructions: skips Gemini when ~/.gemini is absent', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude/CLAUDE.md');
  const target = join(ROOT_DIR, 'prompts/global/CLAUDE.md');
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^skipped ~\/\.gemini\/GEMINI\.md/m);
  assert.equal(realpathSync(claudeMd), realpathSync(target));
  assert.equal(existsSync(join(home, '.gemini')), false);
});

test('global instructions: relinks a dangling bank link spelled through a symlinked parent', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude/CLAUDE.md');
  const bankMd = join(home, 'bank/config/CLAUDE.md');
  const target = join(ROOT_DIR, 'prompts/global/CLAUDE.md');
  mkdirSync(join(home, 'bank/config'), { recursive: true });
  mkdirSync(dirname(claudeMd), { recursive: true });
  writeFileSync(bankMd, 'bank content\n');
  symlinkSync(realpathSync(bankMd), claudeMd);
  rmSync(bankMd);
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^relinked ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(realpathSync(claudeMd), realpathSync(target));
});

test('global instructions: conflict on foreign symlink leaves link unchanged', () => {
  const home = tmp(); seedPinnedPstack(home);
  const geminiMd = join(home, '.gemini/GEMINI.md');
  const foreign = join(tmp(), 'other.md');
  mkdirSync(dirname(geminiMd), { recursive: true });
  writeFileSync(foreign, 'foreign\n');
  symlinkSync(foreign, geminiMd);
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(realpathSync(geminiMd), realpathSync(foreign));
});

test('global instructions: 2-hop symlink chain reports conflict and leaves link unchanged', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude/CLAUDE.md');
  const geminiMd = join(home, '.gemini/GEMINI.md');
  const target = join(ROOT_DIR, 'prompts/global/CLAUDE.md');
  mkdirSync(dirname(claudeMd), { recursive: true });
  mkdirSync(dirname(geminiMd), { recursive: true });
  symlinkSync(target, claudeMd);
  symlinkSync(claudeMd, geminiMd);
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok ~\/\.claude\/CLAUDE\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.match(r.stdout, /^conflict ~\/\.gemini\/GEMINI\.md -> <repo>\/prompts\/global\/CLAUDE\.md$/m);
  assert.equal(readlinkSync(geminiMd), claudeMd);
});

test('opencode setup: links bank-session-handle and idempotently registers ./bank-session-handle in cli.json when present', () => {
  const home = tmp(); seedPinnedPstack(home);
  const ocDir = join(home, '.config/opencode');
  const cliJson = join(ocDir, 'cli.json');
  const linkPath = join(ocDir, 'bank-session-handle');
  mkdirSync(ocDir, { recursive: true });
  const env = claudeEnv(home);

  const noCli = run(env, 'setup');
  assert.equal(noCli.status, 0, noCli.stdout + noCli.stderr);
  assert.ok(lstatSync(linkPath).isSymbolicLink());
  assert.equal(realpathSync(linkPath), realpathSync(join(ROOT_DIR, 'adapters/opencode/session-handle')));
  assert.equal(existsSync(cliJson), false, 'must not create cli.json when absent');

  const initial = { $schema: 'https://opencode.ai/v2/cli.json', plugins: ['./statusline'], theme: { name: 'matrix' } };
  writeFileSync(cliJson, JSON.stringify(initial, null, 2) + '\n');

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would update ~\/\.config\/opencode\/cli\.json$/m);
  assert.deepEqual(JSON.parse(readFileSync(cliJson, 'utf8')), initial);

  const first = run(env, 'setup');
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /^updated ~\/\.config\/opencode\/cli\.json$/m);
  const updated = JSON.parse(readFileSync(cliJson, 'utf8'));
  assert.deepEqual(updated, { ...initial, plugins: ['./statusline', './bank-session-handle'] });

  const before = readFileSync(cliJson, 'utf8');
  const second = run(env, 'setup');
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /^ok ~\/\.config\/opencode\/cli\.json$/m);
  assert.equal(readFileSync(cliJson, 'utf8'), before);

  writeFileSync(cliJson, '{bad');
  const bad = run(env, 'setup');
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /^conflict ~\/\.config\/opencode\/cli\.json$/m);
  assert.equal(readFileSync(cliJson, 'utf8'), '{bad');
});

test('opencode setup: removes dangling framework command links, --dry would remove and changes nothing', () => {
  const home = tmp(); seedPinnedPstack(home);
  const cmds = join(home, '.config/opencode/commands');
  mkdirSync(cmds, { recursive: true });
  const current = join(cmds, 'gone-current.md'), legacy = join(cmds, 'gone-legacy.md');
  symlinkSync(join(ROOT_DIR, 'prompts', 'commands', 'gone-current', 'SKILL.md'), current);
  symlinkSync(join(ROOT_DIR, 'commands', 'gone-legacy', 'SKILL.md'), legacy);
  const env = claudeEnv(home);

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove ~\/\.config\/opencode\/commands\/gone-current\.md$/m);
  assert.match(dry.stdout, /^would remove ~\/\.config\/opencode\/commands\/gone-legacy\.md$/m);
  assert.ok(lstatSync(current).isSymbolicLink(), 'dry must leave the current-layout link');
  assert.ok(lstatSync(legacy).isSymbolicLink(), 'dry must leave the legacy-layout link');

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^removed ~\/\.config\/opencode\/commands\/gone-current\.md$/m);
  assert.match(r.stdout, /^removed ~\/\.config\/opencode\/commands\/gone-legacy\.md$/m);
  assert.throws(() => lstatSync(current), { code: 'ENOENT' });
  assert.throws(() => lstatSync(legacy), { code: 'ENOENT' });
});

test('opencode setup: dangling foreign command link, live foreign link and regular file stay', () => {
  const home = tmp(); seedPinnedPstack(home);
  const cmds = join(home, '.config/opencode/commands');
  mkdirSync(cmds, { recursive: true });
  const foreignGone = join(tmp(), 'gone-foreign.md');
  const foreignLive = join(tmp(), 'live-foreign.md');
  writeFileSync(foreignLive, '# foreign\n');
  const dangling = join(cmds, 'foreign-dangling.md');
  const live = join(cmds, 'foreign-live.md');
  const file = join(cmds, 'user-file.md');
  symlinkSync(foreignGone, dangling);
  symlinkSync(foreignLive, live);
  writeFileSync(file, 'user command\n');
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readlinkSync(dangling), foreignGone);
  assert.equal(realpathSync(live), realpathSync(foreignLive));
  assert.equal(readFileSync(file, 'utf8'), 'user command\n');
});

/** @param {Record<string, string>} env @param {number} count */
function runConcurrentSetup(env, count) {
  const waitEnv = { ...env, BANK_SETUP_LOCK_WAIT_MS: '600000' };
  return Promise.all(Array.from({ length: count }, () => spawnProc(process.execPath, [SCRIPT, 'setup'], { env: waitEnv }).done.then(r => ({ code: r.code, out: r.out + r.err }))));
}

test('concurrent bank setup removes archived skill links and dangling agent links without race errors while preserving foreign files', async () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeSkills = join(home, '.claude', 'skills');
  const agySkills = join(home, '.gemini', 'config', 'skills');
  const ocAgents = join(home, '.config', 'opencode', 'agents');
  mkdirSync(claudeSkills, { recursive: true });
  mkdirSync(agySkills, { recursive: true });
  mkdirSync(ocAgents, { recursive: true });

  const foreignTarget = join(tmp(), 'foreign-dir');
  mkdirSync(foreignTarget, { recursive: true });
  const foreignAgentTarget = join(tmp(), 'foreign-agent.md');
  writeFileSync(foreignAgentTarget, '# foreign\n');

  for (let i = 0; i < 15; i++) {
    symlinkSync(join(ROOT_DIR, 'prompts', 'skills', 'orchestration', `gone-skill-${i}`), join(claudeSkills, `gone-skill-${i}`));
    symlinkSync(join(ROOT_DIR, 'prompts', 'skills', 'orchestration', `gone-skill-${i}`), join(agySkills, `gone-skill-${i}`));
    symlinkSync(join(ROOT_DIR, 'prompts', 'agents', `gone-agent-${i}.md`), join(ocAgents, `gone-agent-${i}.md`));
  }
  const claudeForeign = join(claudeSkills, 'keep-foreign');
  const claudeUserFile = join(claudeSkills, 'keep-user.txt');
  const ocForeign = join(ocAgents, 'keep-foreign.md');
  const ocUserFile = join(ocAgents, 'keep-user.md');
  symlinkSync(foreignTarget, claudeForeign);
  writeFileSync(claudeUserFile, 'user-skill-data');
  symlinkSync(foreignAgentTarget, ocForeign);
  writeFileSync(ocUserFile, 'user-agent-data');

  const runs = await runConcurrentSetup(claudeEnv(home), 6);
  for (const r of runs) assert.equal(r.code, 0, r.out);

  for (let i = 0; i < 15; i++) {
    assert.throws(() => lstatSync(join(claudeSkills, `gone-skill-${i}`)), { code: 'ENOENT' });
    assert.throws(() => lstatSync(join(agySkills, `gone-skill-${i}`)), { code: 'ENOENT' });
    assert.throws(() => lstatSync(join(ocAgents, `gone-agent-${i}.md`)), { code: 'ENOENT' });
  }
  assert.equal(realpathSync(claudeForeign), realpathSync(foreignTarget));
  assert.equal(readFileSync(claudeUserFile, 'utf8'), 'user-skill-data');
  assert.equal(realpathSync(ocForeign), realpathSync(foreignAgentTarget));
  assert.equal(readFileSync(ocUserFile, 'utf8'), 'user-agent-data');
});

test('concurrent bank setup relinks stale framework skills and legacy global instructions without false conflicts', async () => {
  const home = tmp(); seedPinnedPstack(home);
  const env = claudeEnv(home);
  const claudeSkills = join(home, '.claude', 'skills');
  const agySkills = join(home, '.gemini', 'config', 'skills');
  mkdirSync(claudeSkills, { recursive: true });
  mkdirSync(agySkills, { recursive: true });

  const skills = frameworkSkills();
  for (const [name] of skills) {
    symlinkSync(join(ROOT_DIR, 'agent-skills', name), join(claudeSkills, name));
    symlinkSync(join(ROOT_DIR, 'agent-skills', name), join(agySkills, name));
  }
  const bankMd = join(home, 'bank', 'config', 'CLAUDE.md');
  const claudeMd = join(home, '.claude', 'CLAUDE.md');
  const geminiMd = join(home, '.gemini', 'GEMINI.md');
  symlinkSync(bankMd, claudeMd);
  symlinkSync(bankMd, geminiMd);

  const runs = await runConcurrentSetup(env, 6);
  for (const r of runs) {
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /^conflict /m, r.out);
  }

  const targetMd = realpathSync(join(ROOT_DIR, 'prompts', 'global', 'CLAUDE.md'));
  assert.equal(realpathSync(claudeMd), targetMd);
  assert.equal(realpathSync(geminiMd), targetMd);
  for (const [name, dir] of skills) {
    assert.equal(realpathSync(join(claudeSkills, name)), realpathSync(dir));
    assert.equal(realpathSync(join(agySkills, name)), realpathSync(dir));
  }
});

test('concurrent bank setup never overwrites a user file or directory at a managed link path', async () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeMd = join(home, '.claude', 'CLAUDE.md');
  mkdirSync(dirname(claudeMd), { recursive: true });
  writeFileSync(claudeMd, 'my custom claude instructions\n');
  const [firstSkill] = frameworkSkills()[0];
  const userSkillDir = join(home, '.claude', 'skills', firstSkill);
  mkdirSync(userSkillDir, { recursive: true });
  writeFileSync(join(userSkillDir, 'keep.txt'), 'user-dir-data');

  const runs = await runConcurrentSetup(claudeEnv(home), 4);
  for (const r of runs) {
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /^conflict ~\/\.claude\/CLAUDE\.md/m, r.out);
    assert.match(r.out, new RegExp(`^conflict ~/\\.claude/skills/${firstSkill}`, 'm'), r.out);
  }
  assert.equal(lstatSync(claudeMd).isSymbolicLink(), false);
  assert.equal(readFileSync(claudeMd, 'utf8'), 'my custom claude instructions\n');
  assert.equal(lstatSync(userSkillDir).isDirectory(), true);
  assert.equal(readFileSync(join(userSkillDir, 'keep.txt'), 'utf8'), 'user-dir-data');
});

/** @param {string} lockDir @param {number | null} releaseAfterMs */
function holdLockInChild(lockDir, releaseAfterMs) {
  const lockModUrl = new URL('../../infra/lock.mjs', import.meta.url).href;
  const code = `
    import { takeLock, lockToken, releaseLock } from ${JSON.stringify(lockModUrl)};
    const dir = ${JSON.stringify(lockDir)};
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
  return new Promise((resolve, reject) => {
    const child = spawnProc(process.execPath, ['--input-type=module', '-e', code], { stdio: ['pipe', 'pipe', 'pipe'] });
    child.waitFor(/LOCKED\n/).then(() => resolve({ release: () => { child.stdin?.end(); return child.done; }, exited: child.done }), reject);
  });
}

test('bank setup waits past BANK_LOCK_WAIT_MS using setup lock wait timeout and removes empty setup-lock', async () => {
  const home = tmp(); seedPinnedPstack(home);
  const lockDir = join(home, '.config', 'luna-bank', 'setup-lock');
  const holder = await holdLockInChild(lockDir, 250);
  const env = claudeEnv(home, { extra: { BANK_LOCK_WAIT_MS: '50' } });
  const r = await spawnProc(process.execPath, [SCRIPT, 'setup'], { env }).done.then(x => ({ code: x.code, out: x.out + x.err }));
  await holder.exited;
  assert.equal(r.code, 0, r.out);
  assert.equal(existsSync(lockDir), false);

  const blocker = await holdLockInChild(lockDir, null);
  try {
    const failEnv = claudeEnv(home, { extra: { BANK_SETUP_LOCK_WAIT_MS: '50' } });
    const rFail = await spawnProc(process.execPath, [SCRIPT, 'setup'], { env: failEnv }).done.then(x => ({ code: x.code, out: x.out + x.err }));
    assert.notEqual(rFail.code, 0, rFail.out);
    assert.match(rFail.out, /bank setup: lock held by another writer/);
  } finally {
    await blocker.release();
  }
});

const dirFiles = /** @returns {string[]} */ (/** @type {string} */ d, rel = '') => readdirSync(join(d, rel), { withFileTypes: true }).flatMap(e => e.isDirectory() ? dirFiles(d, join(rel, e.name)) : [join(rel, e.name)]).sort();

/** @param {string} d @returns {Record<string, string>} */
const snapshot = d => Object.fromEntries(dirFiles(d).map(f => [f, readFileSync(join(d, f), 'utf8')]));

test('setup deploys every repo guard folder to the bank file for file, drops extra files, prunes a guard deployed before tracking, keeps user-created guards, is idempotent', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank');
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  mkdirSync(join(bank, 'guards/global/host-load-block'), { recursive: true });
  writeFileSync(join(bank, 'guards/global/host-load-block/GUARD.md'), 'stale\n');
  writeFileSync(join(bank, 'guards/global/host-load-block/extra.txt'), 'extra\n');
  const stale = putGuard(bank, 'global', 'auto-mode-override', { fm: { fact: 'f', parent: 'bug' } });
  const kept = [putGuard(bank, 'global', 'user-made', { fm: { fact: 'f', parent: 'bug' } }), putGuard(bank, 'other-scope', 'bank-kept', { fm: { fact: 'f', parent: 'bug' } })];
  const keptBefore = kept.map(snapshot);
  const env = claudeEnv(home);
  const first = run(env, 'setup'); assert.equal(first.status, 0, first.stdout + first.stderr);
  for (const [scope, id] of [['global', 'host-load-block'], ['global', 'tool-cap-warn']]) {
    const src = join(ROOT_DIR, 'guards', scope, id), dest = join(bank, 'guards', scope, id);
    assert.deepEqual(dirFiles(dest), dirFiles(src), `${scope}/${id} file list`);
    for (const f of dirFiles(src)) assert.ok(readFileSync(join(src, f)).equals(readFileSync(join(dest, f))), `${scope}/${id}/${f}`);
  }
  assert.deepEqual(first.stdout.match(/^removed .*guards\/.*$/gm), ['removed <bank>/guards/global/auto-mode-override']);
  assert.throws(() => lstatSync(stale), { code: 'ENOENT' });
  assert.deepEqual(kept.map(snapshot), keptBefore);
  const probe = join(bank, 'guards/global/tool-cap-warn/GUARD.md'), before = statSync(probe).mtimeMs;
  const second = run(env, 'setup'); assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(second.stdout, /^(created|updated|removed) .*guards\//m);
  assert.equal(statSync(probe).mtimeMs, before);
  assert.deepEqual(kept.map(snapshot), keptBefore);
});

test('setup prunes a guard it recorded as deployed once the repo drops it, and keeps a guard the user creates later under a retired or pruned id', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank'), record = join(bank, 'guards/.deployed.json'), env = claudeEnv(home);
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  const first = run(env, 'setup'); assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(existsSync(record), 'setup records what it deployed');
  const deployed = JSON.parse(readFileSync(record, 'utf8'));
  assert.ok(deployed.includes('global/tool-cap-warn'));
  writeFileSync(record, JSON.stringify([...deployed, 'global/dropped']));
  const dropped = putGuard(bank, 'global', 'dropped', { fm: { fact: 'f', parent: 'bug' } });
  const second = run(env, 'setup'); assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /^removed <bank>\/guards\/global\/dropped$/m);
  assert.equal(existsSync(dropped), false);
  assert.deepEqual(JSON.parse(readFileSync(record, 'utf8')), deployed);
  const mine = ['dropped', 'auto-mode-override'].map(id => putGuard(bank, 'global', id, { fm: { fact: 'f', parent: 'bug' } }));
  const third = run(env, 'setup'); assert.equal(third.status, 0, third.stdout + third.stderr);
  assert.doesNotMatch(third.stdout, /^removed .*guards\//m);
  assert.deepEqual(mine.map(d => existsSync(join(d, 'GUARD.md'))), [true, true]);
});

test('setup with an unreadable deploy record reports a conflict, exits 1, prunes nothing and leaves the record as it is', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank'), record = join(bank, 'guards/.deployed.json');
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  const old = putGuard(bank, 'global', 'auto-mode-override', { fm: { fact: 'f', parent: 'bug' } });
  const broken = '<<<<<<< HEAD\n["global/dropped"]\n';
  writeFileSync(record, broken);
  const r = run(claudeEnv(home), 'setup');
  assert.match(r.stdout, /^conflict <bank>\/guards\/\.deployed\.json$/m);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^created <bank>\/guards\/global\/tool-cap-warn$/m);
  assert.doesNotMatch(r.stdout, /^removed .*guards\//m);
  assert.ok(existsSync(old));
  assert.equal(readFileSync(record, 'utf8'), broken);
});

test('setup --dry reports would remove only for a guard setup deployed, deletes nothing and writes no deploy record', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank');
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  putGuard(bank, 'global', 'auto-mode-override', { fm: { fact: 'f', parent: 'bug' } });
  putGuard(bank, 'global', 'user-made', { fm: { fact: 'f', parent: 'bug' } });
  const before = snapshot(join(bank, 'guards'));
  const dry = run(claudeEnv(home), 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.deepEqual(dry.stdout.match(/^would remove .*guards\/.*$/gm), ['would remove <bank>/guards/global/auto-mode-override']);
  assert.deepEqual(snapshot(join(bank, 'guards')), before);
});

test('setup refuses to deploy through a symlinked bank guard scope: conflict, exit 1, link and target untouched', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank'), target = tmp(), scope = join(bank, 'guards/global');
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  mkdirSync(join(bank, 'guards'), { recursive: true });
  mkdirSync(join(target, 'host-load-block'));
  writeFileSync(join(target, 'host-load-block/GUARD.md'), 'mine\n');
  symlinkSync(target, scope, 'dir');
  const before = snapshot(target);
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict <bank>\/guards\/global\/host-load-block$/m);
  assert.match(r.stdout, /^conflict <bank>\/guards\/global\/tool-cap-warn$/m);
  assert.equal(readlinkSync(scope), target);
  assert.deepEqual(snapshot(target), before);
});

test('setup refuses to replace a symlinked bank guard folder: conflict, exit 1, link and target untouched, sibling guards still deploy', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank'), target = tmp(), folder = join(bank, 'guards/global/host-load-block');
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  mkdirSync(dirname(folder), { recursive: true });
  writeFileSync(join(target, 'GUARD.md'), 'mine\n');
  symlinkSync(target, folder, 'dir');
  const before = snapshot(target);
  const env = claudeEnv(home);
  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 1, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^conflict <bank>\/guards\/global\/host-load-block$/m);
  assert.equal(existsSync(join(bank, 'guards/global/tool-cap-warn')), false);
  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict <bank>\/guards\/global\/host-load-block$/m);
  assert.match(r.stdout, /^created <bank>\/guards\/global\/tool-cap-warn$/m);
  assert.equal(readlinkSync(folder), target);
  assert.deepEqual(snapshot(target), before);
});

test('setup treats a symlinked bank guards root as a conflict even when its copies match, and prunes nothing through it', () => {
  const home = tmp(); seedPinnedPstack(home);
  const bank = join(home, 'bank'), store = tmp(), target = join(store, 'guards'), root = join(bank, 'guards');
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  cpSync(join(ROOT_DIR, 'guards'), target, { recursive: true });
  putGuard(store, 'global', 'auto-mode-override', { fm: { fact: 'f', parent: 'bug' } });
  symlinkSync(target, root, 'dir');
  const before = snapshot(target);
  const r = run(claudeEnv(home), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict <bank>\/guards\/global\/host-load-block$/m);
  assert.doesNotMatch(r.stdout, /^removed /m);
  assert.equal(readlinkSync(root), target);
  assert.deepEqual(snapshot(target), before);
});

for (const { linked, link, guard, siblings } of [
  { linked: 'guard folder', link: 'guards/global/host-load-block', guard: '', siblings: 'created' },
  { linked: 'scope', link: 'guards/global', guard: 'host-load-block', siblings: 'conflict' },
]) {
  test(`setup reports a conflict, not a crash, when a symlinked bank ${linked} holds a dangling GUARD.md; sibling guards are ${siblings}`, () => {
    const home = tmp(); seedPinnedPstack(home);
    const bank = join(home, 'bank'), target = tmp(), path = join(bank, link), dangling = join(target, guard, 'GUARD.md');
    mkdirSync(join(bank, 'rules/global'), { recursive: true });
    mkdirSync(dirname(path), { recursive: true });
    cpSync(join(ROOT_DIR, 'guards/global/host-load-block'), join(target, guard), { recursive: true });
    rmSync(dangling);
    symlinkSync(join(target, 'gone.md'), dangling);
    symlinkSync(target, path, 'dir');
    const before = dirFiles(target);
    const r = run(claudeEnv(home), 'setup');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /^conflict <bank>\/guards\/global\/host-load-block$/m);
    assert.match(r.stdout, new RegExp(`^${siblings} <bank>/guards/global/tool-cap-warn$`, 'm'));
    assert.equal(readlinkSync(path), target);
    assert.equal(readlinkSync(dangling), join(target, 'gone.md'));
    assert.deepEqual(dirFiles(target), before);
  });
}
