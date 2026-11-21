// Tests for the pi extension skeleton (adapters/pi/bank.ts, ADR 0038).
// The fake pi.exec IS the spawn layer: bank() routes through it when a pi host is registered.
// Skip everything when this Node cannot strip types (extension file is .ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, mkput, mkrepo } from '../../bin/testkit.mjs';

const canTs = !!process.features.typescript;
// session_start spawns `log-sweep --bg`, which reads ~/.pi and ~/.claude: point HOME at an empty dir so no test sweeps the real machine's sessions.
process.env.HOME = tmp();

// Events recorded from a real pi run with BANK_DUMP_EVENTS (adapters/pi/fixtures/<event>.json: { name, event, ctx }); the system prompt body is cut.
// Not recorded, still hand-built: session_before_compact and session_compact (no compaction run yet); the session_shutdown reason "reload" (the fixture records "quit" only); tool_call with another tool or command swaps fields of the recorded bash event.
const bashCall = command => ({ ...EV.tool_call, input: { ...EV.tool_call.input, command } });
const fx = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const EV = Object.fromEntries(['session_start', 'resources_discover', 'before_agent_start', 'agent_settled', 'session_shutdown', 'tool_call'].map(n => [n, fx(n).event]));

// Fake pi: records pi.on registrations; pi.exec stub answers per subcommand (args[2] = 'glossary'|'protocol'|'rules'|'skills'|'index'|'works').
// bankImpl (optional) fakes the bank() spawn layer entirely (stdin-piped calls: git-guard, context-check); register(pi, bankImpl).
// usage (optional) is what the fake ctx.getContextUsage() returns (agent_settled context guard).
// argv (optional) overrides process.argv for the pstack child check (`--pstack-depth N`).
async function setup(execImpl, bankImpl, usage, argv) {
  const { default: register } = await import('./bank.ts');
  const events = {}, calls = [];
  const pi = {
    on: (event, handler) => { events[event] = handler; },
    exec: async (cmd, args, opts) => { calls.push({ cmd, args, opts }); return execImpl ? execImpl(cmd, args, opts) : { stdout: '' }; },
  };
  register(pi, bankImpl, argv);
  const ctx = (sid, file) => ({ sessionManager: { getSessionId: () => sid, getSessionFile: () => file }, getContextUsage: () => usage });
  const run = (sid, systemPrompt = 'BASE') => events.before_agent_start({ ...EV.before_agent_start, systemPrompt }, ctx(sid));
  return { events, calls, ctx, run };
}

const CANNED = { glossary: '# Bank glossary', protocol: '# Memory bank protocol', rules: 'GLOBAL RULE', works: 'WORKS', index: '# INDEX:', skills: '# SKILLS:', subagent: 'SUBAGENT CTX' };
const cannedExec = () => (_cmd, args) => ({ stdout: CANNED[args[2]] ?? '' });

test('default export registers the session handlers', { skip: !canTs }, async () => {
  const h = await setup();
  assert.ok('session_start' in h.events);
  assert.ok('before_agent_start' in h.events);
});

test('first run appends glossary, protocol, rules, skills, index, works to the system prompt', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  const res = await h.run('s-order');
  const tail = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:', '# INDEX:', 'WORKS'].join('\n\n');
  assert.ok(res.systemPrompt.startsWith('BASE\n\n'));
  assert.ok(res.systemPrompt.endsWith(tail), 'prompt must end with the six sections in order');
  assert.deepEqual(h.calls.map(c => c.args[2]), ['glossary', 'protocol', 'rules', 'skills', 'index', 'works']);
});

test('childDepth reads --pstack-depth from argv, 0 when missing or invalid', { skip: !canTs }, async () => {
  const { childDepth } = await import('./bank.ts');
  assert.equal(typeof childDepth, 'function');
  assert.equal(childDepth(['--pstack-depth', '1']), 1);
  assert.equal(childDepth(['--pstack-depth=2']), 2);
  assert.equal(childDepth([]), 0);
  assert.equal(childDepth(['--pstack-depth', 'x']), 0);
});

// Hand-built child argv, not recorded from a real run: pstack builds it at pstack-claude/plugins/pstack/pi/agents.ts:133-142;
// live probe 2026-11-08 saw `--pstack-depth 1` in process.argv (CODING_STANDARDS.md:17 review finding).
const CHILD_ARGV = ['pi', '--mode', 'rpc', '--pstack-depth', '1'];

test('pstack child first run appends only the subagent context', { skip: !canTs }, async () => {
  const h = await setup(cannedExec(), undefined, undefined, CHILD_ARGV);
  const res = await h.run('s-child');
  assert.equal(res.systemPrompt, 'BASE\n\nSUBAGENT CTX');
  assert.deepEqual(h.calls.map(c => c.args.slice(1)), [['context', 'subagent', '--cli', 'pi']]);
});

test('pstack child with empty subagent output leaves the prompt unchanged', { skip: !canTs }, async () => {
  const h = await setup(() => ({ stdout: '' }), undefined, undefined, CHILD_ARGV);
  const res = await h.run('s-child-empty');
  assert.equal(res.systemPrompt, 'BASE');
});

test('second run re-appends the cached context without re-running the commands', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  const sid = 's-once';
  const first = await h.run(sid);
  const n = h.calls.length;
  const second = await h.run(sid);
  assert.equal(h.calls.length, n); // commands once per session: no re-read at compaction either
  assert.ok(second.systemPrompt.includes('# Memory bank protocol')); // pi resets the returned prompt per run: re-append
  assert.ok(second.systemPrompt.includes('WORKS')); // works rides the cached text too
  assert.equal(second.systemPrompt, first.systemPrompt);
  await h.events.session_start({ ...EV.session_start, reason: 'resume' }, h.ctx(sid)); // same session id resets the flag
  await h.run(sid);
  assert.ok(h.calls.length > n);
});

test('no bank: prompt returned unchanged', { skip: !canTs }, async () => {
  const h = await setup(() => ({ stdout: '' }));
  const res = await h.run('s-empty');
  assert.equal(res.systemPrompt, 'BASE'); // no trailing whitespace, no empty headers
});

// Fake pi.exec that runs the real CLI, so the no-bank text is what `bank context` prints, not a hand-built string.
const realExec = () => (cmd, args) => ({ stdout: spawnSync(cmd, args, { encoding: 'utf8' }).stdout });

test('no bank: three turns leave the prompt unchanged (no NO_BANK text); with a bank all three turns carry context', { skip: !canTs }, async () => {
  const prev = process.env.MEMORY_BANK;
  try {
    process.env.MEMORY_BANK = join(tmp(), 'missing');
    const h = await setup(realExec());
    for (let i = 0; i < 3; i++) assert.equal((await h.run('s-nobank')).systemPrompt, 'BASE', `turn ${i + 1}`);
    const b = tmp(); mkdirSync(join(b, 'rules', 'global'), { recursive: true }); writeFileSync(join(b, 'rules', 'global', 'g.md'), 'GLOBAL RULE\n');
    process.env.MEMORY_BANK = b;
    const g = await setup(realExec());
    for (let i = 0; i < 3; i++) assert.match((await g.run('s-bank')).systemPrompt, /GLOBAL RULE/, `turn ${i + 1}`);
  } finally { if (prev === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prev; }
});

test('first run carries a 30000-char global rule whole', { skip: !canTs }, async () => {
  const prev = process.env.MEMORY_BANK;
  try {
    const b = tmp(); mkdirSync(join(b, 'rules', 'global'), { recursive: true });
    writeFileSync(join(b, 'rules', 'global', 'huge.md'), '---\nsource: x\ncreated: 2026-01-01\n---\n' + 'z'.repeat(30000) + '\nTAIL MARK\n');
    process.env.MEMORY_BANK = b;
    const h = await setup(realExec());
    for (let i = 0; i < 2; i++) { // turn 2 uses the cached text
      const { systemPrompt } = await h.run('s-huge');
      assert.ok(systemPrompt.includes('TAIL MARK'), `turn ${i + 1}`); assert.doesNotMatch(systemPrompt, /not loaded/, `turn ${i + 1}`);
    }
  } finally { if (prev === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prev; }
});

test('every awaited spawn is bounded at BANK_ADAPTER_TIMEOUT_MS', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  await h.run('s-timeout');
  assert.equal(h.calls.length, 6);
  for (const c of h.calls) assert.equal(c.opts.timeout, Number(process.env.BANK_ADAPTER_TIMEOUT_MS || 60000));
  const prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  try {
    process.env.BANK_ADAPTER_TIMEOUT_MS = '1234';
    await h.run('s-timeout-custom');
    for (const c of h.calls.slice(6)) assert.equal(c.opts.timeout, 1234);
  } finally {
    if (prev === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = prev;
  }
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
  const res = await h.events.tool_call(bashCall('git push origin main'));
  assert.deepEqual(payload, { tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd: process.cwd() });
  assert.deepEqual(res, { block: true, reason: 'no pushes to main' });
});

test('git-guard fires regardless of tool casing', { skip: !canTs }, async () => {
  let payload;
  const h = await setup(null, async (args, opts) => {
    assert.deepEqual(args, ['git-guard']);
    payload = opts.input;
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no pushes to main' } });
  });
  const res = await h.events.tool_call({ ...bashCall('git push origin main'), toolName: 'Bash' });
  assert.deepEqual(payload, { tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd: process.cwd() });
  assert.deepEqual(res, { block: true, reason: 'no pushes to main' });
});

test('git-guard reads toolName, not the legacy tool field', { skip: !canTs }, async () => {
  let called = 0;
  const h = await setup(null, async () => { called++; return ''; });
  await h.events.tool_call({ tool: 'bash', input: EV.tool_call.input });
  assert.equal(called, 0); // pi 1.4 sends toolName; a payload without it is not bash
});

test('allowed command or guard failure does not block', { skip: !canTs }, async () => {
  // allow reply: no permissionDecision
  let h = await setup(null, async () => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse' } }));
  let res = await h.events.tool_call(bashCall('git status'));
  assert.equal(res, undefined);
  // guard failure: bank() resolves '' (spawn error, timeout, non-zero exit)
  h = await setup(null, async () => '');
  res = await h.events.tool_call(bashCall('git push origin main'));
  assert.equal(res, undefined);
});

test('non-bash tools never call git-guard', { skip: !canTs }, async () => {
  let called = 0;
  const h = await setup(null, async () => { called++; return ''; });
  const res = await h.events.tool_call({ ...EV.tool_call, toolName: 'read', input: { path: 'notes/log.md' } });
  assert.equal(res, undefined);
  assert.equal(called, 0);
  assert.equal(h.calls.length, 0); // nothing through pi.exec either
});

// ADR 0038 bullet 2: agent_settled reads ctx.getContextUsage() and pipes { hook_event_name: 'pi', session_id, tokens }
// to `bank.mjs context-check` (guards.mjs answers hookSpecificOutput.additionalContext; the 'context-guard: ' prefix
// is opencode-only, so the pi reply is unprefixed).
const GUARD_MSG = 'Context 160k tokens. Write bank log, then ask user to run /handoff and /clear.';
const guardBankImpl = (guardCalls, reply = GUARD_MSG) => async (args, opts) => {
  if (args[0] === 'context-check') { guardCalls.push(opts.input); return JSON.stringify({ hookSpecificOutput: { hookEventName: 'pi', additionalContext: reply } }); }
  return CANNED[args[1]] ?? ''; // context commands still flow through the faked spawn layer
};

test('tokens at or above the guard threshold surface a warning in the next system prompt', { skip: !canTs }, async () => {
  const guardCalls = [];
  const h = await setup(null, guardBankImpl(guardCalls), { tokens: 190000 });
  await h.run('s-guard'); // first run injects bank context
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-guard'));
  assert.deepEqual(guardCalls, [{ hook_event_name: 'pi', session_id: 's-guard', cwd: process.cwd(), tokens: 190000 }]);
  const res = await h.run('s-guard'); // next before_agent_start rides the warning on the prompt
  assert.ok(res.systemPrompt.includes(GUARD_MSG));
});

test('below threshold the adapter still calls context-check: the bank command decides, no reply adds nothing', { skip: !canTs }, async () => {
  const guardCalls = [];
  const h = await setup(null, async (args, opts) => { if (args[0] === 'context-check') { guardCalls.push(opts.input); return ''; } return CANNED[args[1]] ?? ''; }, { tokens: 40000 });
  await h.run('s-low');
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-low'));
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-low'));
  assert.deepEqual(guardCalls, [
    { hook_event_name: 'pi', session_id: 's-low', cwd: process.cwd(), tokens: 40000 },
    { hook_event_name: 'pi', session_id: 's-low', cwd: process.cwd(), tokens: 40000 },
  ]);
  const low = await h.run('s-low');
  assert.ok(low.systemPrompt.includes('# Memory bank protocol') && !low.systemPrompt.includes(GUARD_MSG));
});

test('no token count: context-check is still called, without tokens, so the turn nudge counts', { skip: !canTs }, async () => {
  const guardCalls = [];
  const h = await setup(null, guardBankImpl(guardCalls), undefined);
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-notok'));
  assert.deepEqual(guardCalls, [{ hook_event_name: 'pi', session_id: 's-notok', cwd: process.cwd() }]);
});

test('each reply replaces the stored warning: an empty reply clears it (a nudge is one-shot)', { skip: !canTs }, async () => {
  const replies = ['NUDGE ONE', '', 'NUDGE TWO'];
  const h = await setup(null, async (args) => args[0] === 'context-check'
    ? (replies[0] === undefined ? '' : JSON.stringify({ hookSpecificOutput: { additionalContext: replies.shift() } }))
    : CANNED[args[1]] ?? '', { tokens: 1000 });
  await h.run('s-rep');
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-rep'));
  assert.ok((await h.run('s-rep')).systemPrompt.includes('NUDGE ONE'));
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-rep'));
  assert.ok(!(await h.run('s-rep')).systemPrompt.includes('NUDGE ONE'));
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-rep'));
  const p = (await h.run('s-rep')).systemPrompt;
  assert.ok(p.includes('NUDGE TWO'));
});

test('pstack child: agent_settled calls no context-check and stores no warning', { skip: !canTs }, async () => {
  const guardCalls = [];
  const h = await setup(null, guardBankImpl(guardCalls), { tokens: 190000 }, CHILD_ARGV);
  await h.run('s-child-guard');
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-child-guard'));
  assert.equal(guardCalls.length, 0);
  assert.ok(!(await h.run('s-child-guard')).systemPrompt.includes(GUARD_MSG));
});

test('warning repeats in the prompt until compaction clears it', { skip: !canTs }, async t => {
  const guardCalls = [];
  const h = await setup(null, guardBankImpl(guardCalls), { tokens: 190000 });
  if (!h.events.session_before_compact) return t.skip('pending Task 6 compaction handlers');
  await h.run('s-compact');
  await h.events.agent_settled(EV.agent_settled, h.ctx('s-compact'));
  assert.ok((await h.run('s-compact')).systemPrompt.includes(GUARD_MSG));
  await h.events.session_before_compact({}, h.ctx('s-compact'));
  const res = await h.run('s-compact');
  assert.ok(!res?.systemPrompt?.includes(GUARD_MSG));
});

// Task 6 (ADR 0038 bullet 2): shutdown and compaction stubs. detached() is the real child_process spawn layer, so
// these tests point MEMORY_BANK at a tmp bank and cwd at a tmp repo (both under tmpdir: stub.mjs's temp guard passes)
// and poll work/<proj>/log/ for real stub files — the opencode stub-test pattern.
// Fixture pi JSONL: SessionHeader (type:'session' with cwd), then one user message; stub.mjs writes nothing without user text.
function stubEnv() {
  const bank = tmp();
  process.env.MEMORY_BANK = bank;
  const repo = mkrepo('px');
  const file = join(tmp(), 'pi-session.jsonl');
  writeFileSync(file, [
    JSON.stringify({ type: 'session', version: 3, id: 'pi-fixture', cwd: repo }),
    JSON.stringify({ type: 'message', timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: 'hello from pi', timestamp: 1767225600000 } }),
  ].join('\n') + '\n');
  return { bank, repo, file };
}

const stubs = async (bank, n = 1) => {
  for (let i = 0; i < 400; i++) {
    const d = join(bank, 'work', 'px', 'log');
    const f = existsSync(d) ? readdirSync(d).filter(x => !x.startsWith('.') && x.includes('-stub-')) : [];
    const bodies = f.map(x => { try { return readFileSync(join(d, x), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } }).filter(b => b.length > 0);
    if (bodies.length >= n) return bodies;
    await new Promise(r => setTimeout(r, 50));
  }
  return [];
};

// anyStub: any stub under work/, whatever project it landed in (the ephemeral test asserts none anywhere).
const anyStub = bank => existsSync(join(bank, 'work')) ? readdirSync(join(bank, 'work'), { recursive: true }).filter(x => x.includes('-stub-')) : [];

// The handler reads cwd from process.cwd() (pi has no session-dir API; in production pi's cwd IS the project),
// so the test chdirs to the fixture repo around the handler calls, like a real pi session.
async function withCwd(dir, f) {
  const prev = process.cwd();
  process.chdir(dir);
  try { return await f(); } finally { process.chdir(prev); }
}

test('shutdown leaves one stub with session id, cwd and transcript path; repeat does not duplicate', { skip: !canTs }, async () => {
  const env = stubEnv();
  const h = await setup();
  const sid = 'shutdown1234';
  await withCwd(env.repo, async () => {
    h.events.session_shutdown(EV.session_shutdown, h.ctx(sid, env.file));
    const [s] = await stubs(env.bank);
    assert.match(s, new RegExp(`session: ${sid}`));
    assert.ok(s.includes(`cwd: ${env.repo}`));
    assert.ok(s.includes(`transcript: ${env.file}`));
    h.events.session_shutdown(EV.session_shutdown, h.ctx(sid, env.file)); // repeat: same session, one stub
    await new Promise(r => setTimeout(r, 500));
    assert.equal((await stubs(env.bank)).length, 1);
  });
});

test('pstack child shutdown leaves no stub', { skip: !canTs }, async () => {
  const env = stubEnv();
  const h = await setup(null, undefined, undefined, ['--pstack-depth=1']);
  await withCwd(env.repo, async () => {
    h.events.session_shutdown(EV.session_shutdown, h.ctx('child-shutdown', env.file));
    await new Promise(r => setTimeout(r, 600));
    assert.equal(anyStub(env.bank).length, 0);
  });
});

test('shutdown without a session file (ephemeral) spawns no log-stub', { skip: !canTs }, async () => {
  const env = stubEnv();
  const h = await setup();
  await withCwd(env.repo, async () => {
    h.events.session_shutdown(EV.session_shutdown, h.ctx('ephemeral123'));
    await new Promise(r => setTimeout(r, 600));
    assert.equal(anyStub(env.bank).length, 0);
  });
});

test("compaction leaves a 'pi compaction' stub and clears the guard warning", { skip: !canTs }, async () => {
  const guardCalls = [];
  const env = stubEnv();
  const h = await setup(null, guardBankImpl(guardCalls), { tokens: 190000 });
  await withCwd(env.repo, async () => {
    await h.run('s-compaction'); // first run injects bank context
    await h.events.agent_settled(EV.agent_settled, h.ctx('s-compaction'));
    assert.ok((await h.run('s-compaction')).systemPrompt.includes(GUARD_MSG));
    h.events.session_before_compact({}, h.ctx('s-compaction', env.file));
    const [s] = await stubs(env.bank);
    assert.match(s, /# Log stub \(pi compaction\)/);
    const res = await h.run('s-compaction'); // guard entry cleared: the warning is gone from the prompt
    assert.ok(!res?.systemPrompt?.includes(GUARD_MSG));
  });
});

test('pstack child compaction leaves no stub', { skip: !canTs }, async () => {
  const env = stubEnv();
  const h = await setup(null, undefined, undefined, ['--pstack-depth=1']);
  await withCwd(env.repo, async () => {
    h.events.session_compact({}, h.ctx('child-compact', env.file));
    await new Promise(r => setTimeout(r, 600));
    assert.equal(anyStub(env.bank).length, 0);
  });
});

// Task 7 (ADR 0038 bullet 5) + Task 8: the bank's skills reach pi through resources_discover (skillPaths), not
// symlinks. ROOT in bank.ts is the realpath'd checkout root, so the framework dir is <checkout>/agent-skills;
// the bank's skills/global is added when it exists, resolved per call from MEMORY_BANK.
const repoRoot = () => realpathSync(join(import.meta.dirname, '..', '..'));
const skillsBank = () => { const b = tmp(); mkdirSync(join(b, 'skills', 'global'), { recursive: true }); return b; };

test('resources_discover returns the framework, dependency skills, and bank skills dirs', { skip: !canTs }, async () => {
  const bank = skillsBank();
  process.env.MEMORY_BANK = bank;
  const h = await setup();
  assert.ok('resources_discover' in h.events);
  const res = await h.events.resources_discover(EV.resources_discover, h.ctx('s-skills'));
  const { skillsHome } = await import('../../bin/entity/skill.mjs');
  assert.deepEqual(res.skillPaths, [join(repoRoot(), 'agent-skills'), skillsHome(), join(bank, 'skills', 'global')]);
  for (const archived of ['orchestrate', 'orca-dispatch', 'writing-plans', 'pick-model', 'implementer-brief', 'delegate-to-subagent', 'pr']) {
    assert.equal(existsSync(join(res.skillPaths[0], 'orchestration', archived)), false, `archived ${archived} outside skillPaths`);
  }
  assert.equal(existsSync(join(res.skillPaths[0], 'orchestration', 'coordinator')), false, 'deleted coordinator outside skillPaths');
  assert.equal(existsSync(join(res.skillPaths[0], 'user-invoked', 'curate', 'SKILL.md')), true);
  assert.equal(existsSync(join(res.skillPaths[0], 'utility', 'shot', 'SKILL.md')), true);
});

test('skillPaths omits the bank skills dir when it does not exist', { skip: !canTs }, async () => {
  process.env.MEMORY_BANK = tmp(); // no skills/global inside
  const h = await setup();
  const res = await h.events.resources_discover(EV.resources_discover, h.ctx('s-noskills'));
  const { skillsHome } = await import('../../bin/entity/skill.mjs');
  assert.deepEqual(res.skillPaths, [join(repoRoot(), 'agent-skills'), skillsHome()]);
});

test('skillPaths follows MEMORY_BANK changed between calls', { skip: !canTs }, async () => {
  const [a, b] = [skillsBank(), skillsBank()];
  const h = await setup();
  process.env.MEMORY_BANK = a;
  assert.deepEqual((await h.events.resources_discover(EV.resources_discover, h.ctx('s-a'))).skillPaths[2], join(a, 'skills', 'global'));
  process.env.MEMORY_BANK = b;
  assert.deepEqual((await h.events.resources_discover(EV.resources_discover, h.ctx('s-b'))).skillPaths[2], join(b, 'skills', 'global'));
});

test('skillPaths falls back to ~/.config/luna-bank/bank, then ~/bank, when MEMORY_BANK is unset', { skip: !canTs }, async () => {
  const saved = { MEMORY_BANK: process.env.MEMORY_BANK, HOME: process.env.HOME };
  try {
    delete process.env.MEMORY_BANK;
    const home = tmp(); process.env.HOME = home;
    const h = await setup();
    mkdirSync(join(home, 'bank', 'skills', 'global'), { recursive: true });
    assert.equal((await h.events.resources_discover(EV.resources_discover, h.ctx('s-home'))).skillPaths[2], join(home, 'bank', 'skills', 'global'));
    const cfgBank = skillsBank();
    mkdirSync(join(home, '.config', 'luna-bank'), { recursive: true });
    symlinkSync(cfgBank, join(home, '.config', 'luna-bank', 'bank'));
    assert.equal((await h.events.resources_discover(EV.resources_discover, h.ctx('s-cfg'))).skillPaths[2], join(realpathSync(cfgBank), 'skills', 'global'));
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('before_agent_start injects context skills output', { skip: !canTs }, async () => {
  const h = await setup((_cmd, args) => ({ stdout: args[2] === 'skills' ? 'PROJECT SKILL INDEX' : args[2] === 'index' ? 'IDX' : '' }));
  const res = await h.run('s-ctx-skills');
  assert.ok(h.calls.some(c => c.args[1] === 'context' && c.args[2] === 'skills'));
  assert.ok(res.systemPrompt.endsWith('PROJECT SKILL INDEX\n\nIDX'), 'skills output precedes index');
});

test('recorded events: the real session lifecycle runs through the adapter', { skip: !canTs }, async () => {
  const rec = fx('before_agent_start'), sid = rec.ctx.sessionId;
  assert.match(sid, /^[\w-]{8,}$/); // a real pi session id passes the log-stub id guard
  const guardCalls = [];
  const settled = fx('agent_settled').ctx;
  const h = await setup(null, guardBankImpl(guardCalls), settled.usage); // recorded usage is below the guard threshold
  const ctx = h.ctx(sid, rec.ctx.sessionFile);
  await h.events.session_start(EV.session_start, ctx);
  assert.deepEqual((await h.events.resources_discover(EV.resources_discover, ctx)).skillPaths.length >= 1, true);
  const res = await h.events.before_agent_start({ ...rec.event, systemPrompt: 'BASE' }, ctx);
  assert.ok(res.systemPrompt.startsWith('BASE\n\n') && res.systemPrompt.includes('# Memory bank protocol'));
  await h.events.agent_settled({ ...EV.agent_settled }, h.ctx(sid, rec.ctx.sessionFile));
  assert.equal(guardCalls.length, 1);
  assert.equal(guardCalls[0].tokens, settled.usage.tokens);
});

test('BANK_DUMP_EVENTS: dumpEvent writes <n>-<event>.json with the event and the ctx values the adapter reads', { skip: !canTs }, async () => {
  const { dumpEvent } = await import('./bank.ts');
  const dir = join(tmp('bank-pi-dump-'), 'd');
  const rec = fx('agent_settled');
  dumpEvent(dir, 'agent_settled', rec.event, { sessionManager: { getSessionId: () => rec.ctx.sessionId, getSessionFile: () => rec.ctx.sessionFile }, getContextUsage: () => rec.ctx.usage });
  dumpEvent(dir, 'session_start', EV.session_start, undefined); // no ctx: still written
  assert.deepEqual(readdirSync(dir), ['001-agent_settled.json', '002-session_start.json']);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, '001-agent_settled.json'), 'utf8')), rec);
  dumpEvent(join(dir, '001-agent_settled.json', 'x'), 'e', {}, undefined); // unwritable dir: never throws
});

test('BANK_DUMP_EVENTS set: every registered handler writes its event, then runs', { skip: !canTs }, async () => {
  const dir = join(tmp('bank-pi-dump-'), 'd');
  process.env.BANK_DUMP_EVENTS = dir;
  try {
    const h = await setup(cannedExec());
    await h.events.session_start(EV.session_start, h.ctx('s-dump0001'));
    await h.run('s-dump0001');
  } finally { delete process.env.BANK_DUMP_EVENTS; }
  assert.deepEqual(readdirSync(dir), ['001-session_start.json', '002-before_agent_start.json']);
});

test('session_start spawns log-sweep --bg: an idle pi session under HOME gets a stub; the handler returns synchronously', { skip: !canTs }, async () => {
  const env = stubEnv(), home = tmp(), prevHome = process.env.HOME, dir = join(home, '.pi', 'agent', 'sessions', 'x');
  mkdirSync(dir, { recursive: true });
  const sf = join(dir, 'sweep-session.jsonl');
  writeFileSync(sf, [
    JSON.stringify({ type: 'session', version: 3, id: 'pi-sweep-1234', cwd: env.repo }),
    JSON.stringify({ type: 'message', timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: 'hello from a swept pi session', timestamp: 1767225600000 } }),
  ].join('\n') + '\n');
  const old = (Date.now() - 3 * 3600e3) / 1000; utimesSync(sf, old, old);
  const h = await setup();
  let ret;
  process.env.HOME = home;
  try { ret = h.events.session_start(EV.session_start, h.ctx('start1234', undefined)); } finally { process.env.HOME = prevHome; }
  assert.equal(ret, undefined);
  const [s] = await stubs(env.bank);
  assert.match(s, /^user turns: 1$/m);
  assert.match(s, /^session: pi-sweep-1234$/m);
});

// Task 16a: tool_call routes to `bank guard run before-tool --cli pi` next to git-guard (block).
// Not recorded from a real pi run, still hand-built: tool_call of a non-bash tool (names `edit`, `read`, `write`, `grep` and the
// `path` to `file_path` key rename are a hand-built table), tool_call with ctx.ui / ctx.hasUI, and a stub reply per verdict.
// Only the bash tool_call is recorded (fixtures/tool_call.json). The stub replies are the canonical hook JSON pinned by bin/feature/guard-reply.test.mjs.
const pre = (decision, reason) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, ...(reason ? { permissionDecisionReason: reason } : {}) } });
const REPLY = {
  deny: pre('deny', 'g-one: no rm here'), ask: pre('ask', 'g-one: sure?'), noreason: pre('deny'), allow: '{}', empty: '',
  garbage: 'not json {', array: '[1]', nohso: '{"hookSpecificOutput":null}',
};
const guardImpl = (mode, calls) => async (args, opts) => {
  if (args[0] !== 'guard') return '';
  calls.push({ args, input: opts.input });
  return REPLY[mode];
};
const ctxUi = (h, sid, { hasUI, confirm }) => ({ ...h.ctx(sid), hasUI, ui: { confirm } });

test('guard before-tool: recorded bash call sends the canonical payload', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('allow', calls));
  await h.events.tool_call(bashCall('ls'), h.ctx('s-g1'));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['guard', 'run', 'before-tool', '--cli', 'pi']);
  assert.deepEqual(calls[0].input, { hook_event_name: 'PreToolUse', session_id: 's-g1', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'ls' } });
});

test('guard block: returns { block, reason } with the reply reason verbatim', { skip: !canTs }, async () => {
  const h = await setup(null, guardImpl('deny', []));
  assert.deepEqual(await h.events.tool_call(bashCall('rm -rf x'), h.ctx('s-g2')), { block: true, reason: 'g-one: no rm here' });
});

test('guard block without a reason: fixed fallback reason', { skip: !canTs }, async () => {
  const h = await setup(null, guardImpl('noreason', []));
  assert.deepEqual(await h.events.tool_call(bashCall('rm -rf x'), h.ctx('s-g3')), { block: true, reason: 'guard: blocked (no reason given)' });
});

test('guard block covers a non-bash tool and renames path to file_path', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('deny', calls));
  const ev = { type: 'tool_call', toolName: 'edit', toolCallId: 't1', input: { path: '/x/a.txt', oldText: 'a', newText: 'b' } };
  assert.deepEqual(await h.events.tool_call(ev, h.ctx('s-g4')), { block: true, reason: 'g-one: no rm here' });
  assert.equal(calls[0].input.tool_name, 'Edit');
  assert.deepEqual(calls[0].input.tool_input, { file_path: '/x/a.txt', oldText: 'a', newText: 'b' });
});

test('tool name normalisation table', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('allow', calls));
  const want = { bash: 'Bash', BASH: 'Bash', Bash: 'Bash', read: 'Read', write: 'Write', grep: 'Grep' };
  for (const name of Object.keys(want)) await h.events.tool_call({ type: 'tool_call', toolName: name, toolCallId: 't', input: { command: 'ls' } }, h.ctx('s-g5'));
  assert.deepEqual(calls.map(c => c.input.tool_name), Object.values(want));
});

test('guard ask reply is none: the call proceeds, no confirm, no block', { skip: !canTs }, async () => {
  const h = await setup(null, guardImpl('ask', []));
  let asked = 0;
  const confirm = async () => { asked++; return false; };
  assert.equal(await h.events.tool_call(bashCall('ls'), ctxUi(h, 's-g6', { hasUI: true, confirm })), undefined);
  assert.equal(await h.events.tool_call(bashCall('ls'), ctxUi(h, 's-g6', { hasUI: false, confirm })), undefined);
  assert.equal(asked, 0);
});

test('guard failure modes all let the call through', { skip: !canTs }, async () => {
  for (const mode of ['empty', 'garbage', 'array', 'nohso', 'allow']) {
    const h = await setup(null, guardImpl(mode, []));
    assert.equal(await h.events.tool_call(bashCall('ls'), h.ctx('s-g9')), undefined, mode);
  }
  const h = await setup(null, async args => { if (args[0] === 'guard') throw new Error('spawn blew up'); return ''; });
  assert.equal(await h.events.tool_call(bashCall('ls'), h.ctx('s-g9')), undefined); // a throw would block the call in pi
});

test('guard dispatcher timeout: a hanging bank lets the call through', { skip: !canTs }, async () => {
  const saved = process.env.BANK_ADAPTER_TIMEOUT_MS;
  try {
    process.env.BANK_ADAPTER_TIMEOUT_MS = process.env.BANK_HANG_TIMEOUT_MS || '1500'; // long enough for node to start and write the marker file under load; env override for slower machines
    const root = tmp();
    mkdirSync(join(root, 'adapters', 'pi'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
    copyFileSync(new URL('../../config/defaults.json', import.meta.url), join(root, 'config', 'defaults.json'));
    writeFileSync(join(root, 'adapters', 'pi', 'bank.ts'), readFileSync(new URL('./bank.ts', import.meta.url)));
    writeFileSync(join(root, 'bin', 'bank.mjs'), `import { readFileSync, writeFileSync } from 'node:fs'; readFileSync(0); if (process.argv[2] === 'guard') { writeFileSync(${JSON.stringify(join(root, 'guard-spawned'))}, '1'); setInterval(() => {}, 1000); }\n`);
    const { default: register } = await import(join(root, 'adapters', 'pi', 'bank.ts'));
    const events = {};
    register({ on: (e, f) => { events[e] = f; } });
    const ctx = { sessionManager: { getSessionId: () => 's-hang' } };
    assert.equal(await events.tool_call(bashCall('ls'), ctx), undefined);
    assert.equal(existsSync(join(root, 'guard-spawned')), true);
  } finally { if (saved === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = saved; }
});

test('tool input with quotes, newlines and unicode reaches the guard intact', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('allow', calls));
  const command = `echo "a" 'b'\nline2 é ü`;
  await h.events.tool_call(bashCall(command), h.ctx('s-g10'));
  assert.equal(calls[0].input.tool_input.command, command);
});

test('no session id: only git-guard runs', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('deny', calls));
  assert.equal(await h.events.tool_call(bashCall('ls')), undefined);
  assert.equal(calls.length, 0);
});

test('git-guard deny wins over the guard reply', { skip: !canTs }, async () => {
  const h = await setup(null, async args => args[0] === 'git-guard' ? pre('deny', 'git-guard: x') : pre('deny', 'g-one'));
  assert.deepEqual(await h.events.tool_call(bashCall('git push'), h.ctx('s-g11')), { block: true, reason: 'git-guard: x' });
});

test('non-string toolName spawns nothing', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, async (args) => { calls.push(args); return ''; });
  assert.equal(await h.events.tool_call({ tool: 'bash', input: EV.tool_call.input }, h.ctx('s-g12')), undefined);
  assert.equal(calls.length, 0);
  assert.equal(h.calls.length, 0);
});

// Task 16b: input, tool_result and session_before_compact route to `bank guard run <moment> --cli pi`.
// Not recorded from a real pi run, still hand-built: input, tool_result, session_before_compact (and session_compact).
// Each test builds its event by swapping fields of a recorded envelope (`{ ...EV.tool_call, type: 'tool_result', content: [...], isError: false }`
// and so on; the field set follows pi's types.d.ts). The live check is task 24 (two-turn smoke per CLI).
REPLY.inject = JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'g-one: remember X' } });
REPLY.topblock = JSON.stringify({ decision: 'block', reason: 'g-one: keep going' });
const uiCtx = (h, sid, hasUI, file) => { const notes = []; return { ...h.ctx(sid, file), hasUI, ui: { confirm: async () => false, notify: m => notes.push(m) }, notes }; };
const has = (h, name) => assert.equal(typeof h.events[name], 'function', `handler ${name} is registered`);
const FAIL = ['empty', 'garbage', 'array', 'nohso', 'allow', 'ask'];
const failTable = async (name, ev, ctxOf) => {
  for (const mode of FAIL) {
    const h = await setup(null, guardImpl(mode, [])); has(h, name);
    assert.equal(await h.events[name](ev, ctxOf(h)), undefined, mode);
  }
  const h = await setup(null, async args => { if (args[0] === 'guard') throw new Error('spawn blew up'); return ''; }); has(h, name);
  assert.equal(await h.events[name](ev, ctxOf(h)), undefined, 'rejecting bankFn');
};
const inputEv = (text, source = 'interactive', extra = {}) => ({ type: 'input', text, source, ...extra });

test('input: payload carries the prompt and the session; a block returns handled and notifies the user', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('deny', calls)); has(h, 'input');
  const ctx = uiCtx(h, 's-i1', true);
  assert.deepEqual(await h.events.input(inputEv('rm all'), ctx), { action: 'handled' });
  assert.deepEqual(calls[0].args, ['guard', 'run', 'prompt-submit', '--cli', 'pi']);
  assert.deepEqual(calls[0].input, { hook_event_name: 'UserPromptSubmit', session_id: 's-i1', cwd: process.cwd(), prompt: 'rm all' });
  assert.deepEqual(ctx.notes, ['g-one: no rm here']);
});

test('input: block without UI is still handled, no notify call, no throw', { skip: !canTs }, async () => {
  const h = await setup(null, guardImpl('deny', [])); has(h, 'input');
  const ctx = uiCtx(h, 's-i2', false);
  assert.deepEqual(await h.events.input(inputEv('rm all', 'rpc'), ctx), { action: 'handled' });
  assert.deepEqual(ctx.notes, []);
  assert.deepEqual(await h.events.input(inputEv('rm all'), h.ctx('s-i2')), { action: 'handled' }); // ctx without ui at all
});

test('input: additionalContext transforms the text and keeps images', { skip: !canTs }, async () => {
  const h = await setup(null, guardImpl('inject', [])); has(h, 'input');
  assert.deepEqual(await h.events.input(inputEv('hello'), h.ctx('s-i3')), { action: 'transform', text: 'hello\n\ng-one: remember X', images: undefined });
  const images = [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }];
  assert.deepEqual(await h.events.input(inputEv('hello', 'interactive', { images }), h.ctx('s-i3')), { action: 'transform', text: 'hello\n\ng-one: remember X', images });
});

test('input: an extension-sourced prompt spawns nothing', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('deny', calls)); has(h, 'input');
  assert.equal(await h.events.input(inputEv('continue', 'extension'), h.ctx('s-i4')), undefined);
  assert.equal(calls.length, 0);
});

test('input: prompt with quotes, newlines and unicode reaches the guard intact', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('allow', calls)); has(h, 'input');
  const prompt = `say "a" 'b'\nline2 é ü 日本`;
  await h.events.input(inputEv(prompt), h.ctx('s-i5'));
  assert.equal(calls[0].input.prompt, prompt);
});

test('input: empty text and failure modes pass', { skip: !canTs }, async () => {
  await failTable('input', inputEv('hi'), h => h.ctx('s-i6'));
  const calls = [];
  const h = await setup(null, guardImpl('allow', calls)); has(h, 'input');
  assert.equal(await h.events.input(inputEv(''), h.ctx('s-i6')), undefined);
  assert.equal(calls.length, 1); // empty text still spawns once
  assert.equal(await h.events.input(inputEv('hi'), undefined), undefined); // no ctx: no session id, no spawn
  assert.equal(calls.length, 1);
});

const resultEv = (over = {}) => ({ ...EV.tool_call, type: 'tool_result', toolName: 'bash', content: [{ type: 'text', text: 'a' }, { type: 'image', data: 'AAAA' }, { type: 'text', text: 'b' }], isError: false, ...over });

test('tool_result: text blocks are joined into tool_response, tool name normalised', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('allow', calls)); has(h, 'tool_result');
  await h.events.tool_result(resultEv(), h.ctx('s-r1'));
  assert.deepEqual(calls[0].args, ['guard', 'run', 'after-tool', '--cli', 'pi']);
  assert.deepEqual(calls[0].input, { hook_event_name: 'PostToolUse', session_id: 's-r1', cwd: process.cwd(), tool_name: 'Bash', tool_input: EV.tool_call.input, tool_response: 'a\nb' });
});

test('tool_result: inject or block appends one text block, never replaces content, never sets isError', { skip: !canTs }, async () => {
  for (const [mode, text] of [['inject', 'g-one: remember X'], ['topblock', 'g-one: keep going']]) {
    const h = await setup(null, guardImpl(mode, [])); has(h, 'tool_result');
    const ev = resultEv();
    const res = await h.events.tool_result(ev, h.ctx('s-r2'));
    assert.equal(res.content.length, ev.content.length + 1, mode);
    assert.deepEqual(res.content.slice(0, ev.content.length), ev.content, mode);
    assert.deepEqual(res.content.at(-1), { type: 'text', text }, mode);
    assert.ok(!('isError' in res), mode);
  }
});

test('tool_result: failure modes and a missing session id return undefined', { skip: !canTs }, async () => {
  await failTable('tool_result', resultEv(), h => h.ctx('s-r3'));
  const calls = [];
  const h = await setup(null, guardImpl('topblock', calls)); has(h, 'tool_result');
  assert.equal(await h.events.tool_result(resultEv(), undefined), undefined);
  assert.equal(calls.length, 0);
});

test('tool_result: an isError result spawns nothing and returns undefined', { skip: !canTs }, async () => {
  for (const mode of ['inject', 'topblock']) {
    const calls = [];
    const h = await setup(null, guardImpl(mode, calls)); has(h, 'tool_result');
    assert.equal(await h.events.tool_result(resultEv({ isError: true }), h.ctx('s-r4')), undefined, mode);
    assert.equal(calls.length, 0, mode);
  }
  const calls = [];
  const h = await setup(null, guardImpl('inject', calls));
  await h.events.tool_result(resultEv({ isError: false }), h.ctx('s-r5'));
  await h.events.tool_result(resultEv({ isError: undefined }), h.ctx('s-r5'));
  assert.equal(calls.length, 2); // only isError === true is skipped
});

test('no agent_before_settle handler: turn end has no guard moment, agent_settled stays', { skip: !canTs }, async () => {
  const h = await setup();
  assert.equal(h.events.agent_before_settle, undefined);
  assert.equal(typeof h.events.agent_settled, 'function');
});

test('session_before_compact: block returns cancel, still writes the pi compaction stub and clears the context warning', { skip: !canTs }, async () => {
  const env = stubEnv(), calls = [];
  const impl = async (args, opts) => args[0] === 'guard' ? guardImpl('topblock', calls)(args, opts) : guardBankImpl([])(args, opts);
  const h = await setup(null, impl, { tokens: 190000 });
  has(h, 'session_before_compact');
  await withCwd(env.repo, async () => {
    await h.run('s-compact-blk');
    await h.events.agent_settled(EV.agent_settled, h.ctx('s-compact-blk'));
    assert.ok((await h.run('s-compact-blk')).systemPrompt.includes(GUARD_MSG));
    const ctx = uiCtx(h, 's-compact-blk', true, env.file);
    assert.deepEqual(await h.events.session_before_compact({ type: 'session_before_compact', reason: 'threshold' }, ctx), { cancel: true });
    assert.deepEqual(ctx.notes, ['g-one: keep going']);
    const [s] = await stubs(env.bank);
    assert.match(s, /# Log stub \(pi compaction\)/);
    assert.ok(!(await h.run('s-compact-blk')).systemPrompt.includes(GUARD_MSG));
    assert.deepEqual(calls[0].args, ['guard', 'run', 'pre-compact', '--cli', 'pi']);
    assert.deepEqual(calls[0].input, { hook_event_name: 'PreCompact', session_id: 's-compact-blk', cwd: process.cwd(), trigger: 'auto' });
  });
});

test('session_before_compact: manual maps to trigger manual; overflow is never cancelled', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('topblock', calls)); has(h, 'session_before_compact');
  assert.deepEqual(await h.events.session_before_compact({ type: 'session_before_compact', reason: 'manual' }, h.ctx('s-c2')), { cancel: true });
  assert.equal(calls[0].input.trigger, 'manual');
  assert.equal(await h.events.session_before_compact({ type: 'session_before_compact', reason: 'overflow' }, h.ctx('s-c2')), undefined);
});

test('session_before_compact: a missing reason is treated as auto and passes on failure', { skip: !canTs }, async () => {
  const calls = [];
  let h = await setup(null, guardImpl('allow', calls)); has(h, 'session_before_compact');
  assert.equal(await h.events.session_before_compact({}, h.ctx('s-c3')), undefined);
  assert.equal(calls[0].input.trigger, 'auto');
  await failTable('session_before_compact', {}, h => h.ctx('s-c3'));
});

test('session_compact still only writes the stub', { skip: !canTs }, async () => {
  const calls = [];
  const h = await setup(null, guardImpl('topblock', calls)); has(h, 'session_before_compact');
  assert.equal(await h.events.session_compact({}, h.ctx('s-c4')), undefined);
  assert.equal(calls.length, 0);
});

test('guard dispatcher timeout: all three events fail open', { skip: !canTs }, async () => {
  const saved = process.env.BANK_ADAPTER_TIMEOUT_MS;
  try {
    process.env.BANK_ADAPTER_TIMEOUT_MS = process.env.BANK_HANG_TIMEOUT_MS || '1500'; // long enough for node to start and write the marker file under load; env override for slower machines
    const root = tmp();
    mkdirSync(join(root, 'adapters', 'pi'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
    copyFileSync(new URL('../../config/defaults.json', import.meta.url), join(root, 'config', 'defaults.json'));
    writeFileSync(join(root, 'adapters', 'pi', 'bank.ts'), readFileSync(new URL('./bank.ts', import.meta.url)));
    writeFileSync(join(root, 'bin', 'bank.mjs'), `import { readFileSync, writeFileSync } from 'node:fs'; readFileSync(0); if (process.argv[2] === 'guard') { writeFileSync(${JSON.stringify(join(root, 'spawned'))}, '1'); setInterval(() => {}, 1000); }\n`);
    const { default: register } = await import(join(root, 'adapters', 'pi', 'bank.ts'));
    const events = {};
    register({ on: (e, f) => { events[e] = f; } });
    const ctx = { sessionManager: { getSessionId: () => 's-hang' } };
    for (const n of ['input', 'tool_result', 'session_before_compact']) assert.equal(typeof events[n], 'function', n);
    // Parallel: each event waits out its own budget, so three in a row cost three budgets.
    const replies = await Promise.all([events.input(inputEv('hi'), ctx), events.tool_result(resultEv(), ctx), events.session_before_compact({ reason: 'threshold' }, ctx)]);
    assert.deepEqual(replies, [undefined, undefined, undefined]);
    assert.equal(existsSync(join(root, 'spawned')), true);
  } finally { if (saved === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = saved; }
});

test('systemMessage in guard reply is forwarded to the user via notify across moments', { skip: !canTs }, async () => {
  const replyWithSystemMsg = JSON.stringify({
    systemMessage: 'guard g-broken: check crashed (failed open; later errors are recorded only)',
  });
  const h = await setup(null, async () => replyWithSystemMsg);
  const ctx = uiCtx(h, 's-sys1', true);
  await h.events.tool_call(bashCall('ls'), ctx);
  assert.deepEqual(ctx.notes, ['guard g-broken: check crashed (failed open; later errors are recorded only)']);
});

// Fake gh for the session-start sync tests: appends "$PWD $@" to $GH_LOG, blocks until the $GH_GATE file exists, then appends a line to $GH_DONE, prints [] for `pr`, the default branch for `repo`.
const fakeGhBin = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), ['#!/bin/sh', 'echo "$PWD $@" >> "$GH_LOG"', 'while [ -n "$GH_GATE" ] && [ ! -e "$GH_GATE" ]; do sleep 0.05; done', 'echo done >> "$GH_DONE"', 'if [ "$1" = pr ]; then printf "[]"; else printf \'{"defaultBranchRef":{"name":"main"}}\'; fi', ''].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
// Poll the gh log until `re` matches; the bound is BANK_ADAPTER_TIMEOUT_MS (env override from bin/testkit.mjs), not a literal.
const ghSeen = async (log, re) => {
  const end = Date.now() + Number(process.env.BANK_ADAPTER_TIMEOUT_MS || 60000);
  while (Date.now() < end) { if (existsSync(log) && re.test(readFileSync(log, 'utf8'))) return true; await new Promise(f => setTimeout(f, 50)); }
  return false;
};
const linkItem = (bank, repo) => {
  const k = mkput(0);
  k(bank, 'work/px/backlog/a.md', '# a\n\nTodo:\n');
  k(bank, 'work/px/backlog/a.claim', `feat-s\ncheckout: ${realpathSync(join(repo, '.git'))}\nlinked: 2026-11-01T00:00:00.000Z\n`);
};

test('session_start spawns backlog sync --bg for the cwd project; the handler returns synchronously', { skip: !canTs }, async () => {
  const env = stubEnv(), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done'), h = await setup();
  linkItem(env.bank, env.repo);
  const saved = { PATH: process.env.PATH, GH_LOG: process.env.GH_LOG, GH_GATE: process.env.GH_GATE, GH_DONE: process.env.GH_DONE, cwd: process.cwd() };
  process.env.PATH = fakeGhBin() + ':' + saved.PATH; process.env.GH_LOG = log; process.env.GH_GATE = gate; process.env.GH_DONE = done;
  try {
    process.chdir(env.repo);
    const ret = h.events.session_start(EV.session_start, h.ctx('sync1234', undefined));
    assert.equal(ret, undefined);
    // The first gh call is `repo view` (default branch): it blocks on the gate, and `pr list` only starts once it ends (waiting for `pr list` here waits out gh_ms, 5 s).
    assert.ok(await ghSeen(log, /repo view/), 'sync reached gh');
    assert.ok(!existsSync(done), 'gh is still blocked on the gate: the handler did not wait for it');
    writeFileSync(gate, '');
    assert.ok(await ghSeen(log, /pr list --head feat-s/), 'sync reached gh pr list');
    for (const end = Date.now() + Number(process.env.BANK_ADAPTER_TIMEOUT_MS || 60000); !existsSync(done) && Date.now() < end;) await new Promise(f => setTimeout(f, 50));
    assert.ok(existsSync(done), 'gh finished once released');
  } finally {
    process.chdir(saved.cwd);
    for (const k of ['PATH', 'GH_LOG', 'GH_GATE', 'GH_DONE']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});

test('config: broken or missing defaults.json spawns nothing and logs one error', { skip: !canTs }, async () => {
  for (const mode of ['missing', 'malformed']) {
    const root = tmp();
    mkdirSync(join(root, 'adapters', 'pi'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true });
    writeFileSync(join(root, 'adapters', 'pi', 'bank.ts'), readFileSync(new URL('./bank.ts', import.meta.url)));
    writeFileSync(join(root, 'bin', 'bank.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(root, 'spawned'))}, '1');\n`);
    if (mode === 'malformed') {
      mkdirSync(join(root, 'config'), { recursive: true });
      writeFileSync(join(root, 'config', 'defaults.json'), '{');
    }
    const errs = [];
    const origError = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    try {
      const { default: register } = await import(join(root, 'adapters', 'pi', 'bank.ts'));
      const events = {};
      register({ on: (e, f) => { events[e] = f; } });
      const ctx = { sessionManager: { getSessionId: () => 's-cfg', getSessionFile: () => join(root, 's.jsonl') }, getContextUsage: () => ({ tokens: 999999 }) };
      assert.deepEqual(await events.before_agent_start({ ...EV.before_agent_start, systemPrompt: 'BASE' }, ctx), { systemPrompt: 'BASE' });
      events.session_start(EV.session_start, ctx);
      await events.agent_settled(EV.agent_settled, ctx);
      assert.equal(await events.tool_call(bashCall('ls'), ctx), undefined);
      await new Promise(r => setTimeout(r, 100));
      assert.equal(existsSync(join(root, 'spawned')), false, `${mode}: marker file must not be created`);
      const cfgErrs = errs.filter(x => x.startsWith('bank: config:'));
      assert.equal(cfgErrs.length, 1, `${mode}: expected 1 config error, got ${JSON.stringify(errs)}`);
    } finally {
      console.error = origError;
    }
  }
});

test('config: the adapter reads no warn_tokens: defaults.json without it still works', { skip: !canTs }, async () => {
  const root = tmp();
  mkdirSync(join(root, 'adapters', 'pi'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
  writeFileSync(join(root, 'adapters', 'pi', 'bank.ts'), readFileSync(new URL('./bank.ts', import.meta.url)));
  writeFileSync(join(root, 'bin', 'bank.mjs'), `process.stdout.write('PING');\n`);
  writeFileSync(join(root, 'config', 'defaults.json'), JSON.stringify({ timeouts: { adapter_ms: { default: 5000 } } }));
  const { default: register } = await import(join(root, 'adapters', 'pi', 'bank.ts'));
  const events = {};
  register({ on: (e, f) => { events[e] = f; } });
  const ctx = { sessionManager: { getSessionId: () => 's-nowarn', getSessionFile: () => undefined }, getContextUsage: () => ({ tokens: 1 }) };
  const res = await events.before_agent_start({ ...EV.before_agent_start, systemPrompt: 'BASE' }, ctx);
  assert.ok(res.systemPrompt.includes('PING'), 'bank ran: config accepted without warn_tokens');
});

test('config: adapter timeout comes from config/defaults.json', { skip: !canTs }, async () => {
  const saved = process.env.BANK_ADAPTER_TIMEOUT_MS;
  try {
    delete process.env.BANK_ADAPTER_TIMEOUT_MS;
    const root = tmp();
    mkdirSync(join(root, 'adapters', 'pi'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
    writeFileSync(join(root, 'adapters', 'pi', 'bank.ts'), readFileSync(new URL('./bank.ts', import.meta.url)));
    const defaults = JSON.parse(readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8'));
    defaults.timeouts.adapter_ms.default = 200;
    writeFileSync(join(root, 'config', 'defaults.json'), JSON.stringify(defaults));
    writeFileSync(join(root, 'bin', 'bank.mjs'), "import { readFileSync } from 'node:fs'; readFileSync(0); if (process.argv[2] === 'guard') setInterval(() => {}, 1000);\n");
    const { default: register } = await import(join(root, 'adapters', 'pi', 'bank.ts'));
    const events = {};
    register({ on: (e, f) => { events[e] = f; } });
    const ctx = { sessionManager: { getSessionId: () => 's-cfg-timeout' } };
    const t0 = Date.now();
    assert.equal(await events.tool_call(bashCall('ls'), ctx), undefined);
    assert.ok(Date.now() - t0 < 1000, 'should timeout in <1s using config default 200ms');
  } finally {
    if (saved === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = saved;
  }
});

// Fake `node` first on PATH: appends its argv to $NODE_LOG and exits, so the test sees exactly which bank.mjs commands session_start spawns.
const fakeNodeBin = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'node'), ['#!/bin/sh', 'echo "$@" >> "$NODE_LOG"', ''].join('\n'));
  chmodSync(join(bin, 'node'), 0o755);
  return bin;
};

test('session_start spawns curate-bg --quiet and audit snapshot --due --bg after backlog sync --bg; the handler returns synchronously', { skip: !canTs }, async () => {
  const log = join(tmp(), 'node.log'), h = await setup();
  const saved = { PATH: process.env.PATH, NODE_LOG: process.env.NODE_LOG };
  process.env.PATH = fakeNodeBin() + ':' + saved.PATH; process.env.NODE_LOG = log;
  try {
    const ret = h.events.session_start(EV.session_start, h.ctx('curate1234', undefined));
    assert.equal(ret, undefined);
    assert.ok(await ghSeen(log, /^(.*\n){4}/), 'all four bg commands were spawned');
    const argv = readFileSync(log, 'utf8').trim().split('\n').map(l => l.split(' ').slice(1).join(' '));
    assert.deepEqual(argv.sort(), ['audit snapshot --due --bg', 'backlog sync --bg', 'curate-bg --quiet', 'log-sweep --bg']); // children race on the log: order is not asserted
  } finally {
    for (const k of ['PATH', 'NODE_LOG']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});

test('pstack child session_start spawns backlog sync --bg only: no log-sweep, no curate-bg, no audit snapshot', { skip: !canTs }, async () => {
  const log = join(tmp(), 'node.log'), h = await setup(undefined, undefined, undefined, CHILD_ARGV);
  const saved = { PATH: process.env.PATH, NODE_LOG: process.env.NODE_LOG };
  process.env.PATH = fakeNodeBin() + ':' + saved.PATH; process.env.NODE_LOG = log;
  try {
    const ret = h.events.session_start(EV.session_start, h.ctx('child1234', undefined));
    assert.equal(ret, undefined);
    assert.ok(await ghSeen(log, /backlog sync --bg/), 'backlog sync --bg was spawned');
    await new Promise(f => setTimeout(f, 300)); // the other spawns, if any, start in the same tick: give them time to land
    const argv = readFileSync(log, 'utf8').trim().split('\n').map(l => l.split(' ').slice(1).join(' '));
    assert.deepEqual(argv, ['backlog sync --bg']);
  } finally {
    for (const k of ['PATH', 'NODE_LOG']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});

test('compaction drops the cached main inject: the next run re-runs the context commands', { skip: !canTs }, async () => {
  const h = await setup(cannedExec());
  await h.run('s-recompute');
  const n = h.calls.length;
  await h.events.session_compact({}, h.ctx('s-recompute'));
  await h.run('s-recompute');
  assert.equal(h.calls.length, n * 2, 'six commands ran again after compaction');
});

test('pstack child compaction keeps its cached subagent inject', { skip: !canTs }, async () => {
  const h = await setup(cannedExec(), undefined, undefined, CHILD_ARGV);
  await h.run('s-child-keep');
  const n = h.calls.length;
  await h.events.session_compact({}, h.ctx('s-child-keep'));
  await h.run('s-child-keep');
  assert.equal(h.calls.length, n);
});

// Probed live 2026-11-14 on pi 1.4.0: ctx.reload() fired session_shutdown {reason:'reload'} then session_start {reason:'reload'}, same session id and same session file.
test('reload shutdown leaves no stub and spawns no sync: the session goes on', { skip: !canTs }, async () => {
  const env = stubEnv();
  const h = await setup();
  await withCwd(env.repo, async () => {
    h.events.session_shutdown({ type: 'session_shutdown', reason: 'reload' }, h.ctx('reload-sid1', env.file));
    await new Promise(r => setTimeout(r, 600));
    assert.equal(anyStub(env.bank).length, 0);
  });
});

test('session replacement shutdowns (new, resume, fork) still stub the ended session', { skip: !canTs }, async () => {
  for (const reason of ['new', 'resume', 'fork']) {
    const env = stubEnv();
    const h = await setup();
    await withCwd(env.repo, async () => {
      h.events.session_shutdown({ type: 'session_shutdown', reason }, h.ctx(`replace-${reason}1`, env.file));
      assert.equal((await stubs(env.bank)).length, 1, reason);
    });
  }
});
