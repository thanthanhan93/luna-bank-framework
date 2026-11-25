import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, lstatSync, chmodSync, symlinkSync, readlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp as kitTmp, bin, BASE, mkEnv, runEnv, SCRIPT, pstackGitFixture, mkrepo } from '../testkit.mjs';

const tmp = () => kitTmp('setup-t-');
const mk = mkEnv, run = runEnv;
const stubClaude = (dir, log, listOut = '', failOn = '') => { mkdirSync(dir, { recursive: true }); const f = join(dir, 'claude'); writeFileSync(f, `#!/bin/sh\necho "$@" >> ${log}\n[ "$1 $2" = "plugin list" ] && echo "${listOut}"\n[ "$1 $2" = "${failOn}" ] && exit 1\nexit 0\n`); chmodSync(f, 0o755); };
// PATH without claude: BASE may hold a real one; filter by checking
let cleanPathDir = '';
const cleanPath = () => {
  if (cleanPathDir) return cleanPathDir;
  const d = tmp();
  for (const n of ['node', 'git']) symlinkSync(join(bin(n), n), join(d, n));
  return (cleanPathDir = d);
}; // only node+git: no claude
const seedPinnedPstack = (home, ver = '0.9.146', scriptBody = 'console.log("ok");\n', claudeDir = join(home, '.claude')) => {
  const cacheDir = join(claudeDir, 'plugins/cache/pstack-claude/pstack', ver);
  const scriptDir = join(cacheDir, 'skills/poteto-mode/scripts');
  mkdirSync(scriptDir, { recursive: true });
  writeFileSync(join(scriptDir, 'check-playbooks.mjs'), scriptBody);
  mkdirSync(join(claudeDir, 'plugins'), { recursive: true });
  writeFileSync(join(claudeDir, 'plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: ver, installPath: cacheDir }] },
  }));
  return cacheDir;
};

test('agy setup preserves other hooks and is repeatable', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const file = join(home, '.gemini/config/hooks.json'); mkdirSync(dirname(file), { recursive: true });
  const other = { PreInvocation: [{ command: 'orca-status' }] };
  writeFileSync(file, JSON.stringify({ 'orca-status': other }));
  const env = mk(home, {}, `${sd}:${BASE}`);
  const first = run(env, 'setup'); assert.equal(first.status, 0, first.stdout + first.stderr);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(data['orca-status'], other);
  assert.match(data['luna-bank'].SessionStart[0].command, /adapters\/agy\/bank.mjs/);
  const before = readFileSync(file, 'utf8');
  const second = run(env, 'setup'); assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('fresh run creates all, rerun all ok', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(home);
  const env = mk(home, {}, `${sd}:${BASE}`);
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
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const skills = join(home, '.gemini/config/skills'); mkdirSync(join(skills, 'graphify'), { recursive: true });
  const hooks = join(home, '.gemini/config/hooks.json'); writeFileSync(hooks, '{"hooks":"keep"}');
  const foreign = join(tmp(), 'foreign'); mkdirSync(foreign); symlinkSync(foreign, join(skills, 'orchestration'));
  const env = mk(home, {}, `${sd}:${BASE}`);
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

test('framework skills link into $CLAUDE_CONFIG_DIR/skills when set', () => {
  const home = tmp(), cfg = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(home, '0.9.146', undefined, cfg);
  const r = run(mk(home, { CLAUDE_CONFIG_DIR: cfg }, `${sd}:${BASE}`), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(lstatSync(join(cfg, 'skills/curate')).isSymbolicLink());
  assert.ok(!existsSync(join(home, '.claude/skills/curate')));
});

test('curate agents linked into claude and opencode, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'commands/curate/agents');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['curate-extractor.md', 'curate-writer.md', 'curate-drafter.md']) for (const d of ['.claude/agents', '.config/opencode/agents']) {
    const p = join(home, d, f); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, f)));
  }
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*curate-/m);
});

test('shared agents linked into opencode only (claude gets them from the plugin), rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'agents');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['reviewer.md', 'thinker.md', 'implementer.md', 'researcher.md']) {
    const p = join(home, '.config/opencode/agents', f); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, f)));
  }
  for (const f of ['implementer.md', 'researcher.md']) assert.equal(existsSync(join(home, '.claude/agents', f)), false, f);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*(implementer|researcher)/m);
});

test('pstack bank and orca playbooks linked for every project, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const env = mk(home, {}, `${sd}:${BASE}`);
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const name of ['bank.md', 'orca.md']) {
    const src = join(dirname(SCRIPT), '..', 'pstack', name);
    const dst = join(home, '.agents/playbooks', name);
    assert.ok(lstatSync(dst).isSymbolicLink());
    assert.equal(realpathSync(dst), realpathSync(src));
  }
  assert.ok(lstatSync(join(home, '.claude/pstack-models.md')).isFile());
  assert.equal(existsSync(join(home, '.claude/rules/pstack-models.md')), false);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^(created|updated) .*pstack/m);
});

test('pstack playbook conflict leaves foreign file untouched and exits 1', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const dst = join(home, '.agents/playbooks/orca.md');
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, 'foreign playbook');
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.agents\/playbooks\/orca\.md -> <repo>\/pstack\/orca\.md/m);
  assert.equal(readFileSync(dst, 'utf8'), 'foreign playbook');
});

test('overview skill linked into claude and opencode command, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'commands/overview');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const cs = join(home, '.claude/skills/overview'), oc = join(home, '.config/opencode/commands/overview.md');
  assert.ok(existsSync(cs) && lstatSync(cs).isSymbolicLink(), cs); assert.equal(realpathSync(cs), realpathSync(src));
  assert.ok(existsSync(oc) && lstatSync(oc).isSymbolicLink(), oc); assert.equal(realpathSync(oc), realpathSync(join(src, 'SKILL.md')));
  const fm = (readFileSync(join(src, 'SKILL.md'), 'utf8').match(/^---\n([\s\S]*?)\n---/) || ['', ''])[1];
  assert.match(fm, /^name: overview$/m); assert.match(fm, /^disable-model-invocation: true$/m);
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*overview/m);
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

test('no claude: commands printed', () => {
  const home = tmp(); seedPinnedPstack(home);
  const r = run(mk(home, {}, cleanPath()), 'setup'); assert.match(r.stdout, /claude plugin marketplace add/); assert.match(r.stdout, /claude plugin install luna-bank@luna-bank/);
});

test('installed plugin: marketplace update then plugin update, no add/install', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log, 'luna-bank');
  seedPinnedPstack(home);
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(log, 'utf8');
  assert.ok(calls.indexOf('plugin marketplace update luna-bank') >= 0 && calls.indexOf('plugin marketplace update luna-bank') < calls.indexOf('plugin update luna-bank@luna-bank'), calls);
  assert.doesNotMatch(calls, /marketplace add|plugin install/);
  assert.match(r.stdout, /updated claude plugin marketplace update luna-bank/); assert.match(r.stdout, /updated claude plugin update luna-bank@luna-bank/);
});

test('installed plugin: failing plugin update -> failed, exit 1', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log, 'luna-bank', 'plugin update'); seedPinnedPstack(home);
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup'); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: claude plugin update luna-bank@luna-bank failed/);
});

test('installed plugin: --dry prints would run, spawns no update', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log, 'luna-bank');
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup', '--dry');
  assert.match(r.stdout, /would run claude plugin marketplace update luna-bank/);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /plugin (marketplace )?update/);
});

test('no claude: no update output', () => {
  const home = tmp(); seedPinnedPstack(home);
  const r = run(mk(home, {}, cleanPath()), 'setup'); assert.doesNotMatch(r.stdout, /plugin marketplace update|plugin update/);
});

test('fresh plugin install: no update call', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(home);
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /plugin (marketplace )?update/);
});

test('bank resolved via config link; MEMORY_BANK overrides', () => {
  const home = tmp(), real = join(tmp(), 'b'); mkdirSync(join(real, 'rules/global'), { recursive: true }); writeFileSync(join(real, 'rules/global/g.md'), 'VIA CFG\n');
  mkdirSync(join(home, '.config/luna-bank'), { recursive: true });
  symlinkSync(real, join(home, '.config/luna-bank/bank'));
  const o = run(mk(home), 'context', 'rules', '--global').stdout;
  assert.match(o, /VIA CFG/); assert.ok(run(mk(home), 'context', 'protocol').stdout.includes(real)); // bank path now comes from the protocol command
  const other = join(tmp(), 'o'); mkdirSync(join(other, 'rules/global'), { recursive: true }); writeFileSync(join(other, 'rules/global/g.md'), 'VIA ENV\n');
  assert.match(run(mk(home, { MEMORY_BANK: other }), 'context', 'rules', '--global').stdout, /VIA ENV/);
});

test('git hooks: post-checkout and post-merge linked into the hooks dir, rerun ok', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const env = mk(home, {}, `${sd}:${BASE}`), src = join(dirname(SCRIPT), '..', 'hooks/git');
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const h of ['post-checkout', 'post-merge']) {
    const p = join(home, '.git-hooks', h); assert.ok(lstatSync(p).isSymbolicLink(), p); assert.equal(realpathSync(p), realpathSync(join(src, h)));
  }
  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout); assert.doesNotMatch(r2.stdout, /^created .*\.git-hooks/m);
});

test('post-checkout hook: extracts synchronously in a new worktree, fail-open without graphify', () => {
  const { root, main, stubs } = gitRepoWithHook('post-checkout'), wt = join(root, 'wt'), marker = join(root, 'extracted');
  // slow stub: marker appears only after the extract finishes; `git worktree add` must wait for it
  writeFileSync(join(stubs, 'graphify'), `#!/bin/sh\nsleep 0.2\necho "$@" > ${marker}\n`); chmodSync(join(stubs, 'graphify'), 0o755);
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(marker), 'extract finished before worktree add returned');
  assert.match(readFileSync(marker, 'utf8'), /extract \. --code-only --no-viz/);
  // fail-open: no graphify on PATH
  const wt2 = join(root, 'wt2'), p = spawnSync('git', ['worktree', 'add', '-q', wt2, '-b', 'w2'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: cleanPath() } });
  assert.equal(p.status, 0, p.stderr);
});

test('graphify step: installs per-CLI skills, fail-open without the CLI', () => {
  const root = tmp(), stubs = join(root, 'stubs'), glog = join(root, 'g.log');
  mkdirSync(stubs, { recursive: true });
  writeFileSync(join(stubs, 'graphify'), `#!/bin/sh\necho "$@" >> ${glog}\n`); chmodSync(join(stubs, 'graphify'), 0o755);
  const sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(root);
  const r = run(mk(root, {}, `${stubs}:${sd}:${BASE}`), 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = readFileSync(glog, 'utf8').trim().split('\n');
  assert.deepEqual(calls, ['--version', 'install --platform claude', 'install --platform opencode']);
  assert.match(r.stdout, /^installed graphify install --platform claude/m);
  // fail-open: graphify absent from PATH, setup still exits 0 with the install hint
  const noG = cleanPath();
  const r2 = run(mk(root, {}, `${noG}:${sd}`), 'setup'); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /uv tool install graphifyy/);
  // parity with pluginStep: a failing graphify install surfaces as a conflict, exit 1
  const bad = join(root, 'bad'); mkdirSync(bad, { recursive: true });
  writeFileSync(join(bad, 'graphify'), '#!/bin/sh\n[ "$1 $2" = "install --platform" ] && exit 1\nexit 0\n'); chmodSync(join(bad, 'graphify'), 0o755);
  const r3 = run(mk(root, {}, `${noG}:${bad}:${sd}`), 'setup'); assert.equal(r3.status, 1, r3.stdout + r3.stderr);
  assert.match(r3.stdout, /bank setup: graphify install --platform claude failed/);
});

const ROOT_DIR = join(dirname(SCRIPT), '..');
const setupEnv = () => { const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home); mkdirSync(join(home, '.config/opencode'), { recursive: true }); return { home, env: mk(home, {}, `${sd}:${BASE}`) }; };
const oldLinks = home => {
  const l = [
    [join(home, '.claude/skills/handoff'), join(ROOT_DIR, 'agent-skills/handoff')],
    [join(home, '.claude/agents/curate-writer.md'), join(ROOT_DIR, 'agent-skills/curate/agents/curate-writer.md')],
    [join(home, '.config/opencode/commands/handoff.md'), join(ROOT_DIR, 'agent-skills/handoff/SKILL.md')],
  ];
  for (const [p, t] of l) { mkdirSync(dirname(p), { recursive: true }); symlinkSync(t, p); }
  return l;
};

test('every leaf skill and command linked by name, no group folder linked, archived skills excluded, rerun creates nothing', () => {
  const { home, env } = setupEnv();
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  const commands = ['brainstormer', 'changelog', 'curate', 'define-concept', 'dispatcher', 'handoff', 'log', 'map', 'overview', 'shot', 'warm-up'];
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

test('bank setup links dispatcher and brainstormer for both Claude Code and opencode', () => {
  const { home, env } = setupEnv();
  const r = run(env, 'setup'); assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const n of ['dispatcher', 'brainstormer']) {
    const src = join(ROOT_DIR, 'commands', n);
    const cs = join(home, '.claude/skills', n);
    const oc = join(home, '.config/opencode/commands', `${n}.md`);
    assert.ok(lstatSync(cs).isSymbolicLink(), cs);
    assert.equal(realpathSync(cs), realpathSync(src));
    assert.ok(lstatSync(oc).isSymbolicLink(), oc);
    assert.equal(realpathSync(oc), realpathSync(join(src, 'SKILL.md')));
  }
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
  symlinkSync(join(ROOT_DIR, 'agent-skills/orchestration/orchestrate'), dangling);
  symlinkSync(join(ROOT_DIR, 'archive/agent-skills/orchestration/writing-plans'), archived);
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
  seedPinnedPstack(home, '0.9.146', undefined, cfgDir);
  const fwLink = join(home, '.config/luna-bank/framework');
  mkdirSync(dirname(fwLink), { recursive: true });
  symlinkSync(ROOT_DIR, fwLink);
  const skillsDir = join(cfgDir, 'skills');
  mkdirSync(skillsDir, { recursive: true });
  const danglingViaCfg = join(skillsDir, 'orchestrate');
  const archivedViaCfg = join(skillsDir, 'writing-plans');
  symlinkSync(join(fwLink, 'agent-skills/orchestration/orchestrate'), danglingViaCfg);
  symlinkSync(join(fwLink, 'archive/agent-skills/orchestration/writing-plans'), archivedViaCfg);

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
  // Real-file collision in configAndCliLinks() + regular file at archived skill + regular file at live skill + dangling archived link
  mkdirSync(join(home, '.local/bin'), { recursive: true });
  writeFileSync(join(home, '.local/bin/bank'), 'custom bank');
  const skillsDir = join(home, '.claude/skills');
  mkdirSync(skillsDir, { recursive: true });
  const archivedFile = join(skillsDir, 'orchestrate');
  const liveFile = join(skillsDir, 'handoff');
  const dangling = join(skillsDir, 'pick-model');
  writeFileSync(archivedFile, 'regular file at archived name');
  writeFileSync(liveFile, 'regular file at live skill');
  symlinkSync(join(ROOT_DIR, 'agent-skills/orchestration/pick-model'), dangling);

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

test('bank setup --dry prints would install dependency skill <name> without network call', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log);
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /would install dependency skill 9router-web-search/);
  assert.match(r.stdout, /would install dependency skill 9router-web-fetch/);
});

test('bank setup preserves valid old dependency version on fetch error and exits 0 with warning', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(home);
  const skillsDir = join(home, '.claude', 'skills');
  mkdirSync(join(skillsDir, '9router-web-search'), { recursive: true });
  mkdirSync(join(skillsDir, '9router-web-fetch'), { recursive: true });
  writeFileSync(join(skillsDir, '9router-web-search', 'SKILL.md'), '---\nname: 9router-web-search\ndescription: Search\n---\n# Old valid body\n');
  writeFileSync(join(skillsDir, '9router-web-fetch', 'SKILL.md'), '---\nname: 9router-web-fetch\ndescription: Fetch\n---\n# Old valid body\n');
  const r = run(mk(home, { BANK_DEPENDENCY_FETCH: 'fail' }, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /warning.*preserved existing valid version|Failed to update dependency skill/i);
  assert.match(r.stdout, /9router-web-search.*preserved.*overwritten: false.*https:\/\/raw\.githubusercontent\.com\/.*simulated network failure/);
  assert.ok(readFileSync(join(skillsDir, '9router-web-search', 'SKILL.md'), 'utf8').includes('Old valid body'));
});

test('bank setup reports dependency file conflict and continues with other dependencies and check', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(home);
  const skillPath = join(home, '.claude/skills/9router-web-search');
  mkdirSync(dirname(skillPath), { recursive: true });
  writeFileSync(skillPath, 'user file');
  const r = run(mk(home, { BANK_DEPENDENCY_FETCH: 'fail' }, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /9router-web-search.*conflict.*overwritten: false.*https:\/\/raw\.githubusercontent\.com\//);
  assert.match(r.stdout, /9router-web-fetch.*failed.*simulated network failure/);
  assert.match(r.stdout, /bank check:/);
  assert.equal(readFileSync(skillPath, 'utf8'), 'user file');
});

test('bank setup missing dependency version on fetch error continues setup but exits 1', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log); seedPinnedPstack(home);
  const r = run(mk(home, { BANK_DEPENDENCY_FETCH: 'fail' }, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Failed to install dependency skill/i);
  assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink()); // other setup steps continued
});

test('setup output includes section groups and shorthand path tokens', () => {
  const home = tmp(), sd = join(tmp(), 's'), log = join(tmp(), 'l.txt'); stubClaude(sd, log);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`);
  const r = run(env, 'setup', '--dry');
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
  assert.match(r.stdout, /~\/\.agents\/playbooks\/bank\.md -> <repo>\/pstack\/bank\.md/);
  assert.match(r.stdout, /~\/\.agents\/playbooks\/orca\.md -> <repo>\/pstack\/orca\.md/);
});

test('pstack model sheets: created for claude, opencode, agy when present, rerun prints no created/updated', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  const env = mk(home, {}, `${sd}:${BASE}`);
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
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const env = mk(home, {}, `${sd}:${BASE}`);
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
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json'), ocSheet = join(ocDir, 'pstack-models.md');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ model: 'custom', mcp: { a: 1 } }, null, 2) + '\n');
  const env = mk(home, {}, `${sd}:${BASE}`);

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
    plugins: ['github:michael-denyer/pstack-claude#v0.9.146'],
  });

  const r2 = run(env, 'setup'); assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^ok ~\/\.config\/opencode\/opencode\.json$/m);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).instructions, [ocSheet]);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#v0.9.146']);

  writeFileSync(ocJson, '{not json');
  const r3 = run(env, 'setup'); assert.equal(r3.status, 1, r3.stdout + r3.stderr);
  assert.match(r3.stdout, /^conflict ~\/\.config\/opencode\/opencode\.json$/m);
  assert.equal(readFileSync(ocJson, 'utf8'), '{not json');
});

test('pstack pin: runs check-playbooks first, pins opencode #main -> #v0.9.146, installs agy plugin without copying Claude runtime state', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt'), stateLog = join(tmp(), 'state.txt');
  stubClaude(sd, cLog, 'luna-bank');
  const agyBin = join(sd, 'agy');
  writeFileSync(agyBin, [
    '#!/bin/sh',
    `echo "$@" >> ${aLog}`,
    '[ "$1 $2 $3" = "plugin list --json" ] && echo \'[]\' && exit 0',
    'if [ "$1 $2" = "plugin install" ]; then',
    `  if [ -e "$3/.in_use" ] || [ -e "$3/.git" ]; then echo "leaked" > ${stateLog}; else echo "clean" > ${stateLog}; fi`,
    'fi',
    'exit 0',
  ].join('\n') + '\n');
  chmodSync(agyBin, 0o755);

  const cacheDir = seedPinnedPstack(home, '0.9.146', 'console.log("checked:" + process.argv[2]);\n');
  mkdirSync(join(cacheDir, '.in_use'), { recursive: true });
  writeFileSync(join(cacheDir, '.in_use', '13145'), 'active-pid\n');
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({
    plugins: ['other@latest', { package: 'lumen@0.1.14' }, 'github:michael-denyer/pstack-claude#main'],
  }, null, 2) + '\n');

  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok check-playbooks\.mjs$/m);
  assert.match(r.stdout, /^ok plugin pstack@0\.9\.146$/m);
  assert.match(r.stdout, /^installed agy plugin pstack@0\.9\.146$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack-claude/);
  assert.match(readFileSync(aLog, 'utf8'), /^plugin install .*\/pstack$/m);
  assert.doesNotMatch(readFileSync(aLog, 'utf8'), new RegExp(`plugin install ${cacheDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.equal(readFileSync(stateLog, 'utf8').trim(), 'clean');
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, [
    'other@latest',
    { package: 'lumen@0.1.14' },
    'github:michael-denyer/pstack-claude#v0.9.146',
  ]);
});

test('pstack pin: failed check-playbooks halts claude, opencode and agy pstack updates', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank\npstack@pstack-claude');
  const agyBin = join(sd, 'agy');
  writeFileSync(agyBin, `#!/bin/sh\necho "$@" >> ${aLog}\n[ "$1 $2 $3" = "plugin list --json" ] && echo '[]'\nexit 0\n`);
  chmodSync(agyBin, 0o755);

  seedPinnedPstack(home, '0.9.146', 'console.error("broken anchor"); process.exit(1);\n');
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#main'] }, null, 2) + '\n');

  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack/);
  assert.equal(existsSync(aLog), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#main']);
});

test('pstack model sheets: symlinked opencode.json is a conflict and its target stays unchanged', () => {
  const home = tmp(), sd = join(tmp(), 's'); stubClaude(sd, join(tmp(), 'l.txt')); seedPinnedPstack(home);
  const ocDir = join(home, '.config/opencode'), real = join(tmp(), 'real.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(real, '{"model":"x"}\n');
  symlinkSync(real, join(ocDir, 'opencode.json'));
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup'); assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.config\/opencode\/opencode\.json$/m);
  assert.equal(readFileSync(real, 'utf8'), '{"model":"x"}\n');
});

const writeAgyStub = (sd, aLog, listJson = '[]', failOn = '') => {
  const agyBin = join(sd, 'agy');
  writeFileSync(agyBin, `#!/bin/sh\necho "$@" >> ${aLog}\n[ "$1 $2 $3" = "plugin list --json" ] && echo '${listJson}' && exit 0\n[ "$1 $2" = "${failOn}" ] && exit 1\nexit 0\n`);
  chmodSync(agyBin, 0o755);
  return agyBin;
};

const seedMarketplace = (home, source = { source: 'git', url: 'https://github.com/michael-denyer/pstack-claude.git', ref: 'v0.9.146' }) => {
  mkdirSync(join(home, '.claude/plugins'), { recursive: true });
  writeFileSync(join(home, '.claude/plugins/known_marketplaces.json'), JSON.stringify({
    'pstack-claude': { source, installLocation: join(home, '.claude/plugins/marketplaces/pstack-claude') },
  }));
};

test('pstack pin: check-playbooks validates actual proposed playbooks in staged dir even fresh or with home conflict', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), checkLog = join(tmp(), 'chk.txt');
  stubClaude(sd, cLog, 'luna-bank');
  const scriptBody = [
    'import { readFileSync, readdirSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'const arg = process.argv[2];',
    'const dir = join(arg, ".agents/playbooks");',
    'const files = readdirSync(dir).sort();',
    `writeFileSync(${JSON.stringify(checkLog)}, JSON.stringify({ arg, home: process.env.HOME, files, orca: readFileSync(join(dir, "orca.md"), "utf8").slice(0, 40) }));`,
  ].join('\n');
  seedPinnedPstack(home, '0.9.146', scriptBody);

  // Fresh ~/.agents/playbooks (absent before setup)
  const rFresh = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(rFresh.status, 0, rFresh.stdout + rFresh.stderr);
  const freshSnap = JSON.parse(readFileSync(checkLog, 'utf8'));
  assert.equal(freshSnap.arg, freshSnap.home);
  assert.deepEqual(freshSnap.files, ['bank.md', 'orca.md']);
  assert.match(freshSnap.orca, /^---\nextends: feature/);

  // Conflict at ~/.agents/playbooks/orca.md: check-playbooks still validates proposed playbooks, not foreign file
  const home2 = tmp(), checkLog2 = join(tmp(), 'chk2.txt');
  stubClaude(sd, cLog, 'luna-bank');
  seedPinnedPstack(home2, '0.9.146', scriptBody.replace(JSON.stringify(checkLog), JSON.stringify(checkLog2)));
  const conflictPlaybook = join(home2, '.agents/playbooks/orca.md');
  mkdirSync(dirname(conflictPlaybook), { recursive: true });
  writeFileSync(conflictPlaybook, 'foreign invalid playbook without frontmatter');
  const rConf = run(mk(home2, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(rConf.status, 1, rConf.stdout + rConf.stderr);
  assert.match(rConf.stdout, /^ok check-playbooks\.mjs$/m);
  assert.match(rConf.stdout, /^conflict ~\/\.agents\/playbooks\/orca\.md/m);
  const confSnap = JSON.parse(readFileSync(checkLog2, 'utf8'));
  assert.match(confSnap.orca, /^---\nextends: feature/);
  assert.equal(readFileSync(conflictPlaybook, 'utf8'), 'foreign invalid playbook without frontmatter');
});

test('pstack pin: fresh install preflights pinned source and runs check-playbooks before any claude, agy, opencode, or playbook mutation', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank');
  writeAgyStub(sd, aLog, '[]');
  const badRepo = pstackGitFixture('0.9.146', 'console.error("bad proposed playbook"); process.exit(1);\n');
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#main'] }, null, 2) + '\n');

  const r = run(mk(home, { GIT_CONFIG_KEY_0: `url.${badRepo}.insteadOf` }, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack-claude/);
  assert.equal(existsSync(join(home, '.agents/playbooks/orca.md')), false);
  assert.equal(existsSync(aLog), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#main']);
});

test('pstack pin: claude enforces pstack/version and selects user scope', () => {
  // 1. project scope only (at 0.9.146) is NOT user scope -> installs at -s user with #v0.9.146
  const home1 = tmp(), sd = join(tmp(), 's'), cLog1 = join(tmp(), 'c1.txt');
  stubClaude(sd, cLog1, 'luna-bank');
  const cacheDir = join(home1, '.claude/plugins/cache/pstack-claude/pstack/0.9.146');
  mkdirSync(join(cacheDir, 'skills/poteto-mode/scripts'), { recursive: true });
  writeFileSync(join(cacheDir, 'skills/poteto-mode/scripts/check-playbooks.mjs'), 'console.log("ok");\n');
  mkdirSync(join(home1, '.claude/plugins'), { recursive: true });
  writeFileSync(join(home1, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'project', projectPath: '/other', version: '0.9.146', installPath: cacheDir }] },
  }));
  const r1 = run(mk(home1, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  const calls1 = readFileSync(cLog1, 'utf8');
  assert.match(calls1, /plugin marketplace add https:\/\/github\.com\/michael-denyer\/pstack-claude\.git#v0\.9\.146/);
  assert.match(calls1, /plugin install pstack@pstack-claude -s user/);

  // 2. project 0.9.140 first + user 0.9.146 second + pinned marketplace -> selects user entry -> ok
  const home2 = tmp(), cLog2 = join(tmp(), 'c2.txt');
  stubClaude(sd, cLog2, 'luna-bank');
  const cache2 = seedPinnedPstack(home2, '0.9.146');
  seedMarketplace(home2);
  writeFileSync(join(home2, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: {
      'pstack@pstack-claude': [
        { scope: 'project', projectPath: '/other', version: '0.9.140', installPath: '/nonexistent' },
        { scope: 'user', version: '0.9.146', installPath: cache2 },
      ],
    },
  }));
  const r2 = run(mk(home2, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^ok plugin pstack@0\.9\.146$/m);
  assert.doesNotMatch(readFileSync(cLog2, 'utf8'), /pstack-claude/);
});

test('pstack pin: already-pinned across claude, opencode, and agy is a clean no-op', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank');
  writeAgyStub(sd, aLog, '[{"name":"pstack","version":"0.9.146"}]');
  seedPinnedPstack(home, '0.9.146');
  seedMarketplace(home);
  const agyMeta = join(home, '.gemini/config/plugins/pstack/.antigravity-plugin');
  mkdirSync(agyMeta, { recursive: true });
  writeFileSync(join(agyMeta, 'plugin.json'), JSON.stringify({ name: 'pstack', version: '0.9.146' }));
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(ocJson, JSON.stringify({
    instructions: [join(ocDir, 'pstack-models.md')],
    plugins: ['github:michael-denyer/pstack-claude#v0.9.146'],
  }, null, 2) + '\n');

  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok check-playbooks\.mjs$/m);
  assert.match(r.stdout, /^ok plugin pstack@0\.9\.146$/m);
  assert.match(r.stdout, /^ok agy plugin pstack@0\.9\.146$/m);
  assert.match(r.stdout, /^ok ~\/\.config\/opencode\/opencode\.json$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack/);
  assert.equal(existsSync(aLog), false);
});

test('pstack pin: upgrades claude (0.9.145 -> 0.9.146), opencode, and agy after preflighting v0.9.146', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank');
  writeAgyStub(sd, aLog, '[{"name":"pstack","version":"0.9.145"}]');

  // Claude only has 0.9.145 installed + old marketplace ref (no 0.9.146 pre-cached in ~/.claude)
  const oldCache = join(home, '.claude/plugins/cache/pstack-claude/pstack/0.9.145');
  mkdirSync(oldCache, { recursive: true });
  seedMarketplace(home, { source: 'github', repo: 'michael-denyer/pstack-claude' });
  writeFileSync(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: '0.9.145', installPath: oldCache }] },
  }));

  const agyMeta = join(home, '.gemini/config/plugins/pstack/.antigravity-plugin');
  mkdirSync(agyMeta, { recursive: true });
  writeFileSync(join(agyMeta, 'plugin.json'), JSON.stringify({ name: 'pstack', version: '0.9.145' }));

  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#v0.9.145'] }, null, 2) + '\n');

  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok check-playbooks\.mjs$/m);
  const cCalls = readFileSync(cLog, 'utf8');
  assert.match(cCalls, /plugin marketplace remove pstack-claude/);
  assert.match(cCalls, /plugin marketplace add https:\/\/github\.com\/michael-denyer\/pstack-claude\.git#v0\.9\.146/);
  assert.match(cCalls, /plugin install pstack@pstack-claude -s user/);
  const aCalls = readFileSync(aLog, 'utf8');
  assert.match(aCalls, /plugin uninstall pstack/);
  assert.match(aCalls, /^plugin install .*\/plugins\/pstack$/m);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#v0.9.146']);
});

test('pstack pin: agy uninstall failure aborts agy install and exits 1', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank');
  writeAgyStub(sd, aLog, '[{"name":"pstack","version":"0.9.145"}]', 'plugin uninstall');
  seedPinnedPstack(home, '0.9.146');
  seedMarketplace(home);
  mkdirSync(join(home, '.gemini'), { recursive: true });

  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: agy plugin uninstall pstack failed/);
  const aCalls = readFileSync(aLog, 'utf8');
  assert.match(aCalls, /plugin uninstall pstack/);
  assert.doesNotMatch(aCalls, /plugin install/);
});

test('pstack pin: preflight clone failure (unverified tag) fails closed without uninstalling existing Claude plugin or mutating any CLI', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank');
  writeAgyStub(sd, aLog, '[{"name":"pstack","version":"0.9.145"}]');
  const oldCache = join(home, '.claude/plugins/cache/pstack-claude/pstack/0.9.145');
  mkdirSync(oldCache, { recursive: true });
  seedMarketplace(home, { source: 'github', repo: 'michael-denyer/pstack-claude' });
  writeFileSync(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: '0.9.145', installPath: oldCache }] },
  }));
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#v0.9.145'] }, null, 2) + '\n');
  mkdirSync(join(home, '.gemini'), { recursive: true });

  // Point remote at a repo that lacks tag v0.9.146 (only has v0.9.145)
  const missingTagRepo = pstackGitFixture('0.9.145');
  const r = run(mk(home, { GIT_CONFIG_KEY_0: `url.${missingTagRepo}.insteadOf` }, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: pstack v0\.9\.146 clone failed/);
  assert.match(r.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /pstack-claude|marketplace remove/);
  assert.equal(existsSync(aLog), false);
  assert.equal(existsSync(join(home, '.agents/playbooks')), false);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#v0.9.145']);
});

test('pstack pin: handles signal-killed check-playbooks (null status), failed agy plugin list, and invalid agy plugin list JSON', () => {
  // 1. check-playbooks killed by SIGTERM (status === null) fails closed
  const home1 = tmp(), sd1 = join(tmp(), 's1'), cLog1 = join(tmp(), 'c1.txt');
  stubClaude(sd1, cLog1, 'luna-bank');
  seedPinnedPstack(home1, '0.9.146', 'process.kill(process.pid, "SIGTERM");\n');
  seedMarketplace(home1);
  const r1 = run(mk(home1, {}, `${sd1}:${BASE}`), 'setup');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.match(r1.stdout, /^failed check-playbooks\.mjs$/m);
  assert.equal(existsSync(join(home1, '.agents/playbooks')), false);

  // 2. agy plugin list --json exits non-zero -> fails without calling agy plugin install
  const home2 = tmp(), sd2 = join(tmp(), 's2'), cLog2 = join(tmp(), 'c2.txt'), aLog2 = join(tmp(), 'a2.txt');
  stubClaude(sd2, cLog2, 'luna-bank');
  seedPinnedPstack(home2, '0.9.146');
  seedMarketplace(home2);
  mkdirSync(join(home2, '.gemini'), { recursive: true });
  writeFileSync(join(sd2, 'agy'), `#!/bin/sh\necho "$@" >> ${aLog2}\n[ "$1 $2 $3" = "plugin list --json" ] && exit 1\nexit 0\n`);
  chmodSync(join(sd2, 'agy'), 0o755);
  const r2 = run(mk(home2, {}, `${sd2}:${BASE}`), 'setup');
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /bank setup: agy plugin list failed/);
  assert.doesNotMatch(readFileSync(aLog2, 'utf8'), /plugin (install|uninstall)/);

  // 3. agy plugin list --json returns invalid or non-array JSON -> fails without calling agy plugin install
  for (const badOut of ['No plugins installed.', '{"plugins":[]}']) {
    const home3 = tmp(), sd3 = join(tmp(), 's3'), cLog3 = join(tmp(), 'c3.txt'), aLog3 = join(tmp(), 'a3.txt');
    stubClaude(sd3, cLog3, 'luna-bank');
    seedPinnedPstack(home3, '0.9.146');
    seedMarketplace(home3);
    mkdirSync(join(home3, '.gemini'), { recursive: true });
    writeFileSync(join(sd3, 'agy'), `#!/bin/sh\necho "$@" >> ${aLog3}\n[ "$1 $2 $3" = "plugin list --json" ] && echo '${badOut}' && exit 0\nexit 0\n`);
    chmodSync(join(sd3, 'agy'), 0o755);
    const r3 = run(mk(home3, {}, `${sd3}:${BASE}`), 'setup');
    assert.equal(r3.status, 1, r3.stdout + r3.stderr);
    assert.match(r3.stdout, /bank setup: agy plugin list failed: invalid JSON/);
    assert.doesNotMatch(readFileSync(aLog3, 'utf8'), /plugin (install|uninstall)/);
  }
});

test('pstack pin: --dry prints would run/update without mutating claude, opencode, or agy', () => {
  const home = tmp(), sd = join(tmp(), 's'), cLog = join(tmp(), 'c.txt'), aLog = join(tmp(), 'a.txt');
  stubClaude(sd, cLog, 'luna-bank');
  writeAgyStub(sd, aLog, '[{"name":"pstack","version":"0.9.145"}]');

  const oldCache = join(home, '.claude/plugins/cache/pstack-claude/pstack/0.9.145');
  mkdirSync(oldCache, { recursive: true });
  seedPinnedPstack(home, '0.9.146');
  seedMarketplace(home, { source: 'github', repo: 'michael-denyer/pstack-claude' });
  writeFileSync(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'pstack@pstack-claude': [{ scope: 'user', version: '0.9.145', installPath: oldCache }] },
  }));
  const ocDir = join(home, '.config/opencode'), ocJson = join(ocDir, 'opencode.json');
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(ocJson, JSON.stringify({ plugins: ['github:michael-denyer/pstack-claude#main'] }, null, 2) + '\n');

  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup', '--dry');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^would run node .*check-playbooks\.mjs <repo>\/pstack$/m);
  assert.match(r.stdout, /^would run claude plugin marketplace remove pstack-claude$/m);
  assert.match(r.stdout, /^would run claude plugin marketplace add https:\/\/github\.com\/michael-denyer\/pstack-claude\.git#v0\.9\.146$/m);
  assert.match(r.stdout, /^would run claude plugin install pstack@pstack-claude -s user$/m);
  assert.match(r.stdout, /^would run agy plugin uninstall pstack$/m);
  assert.match(r.stdout, /^would run agy plugin install /m);
  assert.match(r.stdout, /^would update ~\/\.config\/opencode\/opencode\.json$/m);
  assert.doesNotMatch(readFileSync(cLog, 'utf8'), /marketplace (remove|add)|plugin install/);
  assert.doesNotMatch(readFileSync(aLog, 'utf8'), /plugin (uninstall|install)/);
  assert.deepEqual(JSON.parse(readFileSync(ocJson, 'utf8')).plugins, ['github:michael-denyer/pstack-claude#main']);
  assert.equal(existsSync(join(home, '.agents/playbooks')), false);
});

test('opencode setup cleans dangling framework agent symlinks (e.g. removed critic.md) while keeping foreign links', () => {
  const home = tmp(), sd = join(tmp(), 's');
  stubClaude(sd, join(tmp(), 'l.txt'));
  seedPinnedPstack(home);
  const ocAgents = join(home, '.config/opencode/agents');
  mkdirSync(ocAgents, { recursive: true });
  const danglingCritic = join(ocAgents, 'critic.md');
  symlinkSync(join(ROOT_DIR, 'agents/critic.md'), danglingCritic);
  const foreignTarget = join(tmp(), 'comment-sicko.md');
  writeFileSync(foreignTarget, 'foreign\n');
  const foreignLink = join(ocAgents, 'comment-sicko.md');
  symlinkSync(foreignTarget, foreignLink);

  const env = mk(home, {}, `${sd}:${BASE}`);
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

test('setup: normal run creates bank and CLI links, installs plugins and skills, configures pstack, installs git hooks and runs bank check', () => {
  const home = tmp(), sd = join(tmp(), 's'), clog = join(tmp(), 'c.log'), glog = join(tmp(), 'g.log');
  stubClaude(sd, clog);
  writeFileSync(join(sd, 'graphify'), `#!/bin/sh\necho "$@" >> ${glog}\n`);
  chmodSync(join(sd, 'graphify'), 0o755);
  mkdirSync(join(home, '.config/opencode'), { recursive: true });
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(home, 'bank/.git')));
  assert.ok(lstatSync(join(home, '.config/luna-bank/framework')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.config/luna-bank/bank')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.local/bin/bank')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.claude/skills/curate')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.claude/rules/bank')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.config/opencode/plugins/memory-bank.js')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.agents/playbooks/orca.md')).isSymbolicLink());
  assert.ok(existsSync(join(home, '.claude/pstack-models.md')));
  assert.ok(lstatSync(join(home, '.git-hooks/post-checkout')).isSymbolicLink());
  assert.ok(lstatSync(join(home, '.git-hooks/post-merge')).isSymbolicLink());
  const calls = readFileSync(clog, 'utf8');
  assert.match(calls, /plugin install luna-bank@luna-bank/);
  assert.match(calls, /plugin install pstack@pstack-claude -s user/);
  assert.match(r.stdout, /^bank check: /m);
});

test('graphify step: installed runs graphify install --platform for claude and opencode; --dry reports commands instead', () => {
  const root = tmp(), stubs = join(root, 'stubs'), glog = join(root, 'g.log'), sd = join(tmp(), 's');
  mkdirSync(stubs, { recursive: true });
  stubClaude(sd, join(tmp(), 'c.log'));
  seedPinnedPstack(root);
  writeFileSync(join(stubs, 'graphify'), `#!/bin/sh\necho "$@" >> ${glog}\n`);
  chmodSync(join(stubs, 'graphify'), 0o755);
  const env = mk(root, {}, `${stubs}:${sd}:${BASE}`);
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
  const root = tmp(), bad = join(root, 'bad'), glog = join(root, 'g.log'), sd = join(tmp(), 's');
  mkdirSync(bad, { recursive: true });
  stubClaude(sd, join(tmp(), 'c.log'));
  seedPinnedPstack(root);
  writeFileSync(join(bad, 'graphify'), `#!/bin/sh\necho "$@" >> ${glog}\n[ "$1 $2 $3" = "install --platform claude" ] && exit 1\nexit 0\n`);
  chmodSync(join(bad, 'graphify'), 0o755);
  const noG = cleanPath();
  const r = run(mk(root, {}, `${noG}:${bad}:${sd}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /bank setup: graphify install --platform claude failed/);
  assert.match(r.stdout, /^installed graphify install --platform opencode$/m);
  const calls = readFileSync(glog, 'utf8').trim().split('\n');
  assert.deepEqual(calls, ['--version', 'install --platform claude', 'install --platform opencode']);
});

test('setup: conflicting link or configuration entry reports conflict, leaves entry unchanged, and exits 1', () => {
  const home = tmp(), sd = join(tmp(), 's');
  stubClaude(sd, join(tmp(), 'c.log'));
  seedPinnedPstack(home);
  mkdirSync(join(home, '.local/bin'), { recursive: true });
  writeFileSync(join(home, '.local/bin/bank'), 'custom-cli');
  const ocJson = join(home, '.config/opencode/opencode.json');
  mkdirSync(dirname(ocJson), { recursive: true });
  writeFileSync(ocJson, '{invalid');
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^conflict ~\/\.local\/bin\/bank/m);
  assert.match(r.stdout, /^conflict ~\/\.config\/opencode\/opencode\.json/m);
  assert.equal(readFileSync(join(home, '.local/bin/bank'), 'utf8'), 'custom-cli');
  assert.equal(readFileSync(ocJson, 'utf8'), '{invalid');
});

test('setup: pstack source or proposed playbooks preflight failure skips pstack mutations and playbook links, exits 1', () => {
  const home1 = tmp(), sd1 = join(tmp(), 's1'), cLog1 = join(tmp(), 'c1.log');
  stubClaude(sd1, cLog1, 'luna-bank');
  const missingTag = pstackGitFixture('0.9.145');
  const r1 = run(mk(home1, { GIT_CONFIG_KEY_0: `url.${missingTag}.insteadOf` }, `${sd1}:${BASE}`), 'setup');
  assert.equal(r1.status, 1, r1.stdout + r1.stderr);
  assert.match(r1.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog1, 'utf8'), /pstack/);
  assert.equal(existsSync(join(home1, '.agents/playbooks/orca.md')), false);

  const home2 = tmp(), sd2 = join(tmp(), 's2'), cLog2 = join(tmp(), 'c2.log');
  stubClaude(sd2, cLog2, 'luna-bank');
  const badPlaybooks = pstackGitFixture('0.9.146', 'console.error("bad"); process.exit(1);\n');
  const r2 = run(mk(home2, { GIT_CONFIG_KEY_0: `url.${badPlaybooks}.insteadOf` }, `${sd2}:${BASE}`), 'setup');
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /^failed check-playbooks\.mjs$/m);
  assert.doesNotMatch(readFileSync(cLog2, 'utf8'), /pstack/);
  assert.equal(existsSync(join(home2, '.agents/playbooks/orca.md')), false);
});

test('setup: failing final bank check reports findings and exits 1', () => {
  const home = tmp(), sd = join(tmp(), 's');
  stubClaude(sd, join(tmp(), 'c.log'));
  seedPinnedPstack(home);
  mkdirSync(join(home, 'bank/knowledge/global'), { recursive: true });
  writeFileSync(join(home, 'bank/knowledge/global/broken.md'), 'no frontmatter\n');
  const r = run(mk(home, {}, `${sd}:${BASE}`), 'setup');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /knowledge\/global\/broken\.md: missing frontmatter/);
});

const gitRepoWithHook = (hookName) => {
  const main = mkrepo('main', 'main'), root = dirname(main), stubs = join(root, 'stubs'), log = join(root, 'g.log');
  mkdirSync(stubs, { recursive: true });
  const g = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' });
  mkdirSync(join(main, '.git/hooks'), { recursive: true });
  symlinkSync(join(dirname(SCRIPT), '..', 'hooks/git', hookName), join(main, '.git/hooks', hookName));
  return { root, main, stubs, log, g };
};

test('post-checkout hook: matching main graph stamp copies main graph and stamps the copy without invoking graphify', () => {
  const { root, main, stubs, log, g } = gitRepoWithHook('post-checkout');
  const head = g(main, 'rev-parse', 'HEAD').stdout.trim();
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":[1]}\n');
  writeFileSync(join(main, 'graphify-out/.graphify_root'), '/old/root');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ head_sha: head, graph_sha256: 'abc', ok: true }));
  writeFileSync(join(stubs, 'graphify'), `#!/bin/sh\necho "$@" >> ${log}\nexit 1\n`);
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-copy'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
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
  const { root, main, stubs, log } = gitRepoWithHook('post-checkout');
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":["main"]}\n');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ head_sha: '0000000', ok: true }));
  writeFileSync(join(stubs, 'graphify'), [
    '#!/bin/sh',
    'if [ "$1" = "--help" ]; then echo "  update  incremental"; exit 0; fi',
    `echo "$@" >> ${log}`,
    'grep -q main graphify-out/graph.json && echo "copied-first" >> ' + log,
    'printf \'{"nodes":["updated"]}\\n\' > graphify-out/graph.json',
  ].join('\n') + '\n');
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-upd'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
  assert.equal(r.status, 0, r.stderr);
  const lines = readFileSync(log, 'utf8').trim().split('\n');
  assert.deepEqual(lines, ['update .', 'copied-first']);
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('post-checkout hook: stale main graph stamp without update copies main graph, runs extract, and stamps', () => {
  const { root, main, stubs, log } = gitRepoWithHook('post-checkout');
  mkdirSync(join(main, 'graphify-out'), { recursive: true });
  writeFileSync(join(main, 'graphify-out/graph.json'), '{"nodes":["main"]}\n');
  writeFileSync(join(main, 'graphify-out/meta.json'), JSON.stringify({ head_sha: '0000000', ok: true }));
  writeFileSync(join(stubs, 'graphify'), [
    '#!/bin/sh',
    'if [ "$1" = "--help" ]; then echo "  extract  full"; exit 0; fi',
    `echo "$@" >> ${log}`,
    'grep -q main graphify-out/graph.json && echo "copied-first" >> ' + log,
    'printf \'{"nodes":["extracted"]}\\n\' > graphify-out/graph.json',
  ].join('\n') + '\n');
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-ext'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['extract . --code-only --no-viz', 'copied-first']);
  assert.equal(JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8')).ok, true);
});

test('post-checkout hook: main graph unavailable extracts a graph and stamps it', () => {
  const { root, main, stubs, log } = gitRepoWithHook('post-checkout');
  writeFileSync(join(stubs, 'graphify'), `#!/bin/sh\necho "$@" >> ${log}\nmkdir -p graphify-out\nprintf '{"nodes":[]}\\n' > graphify-out/graph.json\n`);
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt = join(root, 'wt');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-fresh'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(log, 'utf8').trim(), 'extract . --code-only --no-viz');
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('post-merge hook: extracts graph, attempts clustering, and stamps extraction result', () => {
  const { main, stubs, log, g } = gitRepoWithHook('post-merge');
  g(main, 'checkout', '-q', '-b', 'side');
  writeFileSync(join(main, 'f.txt'), 'hi\n');
  g(main, 'add', 'f.txt');
  g(main, 'commit', '-q', '-m', 'side');
  g(main, 'checkout', '-q', 'main');
  writeFileSync(join(stubs, 'graphify'), [
    '#!/bin/sh',
    `echo "$@" >> ${log}`,
    'if [ "$1" = "extract" ]; then mkdir -p graphify-out; printf \'{"nodes":[2]}\\n\' > graphify-out/graph.json; exit 0; fi',
    'exit 1',
  ].join('\n') + '\n');
  chmodSync(join(stubs, 'graphify'), 0o755);
  const r = spawnSync('git', ['merge', '--no-ff', '-q', 'side', '-m', 'merge'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['extract . --code-only --no-viz', 'cluster-only . --no-label']);
  const meta = JSON.parse(readFileSync(join(main, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.match(meta.graph_sha256, /^[0-9a-f]{64}$/);
});

test('git graph hooks: copy, graphify, or hashing failure writes failed stamp when possible and does not block git', () => {
  const { root, main, stubs } = gitRepoWithHook('post-checkout');
  // graphify fails -> exit 0, failed stamp
  writeFileSync(join(stubs, 'graphify'), '#!/bin/sh\nexit 2\n');
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt1 = join(root, 'wt1');
  const r1 = spawnSync('git', ['worktree', 'add', '-q', wt1, '-b', 'w-gfail'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
  assert.equal(r1.status, 0, r1.stderr);
  const m1 = JSON.parse(readFileSync(join(wt1, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(m1.ok, false);
  assert.match(m1.error, /extract failed \(exit 2\)/);

  // copy fails (unreadable main graphify-out) -> exit 0, failed stamp
  if (process.getuid?.() !== 0) {
    mkdirSync(join(main, 'graphify-out'), { recursive: true });
    chmodSync(join(main, 'graphify-out'), 0o000);
    try {
      const wt2 = join(root, 'wt2');
      const r2 = spawnSync('git', ['worktree', 'add', '-q', wt2, '-b', 'w-cfail'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}` } });
      assert.equal(r2.status, 0, r2.stderr);
      const m2 = JSON.parse(readFileSync(join(wt2, 'graphify-out/meta.json'), 'utf8'));
      assert.equal(m2.ok, false);
      assert.equal(m2.error, 'copy failed');
    } finally { chmodSync(join(main, 'graphify-out'), 0o755); }
  }

  // hashing fails (extract writes graph.json, no sha256sum/shasum/node on PATH) -> exit 0, failed stamp
  writeFileSync(join(stubs, 'graphify'), '#!/bin/sh\nmkdir -p graphify-out\nprintf "{}" > graphify-out/graph.json\n');
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt3 = join(root, 'wt3'), minBin = tmp();
  for (const n of ['git', 'mkdir', 'rm', 'cp', 'date', 'cat', 'mv', 'tr']) {
    const d = bin(n);
    if (d) symlinkSync(join(d, n), join(minBin, n));
  }
  const r3 = spawnSync('git', ['worktree', 'add', '-q', wt3, '-b', 'w-hfail'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${minBin}` } });
  assert.equal(r3.status, 0, r3.stderr);
  const m3 = JSON.parse(readFileSync(join(wt3, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(m3.ok, false);
  assert.equal(m3.error, 'sha256 failed');
});

test('git graph hooks: graphify timeout writes failed timeout stamp and does not block git', () => {
  const { root, main, stubs } = gitRepoWithHook('post-checkout');
  writeFileSync(join(stubs, 'graphify'), '#!/bin/sh\nexec sleep 5\n');
  chmodSync(join(stubs, 'graphify'), 0o755);
  const wt = join(root, 'wt-to');
  const r = spawnSync('git', ['worktree', 'add', '-q', wt, '-b', 'w-to'], { cwd: main, encoding: 'utf8', env: { ...process.env, PATH: `${stubs}:${BASE}`, GRAPHIFY_HOOK_TIMEOUT: '0.2' } });
  assert.equal(r.status, 0, r.stderr);
  const meta = JSON.parse(readFileSync(join(wt, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, false);
  assert.equal(meta.error, 'extract timeout');
});
