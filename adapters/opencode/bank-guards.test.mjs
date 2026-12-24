import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmp, mkbank, mkput, mkrepo, put as putBank, spawnBank } from '../../bin/testkit.mjs';
import { UNROUTED } from '../../bin/entity/guard.mjs';
import { markWorkerSession } from '../../bin/entity/role-map.mjs';
import { today } from '../../bin/infra/time.mjs';
import {
  REC_SID, ev, fx, ERR, withEnv, withMarker, pollUntil,
  exec, evalPerm, prompt, after, ctxCall,
  createHarness,
} from './harness.mjs';

const { t, repo, withMode, withSharedMode, withReal, withCustom, spawnReal } = createHarness({ tmp, mkrepo, mkput, spawnBank });


test('guard run before-tool: shell call sends the canonical payload with tool_name Bash', () => withSharedMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' });
  const [c, ...rest] = p.calls();
  assert.equal(rest.length, 0);
  assert.deepEqual(c.a, ['guard', 'run', 'before-tool', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(c.input), { hook_event_name: 'PreToolUse', session_id: REC_SID, cwd: repo, tool_name: 'Bash', tool_input: { command: 'ls' } });
}));

test('child session: execute.before sends agent_id and agent_type, main session sends neither', () => withSharedMode('allow', async p => {
  await Promise.all([
    exec(p, 'shell', { command: 'ls' }, 'ses_child_a'),
    exec(p, 'shell', { command: 'ls' }, REC_SID),
    exec(p, 'shell', { command: 'ls' }, 'ses_child_noagent'),
  ]);
  const bySid = new Map(p.calls().map(x => { const j = JSON.parse(x.input); return [j.session_id, j]; }));
  const c = bySid.get('ses_child_a'), m = bySid.get(REC_SID), n = bySid.get('ses_child_noagent');
  assert.equal(c.agent_id, 'ses_child_a');
  assert.equal(c.agent_type, 'probe-cap');
  assert.equal('agent_id' in m || 'agent_type' in m, false);
  assert.equal(n.agent_id, 'ses_child_noagent');
  assert.equal('agent_type' in n, false);
}));

test('guard block: execute.before throws the reply reason verbatim', () => withSharedMode('deny', async p => {
  await assert.rejects(exec(p, 'shell', { command: 'rm x' }, 'ses_deny_block'), /** @param {Error} e */ e => e.message === 'g-one: no rm here');
}));

test('guard block without a reason: throws the fixed fallback', () => withSharedMode('noreason', async p => {
  await assert.rejects(exec(p, 'shell', { command: 'rm x' }, 'ses_deny_noreason'), /** @param {Error} e */ e => e.message === 'guard: blocked (no reason given)');
}));

test('guard block covers every tool, not only shell', () => withSharedMode('deny', async p => {
  await assert.rejects(exec(p, 'edit', { filePath: '/x/a.txt' }, 'ses_deny_edit'), /** @param {Error} e */ e => e.message === 'g-one: no rm here');
  const [c] = p.calls(), i = JSON.parse(c.input);
  assert.equal(i.tool_name, 'Edit'); assert.deepEqual(i.tool_input, { file_path: '/x/a.txt' });
}));

test('tool name normalisation table', () => withSharedMode('allow', async p => {
  const rows = [['shell', 'Bash'], ['Shell', 'Bash'], ['bash', 'Bash'], ['BASH', 'Bash'], ['read', 'Read'], ['write', 'Write'], ['grep', 'Grep']];
  await Promise.all(rows.map(([name], i) => exec(p, name, { command: 'ls', filePath: '/x' }, `${REC_SID}-norm-${i}`)));
  const bySid = new Map(p.calls().map(c => { const j = JSON.parse(c.input); return [j.session_id, j.tool_name]; }));
  assert.deepEqual(rows.map((_, i) => bySid.get(`${REC_SID}-norm-${i}`)), rows.map(r => r[1]));
}));

test('guard ask reply: execute.before treats an ask decision as no verdict (no ask kind)', () => withSharedMode('askreply', async p => {
  await exec(p, 'shell', { command: 'rm x' }, 'ses_askreply');
  const e = await evalPerm(p, 'shell', 'rm x', 'ses_askreply');
  assert.equal(e.effect, 'allow'); assert.equal(e.message, undefined);
}));
test('guard inject reply at before-tool: no throw, no verdict, evaluate leaves the call alone', () => withSharedMode('inject', async p => {
  await exec(p, 'shell', { command: 'rm x' }, 'ses_inject_bt');
  assert.equal((await evalPerm(p, 'shell', 'rm x', 'ses_inject_bt')).effect, 'allow');
}));

test('guard deny path: permission.evaluate sets deny for the matching call when the throw was swallowed', () => withSharedMode('deny', async p => {
  await exec(p, 'shell', { command: 'rm x' }, 'ses_deny_eval').catch(() => {});
  const e = await evalPerm(p, 'shell', 'rm x', 'ses_deny_eval');
  assert.equal(e.effect, 'deny'); assert.equal(e.message, 'g-one: no rm here');
}));

test('permission.evaluate leaves an unmatched call alone', () => withSharedMode('deny', async p => {
  const before = await evalPerm(p, 'shell', 'rm x', 'ses_deny_unmatch');
  assert.equal(before.effect, 'allow'); assert.equal(p.calls().length, 0);
  await exec(p, 'shell', { command: 'rm x' }, 'ses_deny_unmatch').catch(() => {});
  const e = await evalPerm(p, 'shell', 'ls', 'ses_deny_unmatch');
  assert.equal(e.effect, 'allow'); assert.equal(e.message, undefined);
}));

test('permission.evaluate consumes the verdict: a second evaluate for the same call is not denied', () => withSharedMode('deny', async p => {
  await exec(p, 'shell', { command: 'rm x' }, 'ses_deny_consume').catch(() => {});
  assert.equal((await evalPerm(p, 'shell', 'rm x', 'ses_deny_consume')).effect, 'deny');
  assert.equal((await evalPerm(p, 'shell', 'rm x', 'ses_deny_consume')).effect, 'allow');
}));

test('a later execute.before replaces the stale verdict', () => withSharedMode('deny', async p => {
  await exec(p, 'shell', { command: 'rm x' }, 'ses_deny_replace').catch(() => {});
  await withEnv({ BANK_STUB_MODE: 'allow', BANK_STUB_LOG: join(t(), 'log2') }, () => exec(p, 'shell', { command: 'ls' }, 'ses_deny_replace'));
  assert.equal((await evalPerm(p, 'shell', 'rm x', 'ses_deny_replace')).effect, 'allow');
}));

test('guard failure modes all let the call through', () => withSharedMode('by-sid', async p => {
  await Promise.all(['garbage', 'array', 'nohso', 'empty', 'crash', 'allow'].map(async mode => {
    const sid = `${REC_SID}__${mode}`;
    await exec(p, 'shell', { command: 'rm x' }, sid);
    assert.equal((await evalPerm(p, 'shell', 'rm x', sid)).effect, 'allow', mode);
  }));
}));

test('guard dispatcher timeout: a hanging bank lets the call through', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_HANG_MS ?? '1500' }, () => withSharedMode('hang', async p => {
  const t0 = Date.now();
  await exec(p, 'shell', { command: 'rm x' }, 'ses_hang_before');
  assert.ok(Date.now() - t0 >= 1200, 'the adapter waited for the guard until its budget');
  assert.equal((await evalPerm(p, 'shell', 'rm x', 'ses_hang_before')).effect, 'allow');
  await pollUntil(() => signalChildren().length === 0);
  assert.deepEqual(signalChildren(), [], 'no guard signal process outlives the hang-mode call');
})));

const signalChildren = () => execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' })
  .split('\n')
  .filter(l => Number(l.trim().split(/\s+/)[1]) === process.pid && l.includes('guard signal'));

test('tool input with quotes, newlines and unicode reaches the guard intact', () => withSharedMode('allow', async p => {
  const command = 'echo "a b" \'c\'\n\u00e9cho \u00fc';
  await exec(p, 'shell', { command });
  assert.equal(JSON.parse(p.calls()[0].input).tool_input.command, command);
}));

const MSG = 'guard g-broken: error occurred';
test('guard systemMessage on every routed moment puts nothing in the session, still runs the guard (which records the signal), and fails open', async () => {
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withSharedMode('system_msg', async p => {
      const [, a, pr, sys] = await Promise.all([
        exec(p, 'shell', { command: 'ls' }, 'ses_sysmsg').then(() => evalPerm(p, 'shell', 'ls', 'ses_sysmsg')).then(e => assert.equal(e.effect, 'allow')),
        after(p, 'shell', { command: 'ls' }, {}, 'ses_sysmsg'),
        prompt(p, 'hi', 'ses_sysmsg'),
        ctxCall(p, 'ses_child_sysmsg'),
      ]);
      assert.deepEqual(a.result.content, [{ type: 'text', text: 'out' }]);
      assert.equal(pr.prompt.text, 'hi');
      assert.ok(!sys.some(x => x.text.includes(MSG)), 'no notice in the system prompt');
      assert.deepEqual(p.told, [], 'no synthetic message');
      assert.deepEqual(p.calls().map(c => c.a[2]).sort(), ['after-tool', 'before-tool', 'prompt-submit', 'subagent-start'], 'each moment ran bank guard run, the call that records the signal');
    });
  } finally { console.error = prev; }
  assert.equal(errs.filter(e => e === `bank: guard: ${MSG}`).length, 4, errs.join('\n'));
});

test('shell call with a missing or empty command spawns no guard; a non-shell tool still does', () => withSharedMode('allow', async p => {
  await exec(p, 'shell', {}); await exec(p, 'shell', { command: '' });
  assert.equal(p.calls().length, 0);
  await exec(p, 'read', { filePath: '/x' });
  assert.equal(p.calls().length, 1);
}));

test('prompt-submit block: the prompt hook throws the reply reason; the dispatcher gets the canonical payload', () => withSharedMode('pblock', async p => {
  await assert.rejects(prompt(p, 'hello SMOKE'), /g-pb: no prompt/);
  const c = p.calls().find(x => x.a[2] === 'prompt-submit');
  assert.deepEqual(c.a, ['guard', 'run', 'prompt-submit', '--cli', 'opencode']);
  const i = JSON.parse(c.input);
  assert.equal(i.hook_event_name, 'UserPromptSubmit'); assert.equal(i.prompt, 'hello SMOKE'); assert.equal(i.session_id, REC_SID);
}));
test('prompt-submit block wins: the throw leaves the prompt text unchanged', () => withSharedMode('pblock', async p => {
  const e = { sessionID: REC_SID, messageID: 'm1', prompt: { text: 'hello SMOKE' }, metadata: {}, delivery: 'immediate' };
  assert.equal(typeof p.hooks.prompt, 'function');
  await assert.rejects(p.hooks.prompt(e), /g-pb: no prompt/);
  assert.equal(e.prompt.text, 'hello SMOKE');
}));
test('prompt-submit inject: additionalContext is appended to e.prompt.text, original text kept first', () => withSharedMode('inject', async p => {
  const e = await prompt(p, 'hello');
  assert.equal(e.prompt.text, 'hello\n\ng-inj: remember x');
}));
test('prompt-submit: allow leaves the prompt unchanged', () => withSharedMode('allow', async p => {
  assert.equal((await prompt(p, 'hello')).prompt.text, 'hello');
}));
test('prompt-submit: crash, garbage and hang let the prompt through unchanged', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SHORT_HANG_MS ?? '1500' }, () => withSharedMode('by-sid', async p => {
  await Promise.all(['crash', 'garbage', 'hang'].map(async m => {
    assert.equal((await prompt(p, 'hello', `${REC_SID}__${m}`)).prompt.text, 'hello', m);
  }));
})));
test('prompt-submit: empty or missing prompt text spawns no guard', () => withSharedMode('pblock', async p => {
  await prompt(p, ''); await p.hooks.prompt({ sessionID: REC_SID }).catch(() => {});
  assert.equal(p.calls().length, 0);
}));

test('child session: execute.after sends agent_id and agent_type, main session sends neither', () => withSharedMode('allow', async p => {
  await Promise.all([
    after(p, 'shell', { command: 'ls' }, {}, 'ses_child_a'),
    after(p, 'shell', { command: 'ls' }, {}, REC_SID),
  ]);
  const bySid = new Map(p.calls().map(x => { const j = JSON.parse(x.input); return [j.session_id, j]; }));
  const c = bySid.get('ses_child_a'), m = bySid.get(REC_SID);
  assert.deepEqual([c.hook_event_name, c.agent_id, c.agent_type], ['PostToolUse', 'ses_child_a', 'probe-cap']);
  assert.equal('agent_id' in m || 'agent_type' in m, false);
}));
test('after-tool inject: a successful call gets the context pushed as a text part; the payload is canonical', () => withSharedMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'echo smoke-ok' });
  assert.deepEqual(e.result.content.at(-1), { type: 'text', text: 'g-inj: remember x' });
  assert.equal(e.result.content.length, 2);
  const c = p.calls().find(x => x.a[2] === 'after-tool');
  assert.deepEqual(c.a, ['guard', 'run', 'after-tool', '--cli', 'opencode']);
  const i = JSON.parse(c.input);
  assert.equal(i.hook_event_name, 'PostToolUse'); assert.equal(i.tool_name, 'Bash'); assert.equal(i.tool_input.command, 'echo smoke-ok');
}));
test('after-tool payload carries tool_response: the text parts of the result, like Claude Code', () => withSharedMode('allow', async p => {
  await after(p, 'shell', { command: 'ls' }, { result: { content: [{ type: 'text', text: 'a' }, { type: 'image', url: 'x' }, { type: 'text', text: 'b' }] } });
  assert.equal(JSON.parse(p.calls().find(x => x.a[2] === 'after-tool').input).tool_response, 'a\nb');
}));
test('after-tool: a failed tool call (result.metadata.exit != 0) spawns no guard and pushes nothing', () => withSharedMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'false' }, ERR);
  assert.equal(e.result.content.length, 1);
  assert.equal(p.calls().length, 0);
}));
test('after-tool: tool-event --cli opencode is spawned on both success and failed tool results', () => withSharedMode('allow', async p => {
  await after(p, 'shell', { command: 'echo ok' });
  await after(p, 'shell', { command: 'false' }, ERR);
  const events = p.allCalls().filter(c => c.a[0] === 'tool-event');
  assert.equal(events.length, 2);
  assert.deepEqual(events[0].a, ['tool-event', '--cli', 'opencode']);
  assert.equal(JSON.parse(events[0].input).tool_response.is_error, false);
  assert.equal(JSON.parse(events[1].input).tool_response.is_error, true);
  assert.equal(JSON.parse(events[1].input).tool_response.exit, 1);
}));
test('after-tool: exit 0 counts as success', () => withSharedMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'true' }, { result: { content: [{ type: 'text', text: 'out' }], metadata: { exit: 0 } } });
  assert.equal(e.result.content.length, 2);
}));
test('after-tool: allow, crash, garbage and hang push nothing and do not throw', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SHORT_HANG_MS ?? '1500' }, () => withSharedMode('by-sid', async p => {
  await Promise.all(['allow', 'crash', 'garbage', 'hang'].map(async m => {
    assert.equal((await after(p, 'shell', { command: 'ls' }, {}, `${REC_SID}__${m}`)).result.content.length, 1, m);
  }));
})));
test('after-tool: a block-shaped reply is not an inject: nothing pushed, no throw', () => withSharedMode('deny', async p => {
  assert.equal((await after(p, 'shell', { command: 'ls' })).result.content.length, 1);
}));
test('after-tool: git-guard is not run (one guard spawn, no git-guard spawn)', () => withSharedMode('inject', async p => {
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
  writeFileSync(tr, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 204990, cache_creation_input_tokens: 0 } } }) + '\n');
  mkput(0)(b, 'guards/global/pg/GUARD.md', '---\nid: pg\nbehaviour: p\nfact: p\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: prompt-submit\neffect: inject\n---\nprompt note\n');
  mkput(0)(b, 'guards/global/pg/check.mjs', 'export default () => ({ fire: true });\n');
  const cc = spawnReal(b, r, ['context-check'], { hook_event_name: 'UserPromptSubmit', session_id: 'ps-1', transcript_path: tr, cwd: r });
  assert.match(JSON.parse(cc.stdout).hookSpecificOutput.additionalContext, /Context 205k tokens/);
  const cg = spawnReal(b, r, ['guard', 'run', 'prompt-submit', '--cli', 'claude'], { hook_event_name: 'UserPromptSubmit', session_id: 'ps-1', cwd: r, prompt: 'hi' });
  assert.match(JSON.parse(cg.stdout).hookSpecificOutput.additionalContext, /prompt note/);
  await withSharedMode('inject', async p => {
    const e = await prompt(p, 'hi');
    assert.equal(e.prompt.text, 'hi\n\ng-inj: remember x');
  });
});

test('before tool: runs before-tool guard, git-guard on Bash/shell, and agent-isolation on Claude Agent calls', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.deepEqual(hooksJson.PreToolUse.map(g => [g.matcher ?? '*', g.hooks[0].command.split('bank.mjs" ')[1]]), [
    ['Bash', 'git-guard'],
    ['Agent', 'agent-isolation'],
    ['*', 'tool-event --cli=claude --scan-transcript'],
    ['*', 'guard run before-tool --cli claude'],
  ]);
  const b = t(), r = mkrepo('btboth', 'main');
  mkput(0)(b, 'guards/global/bg/GUARD.md', '---\nid: bg\nbehaviour: b\nfact: b\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: before-tool\neffect: block\nmatch-tool: Read\n---\nno read\n');
  assert.equal(JSON.parse(spawnReal(b, r, ['git-guard'], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git checkout x' }, cwd: r }).stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(JSON.parse(spawnReal(b, r, ['agent-isolation'], { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'researcher', isolation: 'worktree', prompt: 'x' } }).stdout).hookSpecificOutput.updatedInput.isolation, undefined);
  assert.equal(JSON.parse(spawnReal(b, r, ['guard', 'run', 'before-tool', '--cli', 'claude'], { hook_event_name: 'PreToolUse', session_id: 'bt-1', cwd: r, tool_name: 'Read', tool_input: { file_path: '/x' } }).stdout).hookSpecificOutput.permissionDecision, 'deny');
  await withSharedMode('allow', async p => {
    await exec(p, 'shell', { command: 'ls' });
    await exec(p, 'read', { filePath: '/x' });
    const cmds = p.allCalls().filter(c => c.a[0] === 'git-guard' || c.a[0] === 'guard').map(c => c.a[0]);
    assert.deepEqual(cmds.slice(0, 2).sort(), ['git-guard', 'guard']);
    assert.deepEqual(cmds.slice(2), ['guard']);
  });
});

test('opencode subagent tool reaches before-tool guards as Agent, so match-tool Agent guards fire on opencode', () => withSharedMode('allow', async p => {
  await exec(p, 'subagent', { agent: 'general', description: 'probe', prompt: 'x' }, 'ses_sub_before');
  const run = p.allCalls().find(c => c.a[0] === 'guard' && c.a[2] === 'before-tool' && JSON.parse(c.input).session_id === 'ses_sub_before');
  assert.ok(run, 'subagent execute.before runs guard run before-tool');
  assert.equal(JSON.parse(run.input).tool_name, 'Agent');
}));

test('opencode git guard: deny throws git-guard reason before applying before-tool guard reply', async () => {
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withCustom(`
      const a = process.argv.slice(2);
      if (a[0] === 'git-guard') process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'git-guard: main stays on main' } }));
      if (a[0] === 'guard') process.stdout.write(JSON.stringify({ systemMessage: 'guard g-other: err', hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'g-other: blocked' } }));
    `, async p => {
      await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), /** @param {Error} e */ e => e.message === 'git-guard: main stays on main');
      assert.equal(errs.filter(e => e.includes('g-other')).length, 0);
      const perm = { sessionID: REC_SID, action: 'shell', resources: ['git checkout x'], effect: 'allow' };
      await p.perms.evaluate(perm);
      assert.equal(perm.effect, 'allow');
    });
  } finally { console.error = prev; }
});

test('before tool: git-guard or guard error produces no denial and allows other checks to decide', async () => {
  const script = `
    import { readFileSync } from 'node:fs';
    const mode = JSON.parse(readFileSync(0, 'utf8')).tool_input.command.split(' ').at(-1), a = process.argv.slice(2);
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
    await Promise.all([
      p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-e1`, input: { command: 'git checkout gg-err-allow' } }),
      assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-e2`, input: { command: 'git checkout gg-err-gblock' } }), /** @param {Error} e */ e => e.message === 'guard-denied'),
      assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-e3`, input: { command: 'git checkout g-err-ggdeny' } }), /** @param {Error} e */ e => e.message === 'gg-denied'),
    ]);
  });
});

test('before tool: git-guard or guard timeout produces no denial and allows other checks to decide', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_HANG_PAIR_MS ?? '6000' }, async () => {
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
      assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-2`, input: { command: 'git checkout gg-hang-gblock' } }), /** @param {Error} e */ e => e.message === 'guard-denied'),
      assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: `${REC_SID}-3`, input: { command: 'git checkout g-hang-ggdeny' } }), /** @param {Error} e */ e => e.message === 'gg-denied'),
    ]);
  });
}));

test('after-tool: non-array result.content skips guard and leaves result unchanged', () => withSharedMode('inject', async p => {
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
    const ctxChild = { sessionID: 'ses_child_a', system: [] };
    const pr = { sessionID: REC_SID, messageID: 'm1', prompt: { text: 'keep me' }, metadata: {}, delivery: 'immediate' };
    const perm = { sessionID: REC_SID, action: 'shell', resources: ['git checkout x'], effect: 'allow' };
    const af = { tool: 'shell', sessionID: REC_SID, input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] } };
    await Promise.all([
      p.hooks.context(ctxMain),
      p.hooks.context(ctxChild),
      p.hooks.prompt(pr),
      p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }).then(() => p.perms.evaluate(perm)),
      p.tools['execute.after'](af),
    ]);
    assert.deepEqual(ctxMain.system, []);
    assert.deepEqual(ctxChild.system, []);
    assert.equal(pr.prompt.text, 'keep me');
    assert.equal(perm.effect, 'allow');
    assert.deepEqual(af.result.content, [{ type: 'text', text: 'out' }]);
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(() => existsSync(doneFile));
    const ctxAfter = { sessionID: REC_SID, system: [] };
    await p.hooks.context(ctxAfter);
    assert.deepEqual(ctxAfter.system, []);
  }, /** @param {{ sessionID?: string }} [arg] */ async ({ sessionID } = {}) => ({ location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: 'ses_parent' } : {}) }));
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
    await withReal('guard', async p => {
      const frozen = Object.freeze([{ type: 'text', text: 'out' }]);
      const e1 = { tool: 'shell', sessionID: 'ses_lost1', input: { command: 'ls' }, status: 'completed', result: { content: frozen } };
      await p.tools['execute.after'](e1);
      const e2 = { tool: 'shell', sessionID: 'ses_lost1', input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] } };
      await p.tools['execute.after'](e2);
      assert.equal(e1.result.content.length, 1);
      assert.equal(e2.result.content.length, 2);
      assert.match(e2.result.content[1].text, /injected note/);
    }, { dir: rDir, env: { HOME: home, BANK_OPENCODE_DB: join(home, 'none.db'), MEMORY_BANK: b, TMPDIR: td } });
  } finally { console.error = prevErr; }
  const notices = errs.filter(l => l.startsWith('bank: guard: guard '));
  assert.equal(notices.length, 1, errs.join('\n'));
});

test('opencode subagent execute.after calls ledger-hook from recorded fixture', () => withMode('allow', async p => {
  const evAfter = fx('hook.tool.execute.after-subagent');
  await p.tools['execute.after']({ ...evAfter, sessionID: 'ses_parent_fx' });
  const disp = p.allCalls().find(c => c.a[0] === 'ledger-hook');
  assert.ok(disp, 'execute.after subagent calls ledger-hook');
  const payload = JSON.parse(disp.input);
  assert.equal(payload.hook_event_name, 'PostToolUse');
  assert.equal(payload.tool_name, 'Agent');
  assert.equal(payload.tool_response.sessionID, 'ses_ddd750006ffeOPbQnoBMBJAnDD');
}));

test('opencode shell execute.before (unrecorded hook.tool.execute.before) calls ledger-hook with PreToolUse; edit does not', () => withSharedMode('allow', async p => {
  await exec(p, 'shell', { command: 'orca orchestration worker-start --agent claude' }, 'ses_pre_shell');
  const shellLedger = p.allCalls().find(c => c.a[0] === 'ledger-hook' && JSON.parse(c.input).session_id === 'ses_pre_shell');
  assert.ok(shellLedger, 'shell execute.before must call ledger-hook');
  assert.deepEqual(shellLedger.a, ['ledger-hook', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(shellLedger.input), {
    hook_event_name: 'PreToolUse',
    session_id: 'ses_pre_shell',
    cwd: repo,
    tool_name: 'Bash',
    tool_input: { command: 'orca orchestration worker-start --agent claude' },
  });

  await exec(p, 'edit', { filePath: '/x/a.txt' }, 'ses_pre_edit');
  const editLedger = p.allCalls().find(c => c.a[0] === 'ledger-hook' && JSON.parse(c.input).session_id === 'ses_pre_edit');
  assert.equal(editLedger, undefined);
}));

const LEAD_SID = 'ses_lead_midturn';
const HANDOFF = /HANDOFF REQUIRED/;
const REAL_CONTEXT_CHECK = `
  import { appendFileSync, readFileSync } from 'node:fs';
  import { spawnSync } from 'node:child_process';
  const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
  if (a[0] === 'context-check') process.stdout.write(spawnSync(process.execPath, [${JSON.stringify(fileURLToPath(new URL('../../bin/bank.mjs', import.meta.url)))}, ...a], { input, encoding: 'utf8' }).stdout);
  appendFileSync(process.env.BANK_STUB_LOG, JSON.stringify({ a, input }) + '\\n');
`;

async function withContextCheck(fn, env = {}) {
  const bankDir = mkbank(), td = t(), script = join(t(), 'real-context-check.mjs');
  writeFileSync(script, REAL_CONTEXT_CHECK);
  await withMode('allow', p => withEnv({ BANK_STUB_CUSTOM: pathToFileURL(script).href, MEMORY_BANK: bankDir, TMPDIR: td, BANK_CTX_LEAD_HANDOFF_TOKENS: undefined, BANK_CTX_WARN_TOKENS: undefined, ...env }, () => fn({
    p,
    makeLead: (sid = LEAD_SID) => markWorkerSession(sid, bankDir, 'lead'),
    step: async (input, sid = LEAD_SID) => { p.emit(ev('session.step.ended', sid, { tokens: { input } })); await p.flush(); },
    compacted: async (sid = LEAD_SID) => { p.emit(ev('session.compaction.ended', sid)); await p.flush(); },
    endTurn: async (sid = LEAD_SID) => { p.emit(ev('session.execution.succeeded', sid)); await p.flush(); },
    toolText: async (sid = LEAD_SID, extra = {}) => (await after(p, 'shell', { command: 'ls' }, extra, sid)).result.content.slice(1).map(c => c.text).join('\n'),
    systemText: async (sid = LEAD_SID) => (await ctxCall(p, sid)).map(x => x.text).join('\n'),
    checks: event => p.allCalls().filter(c => c.a[0] === 'context-check' && JSON.parse(c.input).hook_event_name === event).length,
    marker: (sid = LEAD_SID) => join(td, `bank-ctx-guard-${sid}`),
  })));
}

test('opencode lead mid-turn: under the lead limit a tool call adds no text and spawns no context-check', () => withContextCheck(async c => {
  c.makeLead();
  assert.equal(await c.toolText(), '', 'no token count yet');
  await c.step(219999);
  assert.equal(await c.toolText(), '');
  assert.equal(c.checks('PostToolUse'), 0);
}));

test('opencode lead mid-turn: the first tool call past the limit carries the handoff text, later and parallel calls add nothing, turn end stays silent', () => withContextCheck(async c => {
  c.makeLead();
  await c.step(220000);
  const parallel = await Promise.all([c.toolText(), c.toolText()]);
  assert.equal(parallel.filter(x => HANDOFF.test(x)).length, 1);
  assert.equal(parallel.filter(x => x === '').length, 1);
  await c.step(230000);
  assert.equal(await c.toolText(), '');
  assert.equal(c.checks('PostToolUse'), 1);
  await c.endTurn();
  assert.doesNotMatch(await c.systemText(), HANDOFF);
}));

test('opencode lead mid-turn: BANK_CTX_LEAD_HANDOFF_TOKENS lowers the limit, an invalid value keeps the default', () => withContextCheck(async c => {
  c.makeLead();
  await c.step(1000);
  await withEnv({ BANK_CTX_LEAD_HANDOFF_TOKENS: 'abc' }, async () => assert.equal(await c.toolText(), ''));
  assert.match(await c.toolText(), HANDOFF);
}, { BANK_CTX_LEAD_HANDOFF_TOKENS: '1000' }));

test('opencode lead mid-turn: a compaction still running stays silent, its end (unrecorded session.compaction.ended) re-arms exactly one more warning', () => withContextCheck(async c => {
  c.makeLead();
  await c.step(225000);
  assert.match(await c.toolText(), HANDOFF);
  await c.p.hooks.compaction({ sessionID: LEAD_SID });
  assert.equal(await c.toolText(), '', 'no new step yet');
  await c.step(230000);
  assert.equal(await c.toolText(), '', 'context not shrunk yet');
  assert.equal(c.checks('PostToolUse'), 1);
  assert.ok(existsSync(c.marker()));
  await c.compacted();
  assert.equal(existsSync(c.marker()), false);
  assert.equal(await c.toolText(), '', 'the count from before the compaction is dropped');
  await c.step(30000);
  assert.equal(await c.toolText(), '');
  await c.step(226000);
  assert.match(await c.toolText(), HANDOFF);
  assert.equal(await c.toolText(), '');
  assert.equal(c.checks('PostToolUse'), 2);
}));

test('opencode lead turn end: a turn that passes the limit with no later tool call warns in later context calls, and the next tool call does not repeat it; again after a compaction ends', () => withContextCheck(async c => {
  c.makeLead();
  await c.step(225000);
  await c.endTurn();
  assert.match(await c.systemText(), HANDOFF);
  assert.match(await c.systemText(), HANDOFF);
  assert.equal(await c.toolText(), '');
  await c.p.hooks.compaction({ sessionID: LEAD_SID });
  assert.doesNotMatch(await c.systemText(), HANDOFF);
  await c.endTurn();
  assert.doesNotMatch(await c.systemText(), HANDOFF, 'a turn end while the compaction runs does not repeat it');
  await c.compacted();
  await c.step(225000);
  await c.endTurn();
  assert.match(await c.systemText(), HANDOFF);
  assert.equal(await c.toolText(), '');
}));

test('opencode lead turn end: the log nudge still arrives after a mid-turn handoff warning', () => withContextCheck(async c => {
  c.makeLead();
  await c.step(225000);
  assert.match(await c.toolText(), HANDOFF);
  await c.endTurn();
  const text = await c.systemText();
  assert.match(text, /user turns this session/);
  assert.doesNotMatch(text, HANDOFF);
}, { BANK_TURN_NUDGE_TURNS: '1' }));

test('opencode non-lead main session: no tool-result warning, the old warning at every turn end', () => withContextCheck(async c => {
  for (const input of [225000, 235000]) {
    await c.step(input);
    assert.equal(await c.toolText(), '');
    await c.endTurn();
    assert.match(await c.systemText(), new RegExp(`context-check: Context ${input / 1000}k tokens\\. Write bank log`));
  }
}));

test('opencode worker and subagent past the lead limit: no tool-result warning and no context-check', () => withContextCheck(async c => {
  c.makeLead('ses_child_a');
  await c.step(225000, 'ses_child_a');
  assert.equal(await c.toolText('ses_child_a'), '');
  await withMarker('1', async () => {
    await c.step(225000, 'ses_worker');
    assert.equal(await c.toolText('ses_worker'), '');
  });
  assert.equal(c.checks('PostToolUse'), 0);
}));

test('opencode lead mid-turn: a failed tool call carries no warning, the next successful one does', () => withContextCheck(async c => {
  c.makeLead();
  await c.step(225000);
  assert.equal(await c.toolText(LEAD_SID, structuredClone(ERR)), '');
  assert.match(await c.toolText(), HANDOFF);
}));

test('opencode lead mid-turn: a role registered after the session started is warned at the next tool call', () => withContextCheck(async c => {
  await c.step(225000);
  assert.equal(await c.toolText(), '');
  c.makeLead();
  assert.match(await c.toolText(), HANDOFF);
}));

test('opencode lead mid-turn with group memory ON: warns once mid-turn, stays silent at turn end and during compaction, re-arms after compaction ends', () => {
  const home = t();
  const stateDir = join(home, '.config', 'luna-bank', 'group-memory');
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'state.json'), JSON.stringify({
    on: true,
    worktree: '/tmp/wt',
    startedAt: '2026-12-23T00:00:00.000Z',
    backups: [],
    createdDirs: [],
  }));
  return withContextCheck(async c => {
    c.makeLead();
    await c.step(225000);
    assert.match(await c.toolText(), HANDOFF);
    assert.equal(await c.toolText(), '');
    await c.endTurn();
    assert.doesNotMatch(await c.systemText(), HANDOFF);
    await c.p.hooks.compaction({ sessionID: LEAD_SID });
    await c.step(230000);
    assert.equal(await c.toolText(), '');
    await c.compacted();
    await c.step(226000);
    assert.match(await c.toolText(), HANDOFF);
    assert.equal(c.checks('PostToolUse'), 2);
  }, { HOME: home });
});
