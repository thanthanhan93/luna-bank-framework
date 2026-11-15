import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { t, REC_SID, bank, repo, withMode, exec, evalPerm } from './testkit.mjs';

// Guard engine, before-tool moment (task 15). Routed here: tool.hook('execute.before') -> `bank guard run before-tool --cli opencode`, plus permission.hook('evaluate').
// NOT RECORDED: fixtures for hook.tool.execute.before and hook.permission.evaluate do not exist yet (task 24's live run dumps them with BANK_DUMP_EVENTS), so these payloads are hand-built from the opencode 2.1.0 binary shape { tool, sessionID, input }.
// Routed: prompt-submit (block, inject), before-tool (block), after-tool (inject); tests for prompt-submit and after-tool are at the end of this file.
// NOT ROUTED on opencode: session.hook('compaction') (recorded payload is only {sessionID}; spec cell is "rewrite request"), turn end (observe only, no continue).
// A guard on those events does not run on opencode; `bank check` warns. Non-shell resource keys (filePath, path, file_path) are UNVERIFIED: only `shell` was probed.
// The adapter emits only deny (no ask kind): a stale ask reply degrades to no verdict.
// The stub replies are the canonical Claude Code hook JSON that bin/feature/guard-reply.test.mjs pins.

test('guard run before-tool: shell call sends the canonical payload with tool_name Bash', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' });
  const [c, ...rest] = p.calls();
  assert.equal(rest.length, 0);
  assert.deepEqual(c.a, ['guard', 'run', 'before-tool', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(c.input), { hook_event_name: 'PreToolUse', session_id: REC_SID, cwd: repo, tool_name: 'Bash', tool_input: { command: 'ls' } });
}));

test('child session: execute.before sends agent_id and agent_type, main session sends neither', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, 'ses_child_a');
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, 'ses_child_noagent');
  const [c, m, n] = p.calls().map(x => JSON.parse(x.input));
  assert.equal(c.agent_id, 'ses_child_a');
  assert.equal(c.agent_type, 'probe-cap');
  assert.equal('agent_id' in m || 'agent_type' in m, false);
  assert.equal(n.agent_id, 'ses_child_noagent');
  assert.equal('agent_type' in n, false);
}));

test('guard block: execute.before throws the reply reason verbatim', () => withMode('deny', async p => {
  await assert.rejects(exec(p, 'shell', { command: 'rm x' }), e => e.message === 'g-one: no rm here');
}));

test('guard block without a reason: throws the fixed fallback', () => withMode('noreason', async p => {
  await assert.rejects(exec(p, 'shell', { command: 'rm x' }), e => e.message === 'guard: blocked (no reason given)');
}));

test('guard block covers every tool, not only shell', () => withMode('deny', async p => {
  await assert.rejects(exec(p, 'edit', { filePath: '/x/a.txt' }), e => e.message === 'g-one: no rm here');
  const [c] = p.calls(), i = JSON.parse(c.input);
  assert.equal(i.tool_name, 'Edit'); assert.deepEqual(i.tool_input, { file_path: '/x/a.txt' });
}));

test('tool name normalisation table', () => withMode('allow', async p => {
  const rows = [['shell', 'Bash'], ['Shell', 'Bash'], ['bash', 'Bash'], ['BASH', 'Bash'], ['read', 'Read'], ['write', 'Write'], ['grep', 'Grep']];
  for (const [name] of rows) await exec(p, name, { command: 'ls', filePath: '/x' });
  assert.deepEqual(p.calls().map(c => JSON.parse(c.input).tool_name), rows.map(r => r[1]));
}));

test('guard ask reply: execute.before treats an ask decision as no verdict (no ask kind)', () => withMode('askreply', async p => {
  await exec(p, 'shell', { command: 'rm x' });
  const e = await evalPerm(p, 'shell', 'rm x');
  assert.equal(e.effect, 'allow'); assert.equal(e.message, undefined);
}));
test('guard inject reply at before-tool: no throw, no verdict, evaluate leaves the call alone', () => withMode('inject', async p => {
  await exec(p, 'shell', { command: 'rm x' });
  assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow');
}));

test('guard deny path: permission.evaluate sets deny for the matching call when the throw was swallowed', () => withMode('deny', async p => {
  await exec(p, 'shell', { command: 'rm x' }).catch(() => {});
  const e = await evalPerm(p, 'shell', 'rm x');
  assert.equal(e.effect, 'deny'); assert.equal(e.message, 'g-one: no rm here');
}));

test('permission.evaluate leaves an unmatched call alone', () => withMode('deny', async p => {
  const before = await evalPerm(p, 'shell', 'rm x');
  assert.equal(before.effect, 'allow'); assert.equal(p.calls().length, 0); // no cached verdict, no spawn
  await exec(p, 'shell', { command: 'rm x' }).catch(() => {});
  const e = await evalPerm(p, 'shell', 'ls');
  assert.equal(e.effect, 'allow'); assert.equal(e.message, undefined);
}));

test('permission.evaluate consumes the verdict: a second evaluate for the same call is not denied', () => withMode('deny', async p => {
  await exec(p, 'shell', { command: 'rm x' }).catch(() => {});
  assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'deny');
  assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow');
}));

test('a later execute.before replaces the stale verdict', async () => {
  let p;
  await withMode('deny', async q => { p = q; await exec(p, 'shell', { command: 'rm x' }).catch(() => {}); });
  // same plugin instance, next call answered by the stub in allow mode (the stub reads STUB_MODE per spawn)
  const prev = { m: process.env.STUB_MODE, l: process.env.STUB_LOG };
  process.env.STUB_MODE = 'allow'; process.env.STUB_LOG = join(t(), 'log2');
  try { await exec(p, 'shell', { command: 'ls' }); } finally { for (const [k, v] of [['STUB_MODE', prev.m], ['STUB_LOG', prev.l]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow');
});

test('guard failure modes all let the call through', async () => {
  for (const mode of ['garbage', 'array', 'nohso', 'empty', 'crash', 'allow']) {
    await withMode(mode, async p => {
      await exec(p, 'shell', { command: 'rm x' });
      assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow', mode);
    });
  }
});

test('guard dispatcher timeout: a hanging bank lets the call through', async () => {
  const prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  process.env.BANK_ADAPTER_TIMEOUT_MS = '2000'; // the stub must start and log its call before the timeout kills it, also under full-suite load
  try {
    await withMode('hang', async p => {
      // Not p.calls(): the hanging stub logs only once node has started, and under a loaded suite the budget kills it first (flaky in full runs).
      const t0 = Date.now();
      await exec(p, 'shell', { command: 'rm x' });
      assert.ok(Date.now() - t0 >= 450, 'the adapter waited for the guard until its budget');
      assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow');
    });
  } finally { if (prev === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = prev; }
});

test('tool input with quotes, newlines and unicode reaches the guard intact', () => withMode('allow', async p => {
  const command = 'echo "a b" \'c\'\n\u00e9cho \u00fc';
  await exec(p, 'shell', { command });
  assert.equal(JSON.parse(p.calls()[0].input).tool_input.command, command);
}));
