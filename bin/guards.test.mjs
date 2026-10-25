import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, g } from './testkit.mjs';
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
  const repo = join(tmp(), 'r'); mkdirSync(repo);
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'i');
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
