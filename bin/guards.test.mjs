import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, writeFileSync, existsSync, utimesSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { SCRIPT, tmp, g, mkrepo } from './testkit.mjs';
// Same sanitize rule as guards.mjs:9 (session id -> marker name).
const markerOf = sid => join(tmpdir(), `bank-ctx-guard-${sid.replace(/\W/g, '')}`);

test('context-guard: warns at 150k on main thread only, Stop only in a hook loop once, never fails', () => {
  const d = tmp(), f = join(d, 't.jsonl');
  const a = (tok, side = false) => JSON.stringify({ type: 'assistant', isSidechain: side, message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cg = input => spawnSync('node', [SCRIPT, 'context-guard'], { input, encoding: 'utf8' });
  const guard = (lines, h = {}) => { writeFileSync(f, lines.join('\n') + '\n'); const r = cg(JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `s${Math.random()}`.replace('.', ''), ...h })); assert.equal(r.status, 0); return r.stdout; };
  assert.match(JSON.parse(guard([a(40000), a(160000)])).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  assert.equal(guard([a(160000), a(40000)]), '');
  assert.equal(guard([a(40000), a(160000, true), '{bad']), '', 'sidechain and junk ignored');
  assert.equal(guard([a(160000)], { hook_event_name: 'Stop' }), '', 'Stop outside a hook loop would force a continue');
  const sid = `loop${process.pid}`;
  assert.equal(JSON.parse(guard([a(160000)], { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid })).hookSpecificOutput.hookEventName, 'Stop');
  assert.equal(guard([a(160000)], { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid }), '', 'Stop warns once per session');
  rmSync(markerOf(sid));
  assert.match(guard([a(160000), a(0)]), /160k/, 'zero-usage synthetic message skipped');
  assert.match(JSON.parse(cg(JSON.stringify({ tokens: 160000 })).stdout).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  assert.equal(cg(JSON.stringify({ tokens: 1000 })).stdout, '');
  assert.equal(cg('{"transcript_path":"/nope"}').status, 0);
});

test('context-guard: stops at compact boundary, PreCompact resets Stop-loop marker', () => {
  const d = tmp(), f = join(d, 't.jsonl');
  const a = tok => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cb = postTokens => JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { postTokens } });
  const cg = input => spawnSync('node', [SCRIPT, 'context-guard'], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
  const guard = (lines, h = {}) => { writeFileSync(f, lines.join('\n') + '\n'); const r = cg(JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `s${Math.random()}`.replace('.', ''), ...h })); assert.equal(r.status, 0); return r.stdout; };
  assert.equal(guard([a(160000), cb(10000)]), '');
  assert.match(JSON.parse(guard([a(160000), cb(10000), a(155000)])).hookSpecificOutput.additionalContext, /Context 155k tokens/);
  const sid = `loop-compact-${process.pid}`, mark = markerOf(sid);
  rmSync(mark, { force: true });
  const stopH = { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid };
  assert.match(JSON.parse(guard([a(160000)], stopH)).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  assert.equal(guard([a(160000)], stopH), '', 'second Stop is silent');
  const pc = cg({ hook_event_name: 'PreCompact', session_id: sid });
  assert.equal(pc.status, 0);
  assert.equal(pc.stdout, '');
  assert.match(JSON.parse(guard([a(160000), cb(10000), a(155000)], stopH)).hookSpecificOutput.additionalContext, /Context 155k tokens/);
  rmSync(mark, { force: true });
  assert.equal(existsSync(mark), false, 'cleanup hits the sanitized marker path');
});

test('git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; blocks merged PR push', () => {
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

test('context-guard: bank log nudge at turn 10/20 with no log, silent when a log newer than session start exists', () => {
  const bank = tmp(), repo = mkrepo('nudge-proj'), logdir = join(bank, 'work', 'nudge-proj', 'log');
  const cg = payload => spawnSync('node', [SCRIPT, 'context-guard'], { input: JSON.stringify(payload), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  const turn = sid => { const r = cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: repo }); assert.equal(r.status, 0); return r.stdout; };
  const sid = `nudge${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  try {
    for (let i = 1; i <= 9; i++) assert.equal(turn(sid), '', `turn ${i} silent`);
    const o10 = JSON.parse(turn(sid));
    assert.equal(o10.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(o10.hookSpecificOutput.additionalContext, /10 user turns this session, no bank log written yet/);
    for (let i = 11; i <= 19; i++) assert.equal(turn(sid), '', `turn ${i} silent`);
    assert.match(JSON.parse(turn(sid)).hookSpecificOutput.additionalContext, /10 user turns this session/, 'turn 20 fires again');
  } finally { rmSync(tf, { force: true }); }
  const sid2 = `logged${process.pid}`, tf2 = join(tmpdir(), `bank-turns-${sid2}`);
  rmSync(tf2, { force: true });
  mkdirSync(logdir, { recursive: true });
  const lf = join(logdir, '2026-01-01-0100-a.md'); // future mtime: newer than any session start in this test
  writeFileSync(lf, 'log');
  const fut = new Date(Date.now() + 60000); utimesSync(lf, fut, fut);
  try {
    for (let i = 1; i <= 10; i++) assert.equal(turn(sid2), '', `turn ${i} silent with session-fresh log`);
  } finally { rmSync(tf2, { force: true }); }
  rmSync(lf, { force: true });

  // A real log whose slug contains "-stub-" should count as a log and not be ignored as a stub
  const sid3 = `stubslug${process.pid}`, tf3 = join(tmpdir(), `bank-turns-${sid3}`);
  rmSync(tf3, { force: true });
  const lf3 = join(logdir, '2026-10-29-1200-my-stub-notes.md');
  writeFileSync(lf3, 'log');
  utimesSync(lf3, fut, fut);
  try {
    for (let i = 1; i <= 10; i++) assert.equal(turn(sid3), '', `turn ${i} silent with log having -stub- in slug`);
  } finally { rmSync(tf3, { force: true }); }
});

test('context-guard: turn counter only on UserPromptSubmit; token warn path unchanged alongside it', () => {
  const sid = `stopsid${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  const cg = payload => spawnSync('node', [SCRIPT, 'context-guard'], { input: JSON.stringify(payload), encoding: 'utf8' });
  try {
    for (let i = 0; i < 12; i++) cg({ hook_event_name: 'Stop', stop_hook_active: true, session_id: sid, tokens: 1000 });
    cg({ hook_event_name: 'PreCompact', session_id: sid });
    assert.equal(existsSync(tf), false, 'Stop/PreCompact never create the turn counter');
    assert.match(JSON.parse(cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, tokens: 160000 }).stdout).hookSpecificOutput.additionalContext, /Context 160k tokens/);
  } finally { rmSync(tf, { force: true }); }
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

test('git-guard: git slower than 2s (loaded machine) still denies a checkout away from main', () => {
  const repo = mkrepo('slow', 'main'), shim = tmp();
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(shim, 'git'), `#!/bin/sh\nsleep 3\nexec ${real} "$@"\n`); chmodSync(join(shim, 'git'), 0o755);
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git checkout other' }, cwd: repo });
  const r = spawnSync('node', [SCRIPT, 'git-guard'], { input, encoding: 'utf8', env: { ...process.env, PATH: shim + delimiter + process.env.PATH } });
  assert.equal(r.status, 0); assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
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

