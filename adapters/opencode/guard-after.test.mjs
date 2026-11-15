import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNROUTED } from '../../bin/entity/guard.mjs';
import { fx, REC_SID, ev, bank, withMode, exec, evalPerm, ctxCall } from './testkit.mjs';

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
const prompt = (p, text, sid = REC_SID) => { assert.equal(typeof p.hooks.prompt, 'function'); const e = { sessionID: sid, messageID: 'm1', prompt: { text }, metadata: {}, delivery: 'immediate' }; return p.hooks.prompt(e).then(() => e); };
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
test('prompt-submit: crash, garbage and hang let the prompt through unchanged', async () => {
  for (const m of ['crash', 'garbage', 'hang']) await withMode(m, async p => { process.env.BANK_ADAPTER_TIMEOUT_MS = '300'; try { assert.equal((await prompt(p, 'hello')).prompt.text, 'hello'); } finally { delete process.env.BANK_ADAPTER_TIMEOUT_MS; } });
});
test('prompt-submit: empty or missing prompt text spawns no guard', () => withMode('pblock', async p => {
  await prompt(p, ''); await p.hooks.prompt({ sessionID: REC_SID }).catch(() => {});
  assert.equal(p.calls().length, 0);
}));

// after-tool moment: tool.hook('execute.after') payload { tool, sessionID, input, status, result: { content } } (NOT RECORDED, hand-built; bank knowledge/global/opencode-v2.md:9).
// ERR is the failed-shell shape from the 2026-11-07 probe: status stays 'completed', result.metadata.exit is 1 (a passing call has 0).
const ERR = { result: { content: [{ type: 'text', text: 'out' }], metadata: { exit: 1 } } };
const after = (p, tool, input, extra = {}, sid = REC_SID) => { assert.equal(typeof p.tools['execute.after'], 'function'); const e = { tool, sessionID: sid, input, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] }, ...extra }; return p.tools['execute.after'](e).then(() => e); };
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
test('after-tool payload carries tool_response: the text parts of the result, like pi and Claude Code', () => withMode('allow', async p => {
  await after(p, 'shell', { command: 'ls' }, { result: { content: [{ type: 'text', text: 'a' }, { type: 'image', url: 'x' }, { type: 'text', text: 'b' }] } });
  assert.equal(JSON.parse(p.calls().find(x => x.a[2] === 'after-tool').input).tool_response, 'a\nb');
}));
test('session end: location.shutdown sends opencode SessionEnd to log-stub for each main session of the process, then sync --bg', () => withMode('allow', async p => {
  p.emit(ev('session.execution.succeeded', REC_SID));
  p.emit(ev('session.execution.succeeded', 'ses_child_a'));
  p.emit(fx('event.location.shutdown'));
  const want = c => c.a[0] === 'sync';
  for (let i = 0; i < 100 && !p.allCalls().some(want); i++) await new Promise(f => setTimeout(f, 50));
  const ends = p.allCalls().filter(c => c.a[0] === 'sync' || (c.a[0] === 'log-stub' && JSON.parse(c.input).hook_event_name === 'opencode SessionEnd')).map(c => c.a[0] === 'sync' ? c.a.join(' ') : JSON.parse(c.input).session_id);
  assert.deepEqual(ends.sort(), [REC_SID, 'sync --bg'].sort()); // the child gets no end stub; both children are detached, so their log order is not the spawn order
}));
const shutdownCalls = async p => {
  p.emit(ev('session.execution.succeeded', REC_SID));
  p.emit(fx('event.location.shutdown'));
  for (let i = 0; i < 100 && !p.allCalls().some(c => c.a[0] === 'sync'); i++) await new Promise(f => setTimeout(f, 50));
  return p.allCalls().map(c => c.a[0]);
};
test('session end: sync --bg starts only after the end log-stub exited, so the pushed stub carries closed:', async () => {
  process.env.STUB_LOG_STUB = 'slow';
  try { await withMode('allow', async p => { const a = await shutdownCalls(p); assert.ok(a.includes('sync') && a.indexOf('log-stub-done') !== -1 && a.indexOf('log-stub-done') < a.indexOf('sync'), a.join(' ')); }); }
  finally { delete process.env.STUB_LOG_STUB; }
});
test('session end: a hung log-stub delays sync --bg by at most BANK_ADAPTER_TIMEOUT_MS, then sync runs', async () => {
  process.env.STUB_LOG_STUB = 'hang'; process.env.BANK_ADAPTER_TIMEOUT_MS = '300';
  try { await withMode('allow', async p => assert.ok((await shutdownCalls(p)).includes('sync'))); }
  finally { delete process.env.STUB_LOG_STUB; delete process.env.BANK_ADAPTER_TIMEOUT_MS; }
});
test('after-tool: a failed tool call (result.metadata.exit != 0) spawns no guard and pushes nothing', () => withMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'false' }, ERR);
  assert.equal(e.result.content.length, 1);
  assert.equal(p.calls().length, 0);
}));
test('after-tool: exit 0 counts as success', () => withMode('inject', async p => {
  const e = await after(p, 'shell', { command: 'true' }, { result: { content: [{ type: 'text', text: 'out' }], metadata: { exit: 0 } } });
  assert.equal(e.result.content.length, 2);
}));
test('after-tool: allow, crash, garbage and hang push nothing and do not throw', async () => {
  for (const m of ['allow', 'crash', 'garbage', 'hang']) await withMode(m, async p => { process.env.BANK_ADAPTER_TIMEOUT_MS = '300'; try { assert.equal((await after(p, 'shell', { command: 'ls' })).result.content.length, 1); } finally { delete process.env.BANK_ADAPTER_TIMEOUT_MS; } });
});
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
  await new Promise(f => setTimeout(f, 500)); // let the event loop drain before reading the log
  for (const m of moments) assert.equal(p.calls().filter(c => c.a[0] === 'guard' && c.a[2] === m).length, 0);
  assert.equal(p.calls().filter(c => c.a[0] === 'guard' && !['before-tool', 'prompt-submit', 'after-tool', 'subagent-start'].includes(c.a[2])).length, 0);
}));
