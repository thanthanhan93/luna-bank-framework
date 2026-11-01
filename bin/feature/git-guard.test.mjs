import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, g, mkrepo } from '../testkit.mjs';

test('git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; allows push on main and in worktree without gh stub', () => {
  const repo = mkrepo('r', 'main');
  const wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat');
  const gg = input => spawnSync('node', [SCRIPT, 'git-guard'], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
  const hook = (command, cwd = repo, tool_name = 'Bash') => {
    const r = gg({ hook_event_name: 'PreToolUse', tool_name, tool_input: { command }, cwd });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  const isDeny = (stdout, pat) => {
    const o = JSON.parse(stdout);
    assert.equal(o.hookSpecificOutput?.hookEventName, 'PreToolUse');
    assert.equal(o.hookSpecificOutput?.permissionDecision, 'deny');
    if (pat) assert.match(o.hookSpecificOutput?.permissionDecisionReason, pat);
  };
  assert.equal(hook('git checkout feat', repo, 'Edit'), '');
  isDeny(hook('git checkout feat', repo), /main checkout stays on main/);
  assert.equal(hook('git checkout -- f.txt', repo), '');
  assert.equal(hook('git switch main', repo), '');
  isDeny(hook('git checkout -b x', repo), /main checkout stays on main/);
  assert.equal(hook('git checkout other', wt), '');
  assert.equal(hook('ls', repo), '');
  const bad = gg('{bad json');
  assert.equal(bad.status, 0); assert.equal(bad.stdout, '');
  assert.equal(hook('git push', repo), '');
  assert.equal(hook('git push', wt), '');
  isDeny(hook('echo hi && git switch feat', repo), /main checkout stays on main/);
});

test('git-guard: push is denied when gh reports the branch PR MERGED, allowed when OPEN', () => {
  const repo = mkrepo('r-merged', 'main');
  const wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat');
  const shim = tmp('ghshim-'), argsLog = join(shim, 'args.log');
  writeFileSync(join(shim, 'gh'), `#!/bin/sh\necho "$@" >> "${argsLog}"\necho "$GH_STATE"\n`, { mode: 0o755 });
  const push = (state, cwd, command = 'git push') => {
    const r = spawnSync('node', [SCRIPT, 'git-guard'], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd }),
      env: { ...process.env, PATH: `${shim}:${process.env.PATH}`, GH_STATE: state },
      encoding: 'utf8'
    });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  const o = JSON.parse(push('MERGED', wt));
  assert.equal(o.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(o.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(o.hookSpecificOutput.permissionDecisionReason, /PR for feat is merged/);
  assert.match(readFileSync(argsLog, 'utf8'), /^pr view feat --json state/m);
  assert.equal(push('OPEN', wt), '');
  assert.equal(push('MERGED', repo), '', 'main branch is never gh-checked');
});

test('git-guard: git global options before the verb do not bypass the deny', () => {
  const repo = mkrepo('r-gopt', 'main');
  const wt = join(tmp(), 'wt');
  g(repo, 'worktree', 'add', '-q', wt, '-b', 'feat');
  const hook = (command, cwd) => {
    const r = spawnSync('node', [SCRIPT, 'git-guard'], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd }), encoding: 'utf8' });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  const deny = /main checkout stays on main/;
  const forms = [`git -C ${repo} checkout x`, 'git --no-pager checkout x', 'git -c k=v switch x', 'git --git-dir=.git --work-tree=. checkout x', 'git -C "a b" -p checkout x'];
  for (const c of forms) {
    const o = JSON.parse(hook(c, repo) || '{}');
    assert.equal(o.hookSpecificOutput?.permissionDecision, 'deny', c);
    assert.match(o.hookSpecificOutput.permissionDecisionReason, deny, c);
    assert.equal(hook(c, wt), '', `worktree free: ${c}`);
  }
  assert.equal(hook('git -C x status', repo), '');
  assert.equal(hook('git status -C x', repo), '');
  assert.equal(hook('git --no-pager log --grep checkout', repo), '');
});

test('git-guard: worktree add reminds on unclaimed branch, silent when a claim matches; deny paths untouched', () => {
  const bank = tmp(), repo = mkrepo('wt-proj'), bd = join(bank, 'work', 'wt-proj', 'backlog');
  const gg = (command, cwd = repo) => { const r = spawnSync('node', [SCRIPT, 'git-guard'], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd }), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }); assert.equal(r.status, 0); return r.stdout; };
  const o = JSON.parse(gg('git worktree add .worktrees/feat-a -b feat-a'));
  assert.equal(o.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.match(o.hookSpecificOutput.additionalContext, /worktree feat-a has no claimed backlog item/);
  assert.equal(o.hookSpecificOutput.permissionDecision, undefined, 'reminder, not a deny');
  assert.match(JSON.parse(gg('git worktree add ../somewhere -B feat-b')).hookSpecificOutput.additionalContext, /worktree feat-b has no claimed/);
  mkdirSync(bd, { recursive: true });
  writeFileSync(join(bd, 'feat-a.md'), '---\n---\n# feat a\n');
  writeFileSync(join(bd, 'feat-a.claim'), 'feat-a\n');
  assert.equal(gg('git worktree add .worktrees/feat-a -b feat-a'), '', 'open claim matching the branch silences it');
  writeFileSync(join(bd, 'feat-c.claim'), 'feat-c\n'); // done item leftover: no open feat-c.md
  assert.match(JSON.parse(gg('git worktree add .worktrees/x -b feat-c')).hookSpecificOutput.additionalContext, /feat-c has no claimed/);
  assert.equal(gg('git worktree add .worktrees/y -b y', tmp()), '', 'non-git cwd skips silently');
  assert.equal(JSON.parse(gg('git checkout other')).hookSpecificOutput.permissionDecision, 'deny', 'deny path untouched');
});

test('git-guard: resolves project name inside a git submodule', () => {
  const bank = tmp(), root = tmp('submod-');
  const gitdir = join(root, 'repo', '.git', 'modules', 'my-submod.git');
  mkdirSync(gitdir, { recursive: true });
  const worktree = join(root, 'subwork');
  mkdirSync(worktree);
  const gitRun = (d, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d, encoding: 'utf8' });
  gitRun(gitdir, 'init', '--bare', '-q');
  writeFileSync(join(gitdir, 'config'), '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tworktree = ' + worktree + '\n');
  writeFileSync(join(worktree, '.git'), 'gitdir: ' + gitdir + '\n');

  const gg = command => {
    const r = spawnSync('node', [SCRIPT, 'git-guard'], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: worktree }),
      env: { ...process.env, MEMORY_BANK: bank },
      encoding: 'utf8'
    });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  // paths.project() returns basename(g), which for '.../.git/modules/my-submod.git' is 'my-submod.git'
  const subBd = join(bank, 'work', 'my-submod.git', 'backlog');
  mkdirSync(subBd, { recursive: true });
  writeFileSync(join(subBd, 'feat-sub.md'), '---\n---\n# feat sub\n');
  writeFileSync(join(subBd, 'feat-sub.claim'), 'feat-sub\n');
  assert.equal(gg('git worktree add .worktrees/feat-sub -b feat-sub'), '', 'open claim under submodule project silences reminder');
});
