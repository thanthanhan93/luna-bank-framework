import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, mkput, mkrepo, put as putBank, spawnBank } from '../../bin/testkit.mjs';
import { UNROUTED } from '../../bin/entity/guard.mjs';
import { today } from '../../bin/infra/time.mjs';
import {
  REC_SID, ev, ERR, withEnv, pollUntil,
  exec, evalPerm, prompt, after, ctxCall,
  createHarness,
} from './harness.mjs';

const { t, repo, withMode, withCustom, spawnReal } = createHarness({ tmp, mkrepo, mkput, spawnBank });

// Guard engine, before-tool moment. Routed here: tool.hook('execute.before') -> `bank guard run before-tool --cli opencode`, plus permission.hook('evaluate').
// NOT RECORDED: fixtures for hook.tool.execute.before and hook.permission.evaluate do not exist yet, so these payloads are hand-built from the opencode 2.1.0 binary shape { tool, sessionID, input }.
// Routed: prompt-submit (block, inject), before-tool (block), after-tool (inject).
// NOT ROUTED on opencode: session.hook('compaction') (recorded payload is only {sessionID}; spec cell is "rewrite request"), turn end (observe only, no continue).
// A guard on those events does not run on opencode; `bank check` warns. Non-shell resource keys (filePath, path, file_path) are UNVERIFIED: only `shell` was probed.
// The adapter emits only deny (no ask kind): a stale ask reply degrades to no verdict.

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

test('guard failure modes all let the call through', () => withMode('allow', async p => {
  for (const mode of ['garbage', 'array', 'nohso', 'empty', 'crash', 'allow']) {
    process.env.STUB_MODE = mode;
    await exec(p, 'shell', { command: 'rm x' });
    assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow', mode);
  }
}));

test('guard dispatcher timeout: a hanging bank lets the call through', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_HANG_MS ?? '550' }, () => withMode('hang', async p => {
  // Not p.calls(): the hanging stub logs only once node has started, and under a loaded suite the budget kills it first (flaky in full runs).
  const t0 = Date.now();
  await exec(p, 'shell', { command: 'rm x' });
  assert.ok(Date.now() - t0 >= 450, 'the adapter waited for the guard until its budget');
  assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow');
})));

test('tool input with quotes, newlines and unicode reaches the guard intact', () => withMode('allow', async p => {
  const command = 'echo "a b" \'c\'\n\u00e9cho \u00fc';
  await exec(p, 'shell', { command });
  assert.equal(JSON.parse(p.calls()[0].input).tool_input.command, command);
}));

// Owner decision 2026-11-15 (PR #460): opencode has no user-only channel (no toast; a synthetic message is read by the model, probed 2026-11-14 on 2.2.6), so a failing guard is recorded for audit only and nothing reaches the session.
const MSG = 'guard g-broken: error occurred';
test('guard systemMessage on every routed moment puts nothing in the session, still runs the guard (which records the signal), and fails open', async () => {
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withMode('system_msg', async p => {
      await exec(p, 'shell', { command: 'ls' });
      assert.equal((await evalPerm(p, 'shell', 'ls')).effect, 'allow');
      const a = await after(p, 'shell', { command: 'ls' });
      assert.deepEqual(a.result.content, [{ type: 'text', text: 'out' }]);
      assert.equal((await prompt(p, 'hi')).prompt.text, 'hi');
      const sys = await ctxCall(p, 'ses_child_a');
      assert.ok(!sys.some(x => x.text.includes(MSG)), 'no notice in the system prompt');
      assert.deepEqual(p.told, [], 'no synthetic message');
      assert.deepEqual(p.calls().map(c => c.a[2]).sort(), ['after-tool', 'before-tool', 'prompt-submit', 'subagent-start'], 'each moment ran bank guard run, the call that records the signal');
    });
  } finally { console.error = prev; }
  assert.equal(errs.filter(e => e === `bank: guard: ${MSG}`).length, 4, errs.join('\n'));
});

test('shell call with a missing or empty command spawns no guard; a non-shell tool still does', () => withMode('allow', async p => {
  await exec(p, 'shell', {}); await exec(p, 'shell', { command: '' });
  assert.equal(p.calls().length, 0);
  await exec(p, 'read', { filePath: '/x' });
  assert.equal(p.calls().length, 1);
}));

// prompt-submit moment: session.hook('prompt') payload { sessionID, messageID, prompt: { text }, metadata, delivery } (docs/research/cli-effect-parity/opencode.md:42; NOT RECORDED, hand-built).
test('prompt-submit block: the prompt hook throws the reply reason; the dispatcher gets the canonical payload', () => withMode('pblock', async p => {
  await assert.rejects(prompt(p, 'hello SMOKE'), /g-pb: no prompt/);
  const c = p.calls().find(x => x.a[2] === 'prompt-submit');
  assert.deepEqual(c.a, ['guard', 'run', 'prompt-submit', '--cli', 'opencode']);
  const i = JSON.parse(c.input);
  assert.equal(i.hook_event_name, 'UserPromptSubmit'); assert.equal(i.prompt, 'hello SMOKE'); assert.equal(i.session_id, REC_SID);
}));
test('prompt-submit block wins: the throw leaves the prompt text unchanged', () => withMode('pblock', async p => {
  const e = { sessionID: REC_SID, messageID: 'm1', prompt: { text: 'hello SMOKE' }, metadata: {}, delivery: 'immediate' };
  assert.equal(typeof p.hooks.prompt, 'function');
  await assert.rejects(p.hooks.prompt(e), /g-pb: no prompt/);
  assert.equal(e.prompt.text, 'hello SMOKE');
}));
test('prompt-submit inject: additionalContext is appended to e.prompt.text, original text kept first', () => withMode('inject', async p => {
  const e = await prompt(p, 'hello');
  assert.equal(e.prompt.text, 'hello\n\ng-inj: remember x');
}));
test('prompt-submit: allow leaves the prompt unchanged', () => withMode('allow', async p => {
  assert.equal((await prompt(p, 'hello')).prompt.text, 'hello');
}));
test('prompt-submit: crash, garbage and hang let the prompt through unchanged', () => withMode('crash', async p => {
  for (const m of ['crash', 'garbage', 'hang']) {
    await withEnv({ STUB_MODE: m, ...(m === 'hang' ? { BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SHORT_HANG_MS ?? '200' } : {}) }, async () => {
      assert.equal((await prompt(p, 'hello')).prompt.text, 'hello');
    });
  }
}));
test('prompt-submit: empty or missing prompt text spawns no guard', () => withMode('pblock', async p => {
  await prompt(p, ''); await p.hooks.prompt({ sessionID: REC_SID }).catch(() => {});
  assert.equal(p.calls().length, 0);
}));

// after-tool moment: tool.hook('execute.after') payload { tool, sessionID, input, status, result: { content } } (NOT RECORDED, hand-built; bank knowledge/global/opencode-v2.md:9).
test('child session: execute.after sends agent_id and agent_type, main session sends neither', () => withMode('allow', async p => {
  await after(p, 'shell', { command: 'ls' }, {}, 'ses_child_a');
  await after(p, 'shell', { command: 'ls' }, {}, REC_SID);
  const [c, m] = p.calls().map(x => JSON.parse(x.input));
  assert.deepEqual([c.hook_event_name, c.agent_id, c.agent_type], ['PostToolUse', 'ses_child_a', 'probe-cap']);
  assert.equal('agent_id' in m || 'agent_type' in m, false);
}));
test('after-tool inject: a successful call gets the context pushed as a text part; the payload is canonical', () => withMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'echo smoke-ok' });
  assert.deepEqual(e.result.content.at(-1), { type: 'text', text: 'g-inj: remember x' });
  assert.equal(e.result.content.length, 2);
  const c = p.calls().find(x => x.a[2] === 'after-tool');
  assert.deepEqual(c.a, ['guard', 'run', 'after-tool', '--cli', 'opencode']);
  const i = JSON.parse(c.input);
  assert.equal(i.hook_event_name, 'PostToolUse'); assert.equal(i.tool_name, 'Bash'); assert.equal(i.tool_input.command, 'echo smoke-ok');
}));
test('after-tool payload carries tool_response: the text parts of the result, like Claude Code', () => withMode('allow', async p => {
  await after(p, 'shell', { command: 'ls' }, { result: { content: [{ type: 'text', text: 'a' }, { type: 'image', url: 'x' }, { type: 'text', text: 'b' }] } });
  assert.equal(JSON.parse(p.calls().find(x => x.a[2] === 'after-tool').input).tool_response, 'a\nb');
}));
test('after-tool: a failed tool call (result.metadata.exit != 0) spawns no guard and pushes nothing', () => withMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'false' }, ERR);
  assert.equal(e.result.content.length, 1);
  assert.equal(p.calls().length, 0);
}));
test('after-tool: exit 0 counts as success', () => withMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'true' }, { result: { content: [{ type: 'text', text: 'out' }], metadata: { exit: 0 } } });
  assert.equal(e.result.content.length, 2);
}));
test('after-tool: allow, crash, garbage and hang push nothing and do not throw', () => withMode('allow', async p => {
  for (const m of ['allow', 'crash', 'garbage', 'hang']) {
    await withEnv({ STUB_MODE: m, ...(m === 'hang' ? { BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SHORT_HANG_MS ?? '200' } : {}) }, async () => {
      assert.equal((await after(p, 'shell', { command: 'ls' })).result.content.length, 1);
    });
  }
}));
test('after-tool: a block-shaped reply is not an inject: nothing pushed, no throw', () => withMode('deny', async p => {
  assert.equal((await after(p, 'shell', { command: 'ls' })).result.content.length, 1);
}));
test('after-tool: a result without a content array does not throw', () => withMode('inject', async p => {
  await after(p, 'shell', { command: 'ls' }, { result: {} });
}));
test('after-tool: git-guard is not run (one guard spawn, no git-guard spawn)', () => withMode('inject', async p => {
  await after(p, 'shell', { command: 'git checkout -b x' });
  assert.deepEqual(p.calls().map(x => x.a[2]), ['after-tool']);
}));
test('no guard call for an UNROUTED opencode moment: compaction and turn end spawn no `guard run`', () => withMode('deny', async p => {
  const moments = UNROUTED.filter(u => u.cli === 'opencode').map(u => u.moment);
  assert.deepEqual(moments, ['pre-compact']);
  await p.hooks.compaction({ sessionID: REC_SID });
  p.emit(ev('session.execution.succeeded', REC_SID));
  await pollUntil(() => p.allCalls().some(c => c.a[0] === 'context-check') && p.allCalls().filter(c => c.a[0] === 'log-stub').length >= 2);
  for (const m of moments) assert.equal(p.calls().filter(c => c.a[0] === 'guard' && c.a[2] === m).length, 0);
  assert.equal(p.calls().filter(c => c.a[0] === 'guard' && !['before-tool', 'prompt-submit', 'after-tool', 'subagent-start'].includes(c.a[2])).length, 0);
}));

test('prompt submit: runs prompt-submit guard on both CLIs and context-check on Claude Code', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.deepEqual(hooksJson.UserPromptSubmit.flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1])), ['context-check', 'guard run prompt-submit --cli claude']);
  const b = t(), r = mkrepo('psboth'), tr = join(t(), 'tr.jsonl');
  writeFileSync(tr, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 189990, cache_creation_input_tokens: 0 } } }) + '\n');
  mkput(0)(b, 'guards/global/pg/GUARD.md', '---\nid: pg\nbehaviour: p\nfact: p\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: prompt-submit\neffect: inject\n---\nprompt note\n');
  mkput(0)(b, 'guards/global/pg/check.mjs', 'export default () => ({ fire: true });\n');
  const cc = spawnReal(b, r, ['context-check'], { hook_event_name: 'UserPromptSubmit', session_id: 'ps-1', transcript_path: tr, cwd: r });
  assert.match(JSON.parse(cc.stdout).hookSpecificOutput.additionalContext, /Context 190k tokens/);
  const cg = spawnReal(b, r, ['guard', 'run', 'prompt-submit', '--cli', 'claude'], { hook_event_name: 'UserPromptSubmit', session_id: 'ps-1', cwd: r, prompt: 'hi' });
  assert.match(JSON.parse(cg.stdout).hookSpecificOutput.additionalContext, /prompt note/);
  await withMode('inject', async p => {
    const e = await prompt(p, 'hi');
    assert.equal(e.prompt.text, 'hi\n\ng-inj: remember x');
  });
});

test('before tool: runs before-tool guard, git-guard on Bash/shell, and agent-isolation on Claude Agent calls', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.deepEqual(hooksJson.PreToolUse.map(g => [g.matcher ?? '*', g.hooks[0].command.split('bank.mjs" ')[1]]), [
    ['Bash', 'git-guard'],
    ['Agent', 'agent-isolation'],
    ['*', 'guard run before-tool --cli claude'],
  ]);
  const b = t(), r = mkrepo('btboth', 'main');
  mkput(0)(b, 'guards/global/bg/GUARD.md', '---\nid: bg\nbehaviour: b\nfact: b\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: before-tool\neffect: block\nmatch-tool: Read\n---\nno read\n');
  assert.equal(JSON.parse(spawnReal(b, r, ['git-guard'], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git checkout x' }, cwd: r }).stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(JSON.parse(spawnReal(b, r, ['agent-isolation'], { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'researcher', isolation: 'worktree', prompt: 'x' } }).stdout).hookSpecificOutput.updatedInput.isolation, undefined);
  assert.equal(JSON.parse(spawnReal(b, r, ['guard', 'run', 'before-tool', '--cli', 'claude'], { hook_event_name: 'PreToolUse', session_id: 'bt-1', cwd: r, tool_name: 'Read', tool_input: { file_path: '/x' } }).stdout).hookSpecificOutput.permissionDecision, 'deny');
  await withMode('allow', async p => {
    await exec(p, 'shell', { command: 'ls' });
    await exec(p, 'read', { filePath: '/x' });
    const cmds = p.allCalls().filter(c => c.a[0] === 'git-guard' || c.a[0] === 'guard').map(c => c.a[0]);
    assert.deepEqual(cmds.slice(0, 2).sort(), ['git-guard', 'guard']);
    assert.deepEqual(cmds.slice(2), ['guard']);
  });
});

test('opencode git guard: deny throws git-guard reason before applying before-tool guard reply', async () => {
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withCustom(`
      const a = process.argv.slice(2);
      if (a[0] === 'git-guard') process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'git-guard: main stays on main' } }));
      if (a[0] === 'guard') process.stdout.write(JSON.stringify({ systemMessage: 'guard g-other: err', hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'g-other: blocked' } }));
    `, async p => {
      await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'git-guard: main stays on main');
      assert.equal(errs.filter(e => e.includes('g-other')).length, 0);
      const perm = { sessionID: REC_SID, action: 'shell', resources: ['git checkout x'], effect: 'allow' };
      await p.perms.evaluate(perm);
      assert.equal(perm.effect, 'allow');
    });
  } finally { console.error = prev; }
});

test('before tool: git-guard or guard error produces no denial and allows other checks to decide', async () => {
  const modeFile = join(t(), 'mode');
  writeFileSync(modeFile, 'gg-err-allow');
  const script = `
    import { readFileSync } from 'node:fs';
    const mode = readFileSync(${JSON.stringify(modeFile)}, 'utf8').trim(), a = process.argv.slice(2);
    if (a[0] === 'git-guard') {
      if (mode === 'gg-err-allow' || mode === 'gg-err-gblock') process.exit(2);
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'gg-denied' } }));
    }
    if (a[0] === 'guard') {
      if (mode === 'g-err-ggdeny') process.exit(2);
      if (mode === 'gg-err-gblock') process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'guard-denied' } }));
    }
  `;
  await withCustom(script, async p => {
    await p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } });
    writeFileSync(modeFile, 'gg-err-gblock');
    await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'guard-denied');
    writeFileSync(modeFile, 'g-err-ggdeny');
    await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'gg-denied');
  });
});

test('before tool: git-guard or guard timeout produces no denial and allows other checks to decide', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_HANG_PAIR_MS ?? '2000' }, async () => {
  // Each case hangs one child and expects the fast sibling to finish within the budget; run all 3 in parallel (keyed by command/session) so wall time is one budget, not three.
  const script = `
    import { readFileSync } from 'node:fs';
    const mode = JSON.parse(readFileSync(0, 'utf8')).tool_input.command.split(' ').at(-1), a = process.argv.slice(2);
    if (a[0] === 'git-guard') {
      if (mode === 'gg-hang-allow' || mode === 'gg-hang-gblock') setInterval(() => {}, 1000);
      else process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'gg-denied' } }));
    }
    if (a[0] === 'guard') {
      if (mode === 'g-hang-ggdeny') setInterval(() => {}, 1000);
      else if (mode === 'gg-hang-gblock') process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'guard-denied' } }));
    }
  `;
  await withCustom(script, async p => {
    await Promise.all([
      p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-1`, input: { command: 'git checkout gg-hang-allow' } }),
      assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-2`, input: { command: 'git checkout gg-hang-gblock' } }), e => e.message === 'guard-denied'),
      assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-3`, input: { command: 'git checkout g-hang-ggdeny' } }), e => e.message === 'gg-denied'),
    ]);
  });
}));

test('after-tool: non-array result.content skips guard and leaves result unchanged', () => withMode('inject', async p => {
  const e1 = await after(p, 'shell', { command: 'ls' }, { result: {} });
  const e2 = await after(p, 'shell', { command: 'ls' }, { result: { content: 'plain text' } });
  assert.equal(p.calls().length, 0);
  assert.deepEqual(e1.result, {});
  assert.deepEqual(e2.result, { content: 'plain text' });
}));

test('invariant: failed opencode awaited calls return no reply and never deny the host action', async () => {
  const doneFile = join(t(), 'turn-done');
  const script = `import { writeFileSync } from 'node:fs'; if (process.argv[2] === 'log-stub') writeFileSync(${JSON.stringify(doneFile)}, '1'); process.exit(2);\n`;
  await withCustom(script, async p => {
    const ctxMain = { sessionID: REC_SID, system: [] };
    await p.hooks.context(ctxMain);
    assert.deepEqual(ctxMain.system, []);
    const ctxChild = { sessionID: 'ses_child_a', system: [] };
    await p.hooks.context(ctxChild);
    assert.deepEqual(ctxChild.system, []);
    const pr = { sessionID: REC_SID, messageID: 'm1', prompt: { text: 'keep me' }, metadata: {}, delivery: 'immediate' };
    await p.hooks.prompt(pr);
    assert.equal(pr.prompt.text, 'keep me');
    await p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } });
    const perm = { sessionID: REC_SID, action: 'shell', resources: ['git checkout x'], effect: 'allow' };
    await p.perms.evaluate(perm);
    assert.equal(perm.effect, 'allow');
    const af = { tool: 'shell', sessionID: REC_SID, input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] } };
    await p.tools['execute.after'](af);
    assert.deepEqual(af.result.content, [{ type: 'text', text: 'out' }]);
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(() => existsSync(doneFile));
    const ctxAfter = { sessionID: REC_SID, system: [] };
    await p.hooks.context(ctxAfter);
    assert.deepEqual(ctxAfter.system, []);
  }, async ({ sessionID } = {}) => ({ location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: 'ses_parent' } : {}) }));
});

test('bank guard run: reply lost after stdout on adapter error delivers no effect and does not repeat claimed notice', async () => {
  const b = mkbank(), td = t(), home = t(), rDir = mkrepo('p');
  putBank(b, 'guards/global/inj/GUARD.md', `---\nid: inj\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: after-tool\neffect: inject\n---\ninjected note\n`);
  putBank(b, 'guards/global/inj/check.mjs', 'export default () => true;\n');
  putBank(b, 'guards/global/bad/GUARD.md', `---\nid: bad\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: after-tool\neffect: inject\n---\nmsg\n`);
  putBank(b, 'guards/global/bad/check.mjs', 'export default () => { throw new Error("boom"); };\n');
  const errs = [], prevErr = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withEnv({ HOME: home, BANK_OPENCODE_DB: join(home, 'none.db'), MEMORY_BANK: b, TMPDIR: td }, async () => {
      const { default: plugin } = await import('./bank.js');
      const tools = {};
      await plugin.setup({
        location: { directory: rDir },
        session: { hook: () => {}, get: async () => ({ location: { directory: rDir } }) },
        tool: { hook: (n, f) => { tools[n] = f; } },
        permission: { hook: () => {} },
        event: { subscribe: async function* () {} },
      });
      const frozen = Object.freeze([{ type: 'text', text: 'out' }]);
      const e1 = { tool: 'shell', sessionID: 'ses_lost1', input: { command: 'ls' }, status: 'completed', result: { content: frozen } };
      await tools['execute.after'](e1);
      const e2 = { tool: 'shell', sessionID: 'ses_lost1', input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] } };
      await tools['execute.after'](e2);
      assert.equal(e1.result.content.length, 1);
      assert.equal(e2.result.content.length, 2);
      assert.match(e2.result.content[1].text, /injected note/);
    });
  } finally { console.error = prevErr; }
  const notices = errs.filter(l => l.startsWith('bank: guard: guard '));
  assert.equal(notices.length, 1, errs.join('\n'));
});
