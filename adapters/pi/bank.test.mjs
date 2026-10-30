// Tests for the pi extension skeleton (adapters/pi/bank.ts, ADR 0038).
// The fake pi.exec IS the spawn layer: bank() routes through it when a pi host is registered.
// Skip everything when this Node cannot strip types (extension file is .ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const canTs = !!process.features.typescript;

// Fake pi: records pi.on registrations; pi.exec stub answers per subcommand (args[2] = 'glossary'|'protocol'|'rules'|'index').
// bankImpl (optional) fakes the bank() spawn layer for stdin-piped calls (git-guard); register(pi, bankImpl).
async function setup(execImpl, bankImpl) {
  const { default: register } = await import('./bank.ts');
  const events = {}, calls = [];
  const pi = {
    on: (event, handler) => { events[event] = handler; },
    exec: async (cmd, args, opts) => { calls.push({ cmd, args, opts }); return execImpl ? execImpl(cmd, args, opts) : { stdout: '' }; },
  };
  register(pi, bankImpl);
  const ctx = sid => ({ sessionManager: { getSessionId: () => sid } });
  const run = (sid, systemPrompt = 'BASE') => events.before_agent_start({ systemPrompt }, ctx(sid));
  return { events, calls, ctx, run };
}

const CANNED = { glossary: '# Bank glossary', protocol: '# Memory bank protocol', rules: 'GLOBAL RULE', index: '# INDEX:' };
const cannedExec = () => (cmd, args) => ({ stdout: CANNED[args[2]] ?? '' });

test('default export registers the session handlers', { skip: !canTs }, async () => {
  const h = await setup();
  assert.ok('session_start' in h.events);
  assert.ok('before_agent_start' in h.events);
});

test('first run appends glossary, protocol, rules, index to the system prompt', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  const res = await h.run('s-order');
  const tail = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# INDEX:'].join('\n\n');
  assert.ok(res.systemPrompt.startsWith('BASE\n\n'));
  assert.ok(res.systemPrompt.endsWith(tail), 'prompt must end with the four sections in order');
  assert.deepEqual(h.calls.map(c => c.args[2]), ['glossary', 'protocol', 'rules', 'index']);
});

test('second run in the same session does not re-run the context commands', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  const sid = 's-once';
  await h.run(sid);
  const n = h.calls.length;
  await h.run(sid);
  assert.equal(h.calls.length, n); // once per session: no re-read at compaction either
  await h.events.session_start({ reason: 'resume' }, h.ctx(sid)); // same session id resets the flag
  await h.run(sid);
  assert.ok(h.calls.length > n);
});

test('no bank: prompt returned unchanged', { skip: !canTs }, async () => {
  const h = await setup(() => ({ stdout: '' }));
  const res = await h.run('s-empty');
  assert.equal(res.systemPrompt, 'BASE'); // no trailing whitespace, no empty headers
});

test('every awaited spawn is bounded at 5000 ms', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  await h.run('s-timeout');
  assert.equal(h.calls.length, 4);
  for (const c of h.calls) assert.equal(c.opts.timeout, 5000);
});

// ADR 0038 bullet 2: tool_call on bash pipes the git-guard JSON to `bank.mjs git-guard`;
// a deny reply ({ hookSpecificOutput: { permissionDecision: 'deny', ... } }) becomes { block: true, reason }.
test('bash tool_call denied by git-guard blocks with the reason', { skip: !canTs }, async () => {
  let payload;
  const h = await setup(null, async (args, opts) => {
    assert.deepEqual(args, ['git-guard']);
    payload = opts.input;
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no pushes to main' } });
  });
  const res = await h.events.tool_call({ tool: 'bash', input: { command: 'git push origin main' } });
  assert.deepEqual(payload, { tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd: process.cwd() });
  assert.deepEqual(res, { block: true, reason: 'no pushes to main' });
});

test('allowed command or guard failure does not block', { skip: !canTs }, async () => {
  // allow reply: no permissionDecision
  let h = await setup(null, async () => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse' } }));
  let res = await h.events.tool_call({ tool: 'bash', input: { command: 'git status' } });
  assert.equal(res, undefined);
  // guard failure: bank() resolves '' (spawn error, timeout, non-zero exit)
  h = await setup(null, async () => '');
  res = await h.events.tool_call({ tool: 'bash', input: { command: 'git push origin main' } });
  assert.equal(res, undefined);
});

test('non-bash tools never call git-guard', { skip: !canTs }, async () => {
  let called = 0;
  const h = await setup(null, async () => { called++; return ''; });
  const res = await h.events.tool_call({ tool: 'read', input: { path: 'notes/log.md' } });
  assert.equal(res, undefined);
  assert.equal(called, 0);
  assert.equal(h.calls.length, 0); // nothing through pi.exec either
});
