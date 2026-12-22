import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, lstatSync, symlinkSync, readlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmp, run, cleanPath, claudeEnv, seedPinnedPstack, setupEnv, oldLinks, ROOT_DIR, PSTACK_PIN } from './setup-helpers.mjs';

test('framework skills link into $CLAUDE_CONFIG_DIR/skills when set', () => {
  const home = tmp(), cfg = tmp(); seedPinnedPstack(home, PSTACK_PIN, undefined, cfg);
  const r = run(claudeEnv(home, { extra: { CLAUDE_CONFIG_DIR: cfg } }), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(join(cfg, 'skills/curate')).isSymbolicLink());
  assert.ok(!existsSync(join(home, '.claude/skills/curate')));
});

test('curate agents linked into claude and opencode, rerun ok', () => {
  const home = tmp(); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = claudeEnv(home), src = join(ROOT_DIR, 'prompts/commands/curate/agents');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['curate-extractor.md', 'curate-drafter.md']) for (const d of ['.claude/agents', '.config/opencode/agents']) {
    const p = join(home, d, f); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, f)));
  }
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*curate-/m);
});

test('shared agents linked into opencode only (claude gets them from the plugin), rerun ok', () => {
  const home = tmp(); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = claudeEnv(home), src = join(ROOT_DIR, 'prompts/agents');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['reviewer.md', 'thinker.md', 'implementer.md', 'researcher.md']) {
    const p = join(home, '.config/opencode/agents', f); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, f)));
  }
  for (const f of ['implementer.md', 'researcher.md']) assert.equal(existsSync(join(home, '.claude/agents', f)), false, f);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*(implementer|researcher)/m);
});

test('overview skill linked into claude and opencode command, rerun ok', () => {
  const home = tmp(); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = claudeEnv(home), src = join(ROOT_DIR, 'prompts/commands/overview');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const cs = join(home, '.claude/skills/overview'), oc = join(home, '.config/opencode/commands/overview.md');
  assert.ok(existsSync(cs) && lstatSync(cs).isSymbolicLink(), cs); assert.equal(realpathSync(cs), realpathSync(src));
  assert.ok(existsSync(oc) && lstatSync(oc).isSymbolicLink(), oc); assert.equal(realpathSync(oc), realpathSync(join(src, 'SKILL.md')));
  const fm = (readFileSync(join(src, 'SKILL.md'), 'utf8').match(/^---\n([\s\S]*?)\n---/) || ['', ''])[1];
  assert.match(fm, /^name: overview$/m); assert.match(fm, /^disable-model-invocation: true$/m);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*overview/m);
});

test('graphify step: installs per-CLI skills, fail-open without the CLI', () => {
  const root = tmp(), glog = join(root, 'g.log');
  seedPinnedPstack(root);
  const r = run(claudeEnv(root, { graphify: { mode: 'log', log: glog } }), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(glog, 'utf8').trim().split('\n');
  assert.deepEqual(calls, ['--version', 'install --platform claude', 'install --platform opencode']);
  assert.match(r.stdout, /^installed graphify install --platform claude/m);
  const noG = cleanPath();
  const r2 = run(claudeEnv(root, { base: noG }), 'setup'); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /uv tool install graphifyy/);
  const r3 = run(claudeEnv(root, { graphify: { mode: 'fail-install' }, base: noG }), 'setup'); assert.equal(r3.status, 1, r3.stdout + r3.stderr);
  assert.match(r3.stdout, /bank setup: graphify install --platform claude failed/);
});

test('every leaf skill and command linked by name, no group folder linked, archived skills excluded, rerun creates nothing', () => {
  const { home, env } = setupEnv();
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const commands = ['curate', 'handoff', 'log', 'map', 'overview', 'shot'];
  for (const n of commands) {
    assert.ok(existsSync(join(home, '.claude/skills', n, 'SKILL.md')), `claude ${n}`);
    assert.ok(existsSync(join(home, '.config/opencode/commands', `${n}.md`)), `opencode ${n}`);
  }
  for (const n of ['pr', 'coordinator', 'orchestrate', 'orca-dispatch', 'writing-plans', 'pick-model', 'implementer-brief', 'delegate-to-subagent']) {
    assert.equal(existsSync(join(home, '.claude/skills', n)), false, `archived ${n}`);
  }
  for (const g of ['audit', 'orchestration', 'user-invoked', 'utility']) assert.equal(existsSync(join(home, '.claude/skills', g)), false, g);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created /m);
});

test('stale links of the old flat layout are relinked, exit 0', () => {
  const { home, env } = setupEnv(), l = oldLinks(home);
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const [p] of l) {
    const sp = p.startsWith(home) ? p.replace(home, '~') : p;
    assert.match(r.stdout, new RegExp(`^relinked ${sp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} -> `, 'm'));
    assert.ok(existsSync(p), p);
  }
});

test('dangling link outside agent-skills and live link elsewhere stay conflict, exit 1', () => {
  const { home, env } = setupEnv(), other = tmp();
  mkdirSync(join(home, '.claude/skills'), { recursive: true });
  symlinkSync('/nonexistent/x', join(home, '.claude/skills/handoff'));
  symlinkSync(other, join(home, '.claude/skills/curate'));
  const r = run(env, 'setup'); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^conflict .*skills\/handoff/m); assert.match(r.stdout, /^conflict .*skills\/curate/m);
  assert.equal(readlinkSync(join(home, '.claude/skills/handoff')), '/nonexistent/x'); assert.equal(readlinkSync(join(home, '.claude/skills/curate')), other);
});

test('--dry with stale links prints would relink and changes nothing', () => {
  const { home, env } = setupEnv(), l = oldLinks(home);
  const r = run(env, 'setup', '--dry');
  assert.match(r.stdout, /^would relink .*skills\/handoff/m);
  for (const [p, t] of l) assert.equal(readlinkSync(p), t);
});

test('setup removes only existing framework links to archived skills, leaving foreign links and dirs intact', () => {
  const { home, env } = setupEnv();
  const skillsDir = join(home, '.claude/skills');
  mkdirSync(skillsDir, { recursive: true });
  const dangling = join(skillsDir, 'orchestrate');
  const archived = join(skillsDir, 'writing-plans');
  const foreignLink = join(skillsDir, 'pick-model');
  const foreignDir = join(skillsDir, 'implementer-brief');
  const foreignTarget = tmp();
  symlinkSync(join(ROOT_DIR, 'prompts/skills/orchestration/orchestrate'), dangling);
  symlinkSync(join(ROOT_DIR, 'prompts/archive/agent-skills/orchestration/writing-plans'), archived);
  symlinkSync(foreignTarget, foreignLink);
  mkdirSync(foreignDir, { recursive: true });
  writeFileSync(join(foreignDir, 'SKILL.md'), 'user skill\n');

  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove .*skills\/orchestrate$/m);
  assert.match(dry.stdout, /^would remove .*skills\/writing-plans$/m);
  assert.doesNotMatch(dry.stdout, /would remove .*skills\/(pick-model|implementer-brief)/m);
  assert.ok(lstatSync(dangling).isSymbolicLink());
  assert.ok(lstatSync(archived).isSymbolicLink());

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^removed .*skills\/orchestrate$/m);
  assert.match(r.stdout, /^removed .*skills\/writing-plans$/m);
  assert.throws(() => lstatSync(dangling));
  assert.throws(() => lstatSync(archived));
  assert.equal(readlinkSync(foreignLink), foreignTarget);
  assert.equal(readFileSync(join(foreignDir, 'SKILL.md'), 'utf8'), 'user skill\n');
});

test('setup removes dangling framework links routed via symlinked framework path and honors CLAUDE_CONFIG_DIR', () => {
  const { home, env } = setupEnv(), cfgDir = tmp();
  seedPinnedPstack(home, PSTACK_PIN, undefined, cfgDir);
  const fwLink = join(home, '.config/luna-bank/framework');
  mkdirSync(dirname(fwLink), { recursive: true });
  symlinkSync(ROOT_DIR, fwLink);
  const skillsDir = join(cfgDir, 'skills');
  mkdirSync(skillsDir, { recursive: true });
  const danglingViaCfg = join(skillsDir, 'orchestrate');
  const archivedViaCfg = join(skillsDir, 'writing-plans');
  symlinkSync(join(fwLink, 'prompts/skills/orchestration/orchestrate'), danglingViaCfg);
  symlinkSync(join(fwLink, 'prompts/archive/agent-skills/orchestration/writing-plans'), archivedViaCfg);

  const r = run({ ...env, CLAUDE_CONFIG_DIR: cfgDir }, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^removed .*skills\/orchestrate$/m);
  assert.match(r.stdout, /^removed .*skills\/writing-plans$/m);
  assert.throws(() => lstatSync(danglingViaCfg));
  assert.throws(() => lstatSync(archivedViaCfg));
  assert.ok(lstatSync(join(skillsDir, 'handoff')).isSymbolicLink());
});

test('setup preserves regular files at archived and live skill names, and CLI collisions do not skip skill linking or archive cleanup', () => {
  const { home, env } = setupEnv();
  mkdirSync(join(home, '.local/bin'), { recursive: true });
  writeFileSync(join(home, '.local/bin/bank'), 'custom bank');
  const skillsDir = join(home, '.claude/skills');
  mkdirSync(skillsDir, { recursive: true });
  const archivedFile = join(skillsDir, 'orchestrate');
  const liveFile = join(skillsDir, 'handoff');
  const dangling = join(skillsDir, 'pick-model');
  writeFileSync(archivedFile, 'regular file at archived name');
  writeFileSync(liveFile, 'regular file at live skill');
  symlinkSync(join(ROOT_DIR, 'prompts/skills/orchestration/pick-model'), dangling);

  const r = run(env, 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.local\/bin\/bank/m);
  assert.match(r.stdout, /^conflict ~\/\.claude\/skills\/handoff/m);
  assert.match(r.stdout, /^removed ~\/\.claude\/skills\/pick-model$/m);
  assert.equal(readFileSync(join(home, '.local/bin/bank'), 'utf8'), 'custom bank');
  assert.equal(readFileSync(archivedFile, 'utf8'), 'regular file at archived name');
  assert.equal(readFileSync(liveFile, 'utf8'), 'regular file at live skill');
  assert.throws(() => lstatSync(dangling));
  assert.ok(lstatSync(join(skillsDir, 'curate')).isSymbolicLink());
});

test('opencode setup cleans dangling framework agent symlinks (e.g. removed critic.md) while keeping foreign links', () => {
  const home = tmp(); seedPinnedPstack(home);
  const ocAgents = join(home, '.config/opencode/agents');
  mkdirSync(ocAgents, { recursive: true });
  const danglingCritic = join(ocAgents, 'critic.md');
  symlinkSync(join(ROOT_DIR, 'prompts/agents/critic.md'), danglingCritic);
  const foreignTarget = join(tmp(), 'custom-foreign-agent.md');
  writeFileSync(foreignTarget, 'foreign\n');
  const foreignLink = join(ocAgents, 'custom-foreign-agent.md');
  symlinkSync(foreignTarget, foreignLink);

  const env = claudeEnv(home);
  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove ~\/\.config\/opencode\/agents\/critic\.md$/m);
  assert.ok(lstatSync(danglingCritic).isSymbolicLink());

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^removed ~\/\.config\/opencode\/agents\/critic\.md$/m);
  assert.throws(() => lstatSync(danglingCritic));
  assert.equal(readlinkSync(foreignLink), foreignTarget);
});

test('claude setup removes dangling framework agent symlinks while keeping regular files and foreign symlinks', () => {
  const home = tmp(); seedPinnedPstack(home);
  const claudeAgents = join(home, '.claude/agents');
  mkdirSync(claudeAgents, { recursive: true });
  const dangling = join(claudeAgents, 'curate-writer.md');
  symlinkSync(join(ROOT_DIR, 'prompts/commands/curate/agents/curate-writer.md'), dangling);
  const regularFile = join(claudeAgents, 'local-agent.md');
  writeFileSync(regularFile, 'local\n');
  const foreignGone = join(tmp(), 'gone-foreign-agent.md');
  const foreignDangling = join(claudeAgents, 'foreign-dangling.md');
  symlinkSync(foreignGone, foreignDangling);

  const env = claudeEnv(home);
  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would remove ~\/\.claude\/agents\/curate-writer\.md$/m);
  assert.ok(lstatSync(dangling).isSymbolicLink());

  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^removed ~\/\.claude\/agents\/curate-writer\.md$/m);
  assert.throws(() => lstatSync(dangling));
  assert.equal(readFileSync(regularFile, 'utf8'), 'local\n');
  assert.equal(readlinkSync(foreignDangling), foreignGone);
});

test('setup: normal run creates bank and CLI links, installs plugins and skills, configures pstack, installs git hooks and runs bank check', () => {
  const home = tmp(), clog = join(tmp(), 'c.log'), glog = join(tmp(), 'g.log');
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const r = run(claudeEnv(home, { log: clog, graphify: { mode: 'log', log: glog } }), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(home, 'bank/.git')));
  assert.ok(lstatSync(join(home, '.config/luna-bank/framework')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.config/luna-bank/bank')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.claude/skills/curate')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.claude/rules/bank')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.config/opencode/plugins/memory-bank.js')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.agents/playbooks/bank.md')).isSymbolicLink());
  assert.equal(existsSync(join(home, '.agents/playbooks/orca.md')), false);
  assert.ok(existsSync(join(home, '.claude/pstack-models.md')));
  assert.ok(lstatSync(join(home, '.git-hooks/post-checkout')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.git-hooks/post-commit')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.git-hooks/post-merge')).isSymbolicLink());
  const calls = readFileSync(clog, 'utf8');
  assert.match(calls, /plugin install luna-bank@luna-bank/);
  assert.match(calls, /plugin install pstack@pstack-claude -s user/);
  assert.match(r.stdout, /^bank check: /m);
});

test('graphify step: installed runs graphify install --platform for claude and opencode; --dry reports commands instead', () => {
  const root = tmp(), glog = join(root, 'g.log');
  seedPinnedPstack(root);
  const env = claudeEnv(root, { graphify: { mode: 'log', log: glog } });
  const dry = run(env, 'setup', '--dry');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^would run graphify install --platform claude$/m);
  assert.match(dry.stdout, /^would run graphify install --platform opencode$/m);
  assert.doesNotMatch(readFileSync(glog, 'utf8'), /install --platform/);
  const r = run(env, 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(glog, 'utf8').trim().split('\n');
  assert.ok(calls.includes('install --platform claude') && calls.includes('install --platform opencode'));
});

test('graphify install: failing platform reports error, counts conflict, exits 1, and still attempts other platforms', () => {
  const root = tmp(), glog = join(root, 'g.log');
  seedPinnedPstack(root);
  const r = run(claudeEnv(root, { graphify: { mode: 'fail-claude', log: glog }, base: cleanPath() }), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: graphify install --platform claude failed/);
  assert.match(r.stdout, /^installed graphify install --platform opencode$/m);
  const calls = readFileSync(glog, 'utf8').trim().split('\n');
  assert.deepEqual(calls, ['--version', 'install --platform claude', 'install --platform opencode']);
});
