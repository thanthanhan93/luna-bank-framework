import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, lstatSync, symlinkSync, readlinkSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT_DIR } from './setup-helpers.mjs';
import { tmp as kitTmp, BASE, mkEnv, runEnv } from '../../testkit.mjs';

const tmp = () => kitTmp('uninstall-t-');
const mk = mkEnv, run = runEnv;
/** @param {string} dir @param {string} log @param {string} [listOut] */
const stubClaude = (dir, log, listOut = 'luna-bank@luna-bank') => {
  mkdirSync(dir, { recursive: true });
  const f = join(dir, 'claude');
  writeFileSync(f, `#!/bin/sh\necho "$@" >> ${log}\n[ "$1 $2" = "plugin list" ] && echo "${listOut}"\n[ "$1 $2 $3" = "plugin marketplace list" ] && echo "${listOut}"\nexit 0\n`);
  chmodSync(f, 0o755);
};

test('setup then uninstall removes only the agy luna-bank hook entry; orca-status stays, dry run changes nothing', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt'));
  const file = join(home, '.gemini/config/hooks.json'); mkdirSync(join(home, '.gemini/config'), { recursive: true });
  const other = { PreInvocation: [{ command: 'orca-status' }] };
  writeFileSync(file, JSON.stringify({ 'orca-status': other }));
  const env = mk(home, {}, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);
  assert.ok(JSON.parse(readFileSync(file, 'utf8'))['luna-bank']);
  const installed = readFileSync(file, 'utf8');
  const dry = run(env, 'uninstall', '--dry'); assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove .*hooks\.json luna-bank$/m);
  assert.equal(readFileSync(file, 'utf8'), installed);
  const r = run(env, 'uninstall'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { 'orca-status': other });
});

test('setup then uninstall removes bank-session-handle link and ./bank-session-handle from cli.json; other keys and plugins stay, dry run changes nothing', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt'));
  const oc = join(home, '.config/opencode');
  const cliJson = join(oc, 'cli.json');
  const handleLink = join(oc, 'bank-session-handle');
  mkdirSync(oc, { recursive: true });
  const initial = { $schema: 'https://opencode.ai/v2/cli.json', plugins: ['./statusline', { package: 'other' }], theme: { name: 'matrix' } };
  writeFileSync(cliJson, JSON.stringify(initial, null, 2) + '\n');

  const env = mk(home, {}, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);
  assert.ok(lstatSync(handleLink).isSymbolicLink());
  assert.deepEqual(JSON.parse(readFileSync(cliJson, 'utf8')).plugins, ['./statusline', { package: 'other' }, './bank-session-handle']);

  const installed = readFileSync(cliJson, 'utf8');
  const dry = run(env, 'uninstall', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove .*bank-session-handle$/m);
  assert.match(dry.stdout, /^would remove .*cli\.json \.\/bank-session-handle$/m);
  assert.ok(lstatSync(handleLink).isSymbolicLink());
  assert.equal(readFileSync(cliJson, 'utf8'), installed);

  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(handleLink));
  assert.deepEqual(JSON.parse(readFileSync(cliJson, 'utf8')), initial);

  const r2 = run(env, 'uninstall');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.doesNotMatch(r2.stdout, /bank-session-handle/);
});

test('setup then uninstall removes symlinks and runs plugin uninstall; bank data kept', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`);

  const rSetup = run(env, 'setup');
  assert.equal(rSetup.status, 0, rSetup.stdout + rSetup.stderr);

  const foreignReal = join(tmp(), 'foreign.txt');
  writeFileSync(foreignReal, 'stay');
  const foreignClaudeSkill = join(home, '.claude/skills/foreign');
  spawnSync('ln', ['-s', foreignReal, foreignClaudeSkill]);

  const foreignCli = join(home, '.local/bin/other');
  writeFileSync(foreignCli, 'cli');

  const rUn = run(env, 'uninstall');
  assert.equal(rUn.status, 0, rUn.stdout + rUn.stderr);

  assert.equal(existsSync(join(home, '.local/bin/bank')), false);
  assert.equal(existsSync(join(home, '.config/luna-bank/framework')), false);
  assert.equal(existsSync(join(home, '.config/luna-bank/bank')), false);
  assert.equal(existsSync(join(home, '.claude/skills/curate')), false);
  assert.equal(existsSync(join(home, '.claude/rules/bank')), false);
  assert.throws(() => lstatSync(join(home, '.agents/playbooks/bank.md')));
  assert.equal(existsSync(join(home, '.claude/agents/curate-extractor.md')), false);
  assert.equal(existsSync(join(home, '.config/opencode/plugins/memory-bank.js')), false);
  for (const cmd of ['curate', 'log', 'handoff']) {
    assert.equal(existsSync(join(home, '.claude/skills', cmd)), false, `claude ${cmd}`);
    assert.equal(existsSync(join(home, '.config/opencode/commands', `${cmd}.md`)), false, `opencode ${cmd}`);
  }

  assert.ok(existsSync(foreignClaudeSkill));
  assert.ok(existsSync(foreignCli));
  assert.match(rUn.stdout, /skip .*\.claude\/skills\/foreign/);

  assert.ok(existsSync(join(home, 'bank/rules/global')));

  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /plugin uninstall luna-bank@luna-bank/);
  assert.match(calls, /plugin marketplace remove luna-bank/);

  const r2 = run(env, 'uninstall');
  assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /^removed /m);
});

test('--dry removes nothing', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log);
  const env = mk(home, {}, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);

  const r = run(env, 'uninstall', '--dry');
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /would remove/);
  assert.ok(existsSync(join(home, '.local/bin/bank')));
  assert.ok(existsSync(join(home, '.claude/skills/curate')));
});

test('plugin not installed: uninstall skips claude plugin commands and exits 0', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log, 'other-plugin');
  const env = mk(home, {}, `${sd}:${BASE}`);
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /uninstall|marketplace remove/);
});

const skillEnv = (extra = {}) => {
  const home = tmp(), sd = join(tmp(), 's'), bank = tmp();
  stubClaude(sd, join(tmp(), 'l.txt'), 'other-plugin');
  mkdirSync(join(bank, 'skills/global/mine'), { recursive: true });
  writeFileSync(join(bank, 'skills/global/mine/SKILL.md'), '---\nname: mine\ndescription: "Use when testing uninstall."\nsource: user 2026-10-31 "test"\ncreated: 2026-10-31\n---\nbody\n');
  return { home, bank, env: mk(home, { MEMORY_BANK: bank, ...extra }, `${sd}:${BASE}`) };
};

test('uninstall removes bank skill links in CLAUDE_CONFIG_DIR/skills', () => {
  const cfg = tmp(), { home, env } = skillEnv({ CLAUDE_CONFIG_DIR: cfg });
  assert.equal(run(env, 'skills-sync').status, 0);
  assert.ok(lstatSync(join(cfg, 'skills/mine')).isSymbolicLink());
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(join(cfg, 'skills/mine')), false);
  assert.match(r.stdout, new RegExp(`removed ${join(cfg, 'skills/mine')}\n`));
  assert.equal(existsSync(join(home, '.claude/skills')), false);
});

test('uninstall removes a dangling bank skill link', () => {
  const cfg = tmp(), { env, bank } = skillEnv({ CLAUDE_CONFIG_DIR: cfg });
  assert.equal(run(env, 'skills-sync').status, 0);
  rmSync(join(bank, 'skills/global/mine'), { recursive: true });
  assert.equal(existsSync(join(cfg, 'skills/mine')), false);
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(join(cfg, 'skills/mine')));
  assert.match(r.stdout, /removed .*skills\/mine/);
});

test('uninstall keeps a foreign skill link and a real dir', () => {
  const cfg = tmp(), { env } = skillEnv({ CLAUDE_CONFIG_DIR: cfg });
  const foreign = join(tmp(), 'f'); mkdirSync(foreign);
  mkdirSync(join(cfg, 'skills/realdir'), { recursive: true });
  symlinkSync(foreign, join(cfg, 'skills/foreignlink'));
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(join(cfg, 'skills/foreignlink')).isSymbolicLink());
  assert.ok(existsSync(join(cfg, 'skills/realdir')));
  assert.match(r.stdout, /skip .*skills\/foreignlink/);
  assert.match(r.stdout, /skip .*skills\/realdir/);
});

test('uninstall without CLAUDE_CONFIG_DIR cleans HOME/.claude/skills, one line per entry', () => {
  const { home, env } = skillEnv();
  assert.equal(run(env, 'skills-sync').status, 0);
  const foreign = join(tmp(), 'f'); mkdirSync(foreign);
  symlinkSync(foreign, join(home, '.claude/skills/foreignlink'));
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(join(home, '.claude/skills/mine')), false);
  const lines = /** @type {string} */ (r.stdout).split('\n');
  assert.equal(lines.filter(l => /skills\/mine$/.test(l)).length, 1);
  assert.equal(lines.filter(l => /skills\/foreignlink$/.test(l)).length, 1);
});

test('uninstall still removes framework skill links under HOME/.claude/skills', () => {
  const cfg = tmp(), { home, env: setupEnv } = skillEnv();
  const s = run(setupEnv, 'setup');
  assert.equal(s.status, 0, s.stdout + s.stderr);
  assert.ok(lstatSync(join(home, '.claude/skills/curate')).isSymbolicLink());
  const r = run({ ...setupEnv, CLAUDE_CONFIG_DIR: cfg }, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(join(home, '.claude/skills/curate')), false);
});

const playbookSetup = () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  stubClaude(sd, log, 'other-plugin');
  return { home, env: mk(home, {}, `${sd}:${BASE}`), playbook: join(home, '.agents/playbooks/bank.md') };
};

test('uninstall removes the pstack bank playbook link created by setup', () => {
  const { env, playbook } = playbookSetup();
  assert.equal(run(env, 'setup').status, 0);
  assert.ok(lstatSync(playbook).isSymbolicLink());
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(playbook));
  assert.match(r.stdout, /removed .*\.agents\/playbooks\/bank\.md/);
});

test('uninstall keeps a regular file at the pstack bank playbook path', () => {
  const { env, playbook } = playbookSetup();
  mkdirSync(join(playbook, '..'), { recursive: true });
  writeFileSync(playbook, 'user playbook');
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(playbook, 'utf8'), 'user playbook');
  assert.match(r.stdout, /skip .*\.agents\/playbooks\/bank\.md/);
});

test('uninstall keeps a foreign symlink at the pstack bank playbook path', () => {
  const { env, playbook } = playbookSetup();
  const foreign = join(tmp(), 'foreign-playbook.md'); writeFileSync(foreign, 'x');
  mkdirSync(join(playbook, '..'), { recursive: true });
  symlinkSync(foreign, playbook);
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(playbook).isSymbolicLink());
  assert.equal(readlinkSync(playbook), foreign);
  assert.match(r.stdout, /skip .*\.agents\/playbooks\/bank\.md/);
});

test('uninstall removes the dangling orca playbook link into the framework and keeps a foreign one', () => {
  const { env, playbook } = playbookSetup();
  const orca = join(dirname(playbook), 'orca.md');
  mkdirSync(dirname(orca), { recursive: true });
  symlinkSync(join(ROOT_DIR, 'prompts/pstack/orca.md'), orca);
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(orca));
  assert.match(r.stdout, /removed .*\.agents\/playbooks\/orca\.md/);

  const foreign = join(tmp(), 'orca.md'); writeFileSync(foreign, 'x');
  symlinkSync(foreign, orca);
  assert.equal(run(env, 'uninstall').status, 0);
  assert.equal(readlinkSync(orca), foreign);
});

test('--dry previews the pstack bank playbook removal and leaves the link', () => {
  const { env, playbook } = playbookSetup();
  assert.equal(run(env, 'setup').status, 0);
  const r = run(env, 'uninstall', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /would remove .*\.agents\/playbooks\/bank\.md/);
  assert.ok(lstatSync(playbook).isSymbolicLink());
});

test('uninstall keeps plugin-source intact until claude plugin removal succeeds, and preserves it on failure', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt');
  mkdirSync(sd, { recursive: true });
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  const f = join(sd, 'claude');
  writeFileSync(f, [
    '#!/bin/sh',
    `echo "$@" >> ${log}`,
    '[ "$1 $2" = "plugin list" ] && echo "luna-bank@luna-bank" && exit 0',
    '[ "$1 $2 $3" = "plugin marketplace list" ] && echo "luna-bank" && exit 0',
    '[ "$1 $2" = "plugin uninstall" ] || [ "$1 $2 $3" = "plugin marketplace remove" ] && [ ! -d "$STUB_EXPECT_STAGE" ] && echo "missing-stage-dir" >&2 && exit 1',
    '[ "$STUB_FAIL_UNINSTALL" = "1" ] && [ "$1 $2" = "plugin uninstall" ] && exit 1',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(f, 0o755);

  const env = mk(home, { STUB_EXPECT_STAGE: stageDir }, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);
  assert.equal(existsSync(stageDir), true);

  const rFail = run({ ...env, STUB_FAIL_UNINSTALL: '1' }, 'uninstall');
  assert.equal(rFail.status, 1, rFail.stdout + rFail.stderr);
  assert.equal(existsSync(stageDir), true);

  const rOk = run(env, 'uninstall');
  assert.equal(rOk.status, 0, rOk.stdout + rOk.stderr);
  assert.equal(existsSync(stageDir), false);
});

test('uninstall preserves plugin-source when claude is unavailable', () => {
  const home = tmp(), sd = join(tmp(), 's'), emptyPath = tmp();
  stubClaude(sd, join(tmp(), 'l.txt'));
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');

  assert.equal(run(mk(home, {}, `${sd}:${BASE}`), 'setup').status, 0);
  assert.equal(existsSync(stageDir), true);

  const r = run(mk(home, {}, emptyPath), 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /claude not found; run:/);
  assert.equal(existsSync(stageDir), true);
});

test('uninstall preserves plugin-source and exits 1 when claude plugin list fails', () => {
  const home = tmp(), sd = join(tmp(), 's');
  mkdirSync(sd, { recursive: true });
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  const f = join(sd, 'claude');
  writeFileSync(f, [
    '#!/bin/sh',
    '[ "$STUB_FAIL_LIST" = "1" ] && [ "$1 $2" = "plugin list" ] && exit 1',
    '[ "$1 $2" = "plugin list" ] && echo "luna-bank@luna-bank" && exit 0',
    '[ "$1 $2 $3" = "plugin marketplace list" ] && echo "luna-bank" && exit 0',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(f, 0o755);

  const env = mk(home, {}, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);
  assert.equal(existsSync(stageDir), true);

  const r = run({ ...env, STUB_FAIL_LIST: '1' }, 'uninstall');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /bank uninstall: claude plugin list failed/);
  assert.equal(existsSync(stageDir), true);
});

test('uninstall preserves plugin-source and exits 1 when claude plugin marketplace list fails', () => {
  const home = tmp(), sd = join(tmp(), 's');
  mkdirSync(sd, { recursive: true });
  const stageDir = join(home, '.config', 'luna-bank', 'plugin-source');
  const f = join(sd, 'claude');
  writeFileSync(f, [
    '#!/bin/sh',
    '[ "$STUB_FAIL_MKTS" = "1" ] && [ "$1 $2 $3" = "plugin marketplace list" ] && exit 1',
    '[ "$1 $2" = "plugin list" ] && echo "other-plugin" && exit 0',
    '[ "$1 $2 $3" = "plugin marketplace list" ] && echo "luna-bank" && exit 0',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(f, 0o755);

  const env = mk(home, {}, `${sd}:${BASE}`);
  assert.equal(run(env, 'setup').status, 0);
  assert.equal(existsSync(stageDir), true);

  const r = run({ ...env, STUB_FAIL_MKTS: '1' }, 'uninstall');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /bank uninstall: claude plugin marketplace list failed/);
  assert.equal(existsSync(stageDir), true);
});

const roundTripEnv = (extra = {}) => {
  const home = tmp(), sd = join(tmp(), 's');
  stubClaude(sd, join(tmp(), 'l.txt'), 'other-plugin');
  return { home, env: mk(home, extra, `${sd}:${BASE}`) };
};

test('uninstall removes the CLAUDE.md and GEMINI.md global-instruction links setup made; dry run keeps them', () => {
  const { home, env } = roundTripEnv();
  mkdirSync(join(home, '.gemini'), { recursive: true });
  const claudeMd = join(home, '.claude/CLAUDE.md'), geminiMd = join(home, '.gemini/GEMINI.md');
  assert.equal(run(env, 'setup').status, 0);
  assert.ok(lstatSync(claudeMd).isSymbolicLink());
  assert.ok(lstatSync(geminiMd).isSymbolicLink());
  const dry = run(env, 'uninstall', '--dry');
  assert.match(dry.stdout, /^would remove .*\.claude\/CLAUDE\.md$/m);
  assert.match(dry.stdout, /^would remove .*\.gemini\/GEMINI\.md$/m);
  assert.ok(lstatSync(claudeMd).isSymbolicLink());
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(claudeMd));
  assert.throws(() => lstatSync(geminiMd));
});

test('uninstall keeps the user own CLAUDE.md file', () => {
  const { home, env } = roundTripEnv();
  const claudeMd = join(home, '.claude/CLAUDE.md');
  mkdirSync(join(home, '.claude'), { recursive: true });
  writeFileSync(claudeMd, '# my rules\n');
  run(env, 'setup');
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(claudeMd, 'utf8'), '# my rules\n');
  assert.match(r.stdout, /^skip .*\.claude\/CLAUDE\.md$/m);
});

test('uninstall removes git hook links, strips only the hook-chain block from a user hook, and leaves a hook that is not ours', () => {
  const { home, env } = roundTripEnv();
  const hooks = join(home, '.git-hooks');
  mkdirSync(hooks, { recursive: true });
  const userHook = '#!/bin/sh\necho mine\n';
  writeFileSync(join(hooks, 'post-commit'), userHook);
  assert.equal(run(env, 'setup').status, 0);
  assert.ok(lstatSync(join(hooks, 'post-checkout')).isSymbolicLink());
  assert.match(readFileSync(join(hooks, 'post-commit'), 'utf8'), /bank-hook-chain-start/);
  rmSync(join(hooks, 'post-merge'));
  writeFileSync(join(hooks, 'post-merge'), '#!/bin/sh\necho other\n');
  const chained = readFileSync(join(hooks, 'post-commit'), 'utf8');
  const dry = run(env, 'uninstall', '--dry');
  assert.match(dry.stdout, /^would remove .*\.git-hooks\/post-checkout$/m);
  assert.match(dry.stdout, /^would update .*\.git-hooks\/post-commit$/m);
  assert.equal(readFileSync(join(hooks, 'post-commit'), 'utf8'), chained);
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.throws(() => lstatSync(join(hooks, 'post-checkout')));
  assert.equal(readFileSync(join(hooks, 'post-commit'), 'utf8'), userHook);
  assert.equal(readFileSync(join(hooks, 'post-merge'), 'utf8'), '#!/bin/sh\necho other\n');
  assert.match(r.stdout, /^skip .*\.git-hooks\/post-merge$/m);
});

test('uninstall removes pstack-models sheets setup wrote and their opencode.json entry, keeps an edited sheet', () => {
  const { home, env } = roundTripEnv();
  const oc = join(home, '.config/opencode');
  mkdirSync(oc, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(join(oc, 'opencode.json'), JSON.stringify({ instructions: ['mine.md'] }));
  assert.equal(run(env, 'setup').status, 0);
  const claudeSheet = join(home, '.claude/pstack-models.md'), ocSheet = join(oc, 'pstack-models.md'), agySheet = join(home, '.gemini/config/pstack-models.md');
  const claudeRulesSheet = join(home, '.claude/rules/pstack-models.md');
  for (const p of [claudeSheet, ocSheet, agySheet]) assert.ok(lstatSync(p).isFile(), p);
  assert.ok(lstatSync(claudeRulesSheet).isSymbolicLink());
  assert.equal(readlinkSync(claudeRulesSheet), '../pstack-models.md');
  assert.deepEqual(JSON.parse(readFileSync(join(oc, 'opencode.json'), 'utf8')).instructions, ['mine.md', ocSheet]);
  writeFileSync(claudeSheet, readFileSync(claudeSheet, 'utf8') + 'my edit\n');
  const dry = run(env, 'uninstall', '--dry');
  assert.match(dry.stdout, /^would remove .*opencode\/pstack-models\.md$/m);
  assert.match(dry.stdout, /^would remove .*\.claude\/rules\/pstack-models\.md$/m);
  assert.ok(existsSync(ocSheet));
  assert.ok(existsSync(claudeRulesSheet));
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(ocSheet), false);
  assert.equal(existsSync(agySheet), false);
  assert.equal(existsSync(claudeRulesSheet), false);
  assert.match(readFileSync(claudeSheet, 'utf8'), /my edit/);
  assert.match(r.stdout, /^skip .*\.claude\/pstack-models\.md$/m);
  assert.deepEqual(JSON.parse(readFileSync(join(oc, 'opencode.json'), 'utf8')).instructions, ['mine.md']);
});

test('uninstall removes the Orca profile sheet symlinks setup made and keeps a hand-edited regular sheet', () => {
  const { home, env } = roundTripEnv();
  const profiles = join(home, 'Library/Application Support/orca/claude-profiles');
  const linkedHome = join(profiles, 'p-link/home'), editedHome = join(profiles, 'p-edit/home');
  mkdirSync(linkedHome, { recursive: true });
  mkdirSync(editedHome, { recursive: true });
  const edited = 'my profile sheet\n';
  writeFileSync(join(editedHome, 'pstack-models.md'), edited);
  const setup = run(env, 'setup');
  assert.equal(setup.status, 1, setup.stdout + setup.stderr);
  const link = join(linkedHome, 'pstack-models.md');
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(readlinkSync(link), join(home, '.claude/pstack-models.md'));

  const dry = run(env, 'uninstall', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove .*p-link\/home\/pstack-models\.md$/m);
  assert.match(dry.stdout, /^skip .*p-edit\/home\/pstack-models\.md$/m);
  assert.ok(lstatSync(link).isSymbolicLink());

  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^removed .*p-link\/home\/pstack-models\.md$/m);
  assert.match(r.stdout, /^skip .*p-edit\/home\/pstack-models\.md$/m);
  assert.equal(existsSync(link), false);
  assert.ok(lstatSync(join(editedHome, 'pstack-models.md')).isFile());
  assert.equal(readFileSync(join(editedHome, 'pstack-models.md'), 'utf8'), edited);
});

test('uninstall leaves a different claude rules symlink or a rules file untouched', () => {
  for (const kind of ['file', 'link']) {
    const { home, env } = roundTripEnv();
    const rulesSheet = join(home, '.claude/rules/pstack-models.md');
    mkdirSync(dirname(rulesSheet), { recursive: true });
    if (kind === 'file') writeFileSync(rulesSheet, 'my rule\n');
    else symlinkSync('/nonexistent/other', rulesSheet);
    const r = run(env, 'uninstall');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^skip .*\.claude\/rules\/pstack-models\.md$/m);
    assert.doesNotMatch(r.stdout, /^removed .*\.claude\/rules\/pstack-models\.md$/m);
    if (kind === 'file') {
      assert.equal(readFileSync(rulesSheet, 'utf8'), 'my rule\n');
    } else {
      assert.ok(lstatSync(rulesSheet).isSymbolicLink());
      assert.equal(readlinkSync(rulesSheet), '/nonexistent/other');
    }
  }
});

test('uninstall restores Orca bot memory links as real copies and keeps the bank copy', () => {
  const botsDir = tmp();
  const { home, env } = roundTripEnv({ BANK_ORCA_BOTS_DIR: botsDir });
  const bot = join(botsDir, 'orcafy');
  mkdirSync(join(bot, 'memory'), { recursive: true });
  writeFileSync(join(bot, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: ['/repos/a'], preset: 'cheap' }));
  writeFileSync(join(bot, 'MEMORY.md'), 'fact one\n');
  writeFileSync(join(bot, 'memory/topic.md'), 'topic\n');
  assert.equal(run(env, 'setup').status, 0);
  assert.ok(lstatSync(join(bot, 'MEMORY.md')).isSymbolicLink());
  assert.ok(lstatSync(join(bot, 'memory')).isSymbolicLink());
  const dry = run(env, 'uninstall', '--dry');
  assert.match(dry.stdout, /^would restore .*orcafy\/MEMORY\.md$/m);
  assert.ok(lstatSync(join(bot, 'MEMORY.md')).isSymbolicLink());
  const r = run(env, 'uninstall');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(join(bot, 'MEMORY.md')).isFile());
  assert.equal(readFileSync(join(bot, 'MEMORY.md'), 'utf8'), 'fact one\n');
  assert.ok(lstatSync(join(bot, 'memory')).isDirectory());
  assert.equal(readFileSync(join(bot, 'memory/topic.md'), 'utf8'), 'topic\n');
  assert.equal(readFileSync(join(home, 'bank/work/global/bots/orcafy/MEMORY.md'), 'utf8'), 'fact one\n');
  assert.ok(existsSync(join(bot, 'SOUL.md')));
});

/** @param {Record<string, string>} env @param {string} bot */
const setupThenUninstall = (env, bot) => {
  mkdirSync(join(bot, 'memory'), { recursive: true });
  writeFileSync(join(bot, 'MEMORY.md'), 'fact one\n');
  writeFileSync(join(bot, 'memory/topic.md'), 'topic\n');
  assert.equal(run(env, 'setup').status, 0);
  const u = run(env, 'uninstall');
  assert.equal(u.status, 0, u.stdout + u.stderr);
};

test('setup after uninstall relinks restored Orca bot memory that matches the bank copy', () => {
  const botsDir = tmp();
  const { home, env } = roundTripEnv({ BANK_ORCA_BOTS_DIR: botsDir });
  const bot = join(botsDir, 'reviewer');
  setupThenUninstall(env, bot);
  const dry = run(env, 'setup', '--dry');
  assert.match(dry.stdout, /^would relink .*reviewer\/MEMORY\.md/m);
  assert.match(dry.stdout, /^would relink .*reviewer\/memory\b/m);
  assert.ok(lstatSync(join(bot, 'MEMORY.md')).isFile());
  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const bankBot = join(home, 'bank/work/global/bots/reviewer');
  assert.equal(readlinkSync(join(bot, 'MEMORY.md')), join(bankBot, 'MEMORY.md'));
  assert.equal(readlinkSync(join(bot, 'memory')), join(bankBot, 'memory'));
  assert.equal(readFileSync(join(bot, 'MEMORY.md'), 'utf8'), 'fact one\n');
  assert.equal(readFileSync(join(bot, 'memory/topic.md'), 'utf8'), 'topic\n');
});

test('setup after uninstall keeps an edited restored Orca bot memory as a conflict and leaves it untouched', () => {
  const botsDir = tmp();
  const { home, env } = roundTripEnv({ BANK_ORCA_BOTS_DIR: botsDir });
  const bot = join(botsDir, 'reviewer');
  setupThenUninstall(env, bot);
  writeFileSync(join(bot, 'MEMORY.md'), 'fact one\nedited\n');
  writeFileSync(join(bot, 'memory/new.md'), 'new\n');
  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict .*reviewer\/MEMORY\.md/m);
  assert.match(r.stdout, /^conflict .*reviewer\/memory\b/m);
  assert.ok(lstatSync(join(bot, 'MEMORY.md')).isFile());
  assert.equal(readFileSync(join(bot, 'MEMORY.md'), 'utf8'), 'fact one\nedited\n');
  assert.ok(lstatSync(join(bot, 'memory')).isDirectory());
  assert.equal(readFileSync(join(home, 'bank/work/global/bots/reviewer/MEMORY.md'), 'utf8'), 'fact one\n');
  assert.equal(existsSync(join(home, 'bank/work/global/bots/reviewer/memory/new.md')), false);
});

test('uninstall removes empty setup-lock and CFG when empty, but preserves non-empty setup-lock', () => {
  const home = tmp(), sd = join(tmp(), 's');
  stubClaude(sd, join(tmp(), 'l.txt'));
  const cfgDir = join(home, '.config', 'luna-bank');
  const lockDir = join(cfgDir, 'setup-lock');
  const env = mk(home, {}, `${sd}:${BASE}`);

  assert.equal(run(env, 'setup').status, 0);
  const r1 = run(env, 'uninstall');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.equal(existsSync(lockDir), false);
  assert.equal(existsSync(cfgDir), false);

  mkdirSync(lockDir, { recursive: true });
  const r2 = run(env, 'uninstall');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(existsSync(lockDir), false);
  assert.equal(existsSync(cfgDir), false);

  mkdirSync(join(lockDir, 'bg.lock'), { recursive: true });
  const r3 = run(env, 'uninstall');
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.equal(existsSync(join(lockDir, 'bg.lock')), true);
  assert.equal(existsSync(cfgDir), true);
});
