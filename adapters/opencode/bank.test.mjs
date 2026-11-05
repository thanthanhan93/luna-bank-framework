import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmp, mkput, mkrepo, mergeFixture, g } from '../../bin/testkit.mjs';

const t = () => tmp('bank-oc-');
// setup() spawns `log-sweep --bg`, which reads ~/.claude/projects: point HOME at an empty dir so no test sweeps the real machine's sessions.
process.env.HOME = t();
// Events recorded from a real opencode run with BANK_DUMP_EVENTS (adapters/opencode/fixtures/<kind>.json: { kind, data }).
const fx = kind => JSON.parse(readFileSync(new URL(`./fixtures/${kind}.json`, import.meta.url), 'utf8')).data;
const REC_SID = fx('hook.context').sessionID;
// Not recorded: session.deleted, hooks.compaction (the recorded `opencode run` emitted no session.deleted; compaction needs a long session).
// ev() builds one event from the recorded envelope of its type (session.step.ended and session.execution.succeeded are recorded; `tokens` sits in data) with a swapped session and data; an unrecorded type reuses the execution.started envelope (backlog re-record-opencode-and-pi-compaction-and-step-end-adapter-fi).
const ev = (type, sessionID, data = {}) => {
  const rec = existsSync(new URL(`./fixtures/event.${type}.json`, import.meta.url)) ? fx(`event.${type}`) : fx('event.session.execution.started');
  return { ...rec, type, data: { ...rec.data, sessionID, ...data } };
};
const bank = t();
const kput = mkput(0), put = (rel, s) => kput(bank, rel, s);
const lesson = (paths, body) => `---\npaths: ${paths}\nsource: x\ncreated: 2026-01-01\n---\n${body}\n`;
put('rules/global/g.md', 'GLOBAL RULE\n');
put('rules/global/go.md', lesson('["**/*.go"]', 'GO LESSON'));
put('rules/p4/l.md', lesson('[src/**]', 'SRC LESSON'));
put('work/p4/backlog/p4-item.md', '# STATE P4\n');
put('knowledge/p4/n.md', '---\nsource: a:1\ncreated: 2026-01-01\nsummary: NOTE SUMMARY\n---\nx\n');
process.env.MEMORY_BANK = bank;
const repo = mkrepo('p4');

// Fake opencode v2 ctx: records hooks; `get` returns the session dir unless told to fail.
async function load(opt = { getFails: false }) {
  const { default: plugin } = await import('./bank.js');
  const hooks = {};
  const hook = (n, f) => { hooks[n] = f; }, toolHooks = [], tools = {}, perms = {};
  await plugin.setup({ location: { directory: repo }, session: { hook, get: async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: repo } }; } }, tool: { hook: (n, f) => { toolHooks.push(n); tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: async function* () {} } });
  const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
  return { hooks, toolHooks, tools, perms, system, opt };
}

test('v2 default export: id + setup only', async () => {
  const { default: plugin } = await import('./bank.js');
  assert.deepEqual(Object.keys(plugin).sort(), ['id', 'setup']);
});

test('system prompt: global rules, state, INDEX from the session dir', async () => {
  const p = await load();
  assert.match(await p.system('s1'), /GLOBAL RULE[\s\S]*STATE P4[\s\S]*NOTE SUMMARY/);
});

test('system prompt: global rules over 10k are not truncated', async () => {
  put('rules/global/big.md', 'y'.repeat(11000) + '\nTAIL MARK\n');
  const p = await load(), out = await p.system('s1');
  rmSync(join(bank, 'rules/global/big.md'));
  assert.ok(out.length > 10000); assert.match(out, /TAIL MARK/); assert.doesNotMatch(out, /truncated to output cap/);
});

test('system prompt: 30000-char global rule loads whole, no placeholder', async () => {
  put('rules/global/huge.md', '---\nsource: x\ncreated: 2026-01-01\n---\n' + 'z'.repeat(30000) + '\nTAIL MARK\n');
  let out;
  try { out = await (await load()).system('s-huge'); }
  finally { rmSync(join(bank, 'rules/global/huge.md')); }
  assert.match(out, /TAIL MARK/); assert.doesNotMatch(out, /not loaded/); assert.doesNotMatch(out, /truncated to output cap/);
});

const count = (s, sub) => s.split(sub).length - 1;

test('system prompt: protocol heading once, before the rules part; again once after compaction; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), H = '# Memory bank protocol';
  const out = await p.system('sp1');
  assert.equal(count(out, H), 1); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE')); assert.ok(out.indexOf(H) < out.indexOf('# Bank rules'));
  assert.equal(count(await p.system('sp1'), H), 1); // cached text pushed once per call, not accumulated
  await p.hooks.compaction({ sessionID: 'sp1' });
  const again = await p.system('sp1');
  assert.equal(count(again, H), 1); assert.ok(again.indexOf(H) < again.indexOf('GLOBAL RULE'));
});

test('system prompt: works heading once, after the rules part, before INDEX; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), W = '# Bank works';
  const out = await p.system('sw1');
  assert.equal(count(out, W), 1); assert.match(out, /STATE P4/);
  assert.ok(out.indexOf('# Bank rules') < out.indexOf(W)); assert.ok(out.indexOf(W) < out.indexOf('# INDEX:'));
  assert.equal(count(await p.system('sw1'), W), 1); // cached text pushed once per call, not accumulated
});

test('system prompt: glossary once, right before the protocol; cached between; again after compaction', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), G = '# Bank glossary', H = '# Memory bank protocol';
  const out = await p.system('sg1');
  assert.equal(count(out, G), 1); assert.ok(out.startsWith(G)); assert.ok(out.indexOf(G) < out.indexOf(H)); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE'));
  assert.equal(count(await p.system('sg1'), G), 1);
  await p.hooks.compaction({ sessionID: 'sg1' });
  assert.equal(count(await p.system('sg1'), G), 1);
});

test('BANK_ADAPTER_TIMEOUT_MS is honoured: a 1 ms budget yields an empty system prompt, the default budget works', async () => {
  const prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  process.env.BANK_ADAPTER_TIMEOUT_MS = '1';
  try { assert.equal(await (await load()).system('to1'), ''); }
  finally { process.env.BANK_ADAPTER_TIMEOUT_MS = prev; }
  assert.match(await (await load()).system('to2'), /STATE P4/);
});

test('system prompt: no bank leaves no protocol block (no empty header)', async () => {
  const prev = process.env.MEMORY_BANK;
  process.env.MEMORY_BANK = join(t(), 'missing');
  try {
    const out = await (await load()).system('sp2');
    assert.doesNotMatch(out, /# Memory bank protocol|# Bank glossary/); assert.doesNotMatch(out, /^\s/); assert.doesNotMatch(out, /\n{3}/);
  } finally { process.env.MEMORY_BANK = prev; }
});

test('no bank: three turns inject nothing (no NO_BANK text); with a bank all three turns carry context', async () => {
  const prev = process.env.MEMORY_BANK;
  try {
    process.env.MEMORY_BANK = join(t(), 'missing');
    const p = await load();
    for (let i = 0; i < 3; i++) assert.equal(await p.system('nb1'), '', `turn ${i + 1}`);
    process.env.MEMORY_BANK = bank;
    const q = await load();
    for (let i = 0; i < 3; i++) assert.match(await q.system('nb2'), /GLOBAL RULE/, `turn ${i + 1}`);
  } finally { process.env.MEMORY_BANK = prev; }
});

test('no read hook: the only tool hooks are the git-guard on execute.before and pull-main on execute.after, so reading a file triggers no context call', async () => {
  const p = await load();
  assert.deepEqual(Object.keys(p.hooks).sort(), ['compaction', 'context']);
  assert.deepEqual(p.toolHooks, ['execute.before', 'execute.after']);
  assert.deepEqual(Object.keys(p.perms), ['evaluate']);
});

// git-guard (PAR-01): tool.hook('execute.before', e) with e = { tool, sessionID, input }; throwing blocks the call.
// opencode 2.1.0 names the bash tool `shell` (bank knowledge harness-hook-events); a recorded payload of this hook is not in fixtures/ yet.
// `repo` is a main checkout, so a branch switch there is denied.
const guardRun = async (p, tool, command, sessionID = 'ses_guard1') => {
  const f = p.tools['execute.before'];
  assert.ok(f, 'execute.before hook registered');
  return f({ tool, sessionID, input: { command } });
};
const SWITCH = 'git checkout -b feature-x';

test('git-guard: a branch switch in the main checkout is blocked (throws the guard reason), for shell and bash', async () => {
  const p = await load();
  await assert.rejects(guardRun(p, 'shell', SWITCH), /git-guard: main checkout stays on/);
  await assert.rejects(guardRun(p, 'Bash', 'git switch -c feature-y'), /Use a worktree/);
});

test('git-guard: an allowed command passes', async () => {
  const p = await load();
  await guardRun(p, 'shell', 'git status');
  await guardRun(p, 'shell', 'ls -la');
});

test('git-guard: a non-bash tool skips the guard', async () => {
  const p = await load();
  await guardRun(p, 'read', SWITCH);
  await guardRun(p, 'edit', SWITCH);
});

test('git-guard: a guard failure (timeout) does not block', async () => {
  const p = await load(), prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  await assert.rejects(guardRun(p, 'shell', SWITCH)); // blocks at the default budget
  process.env.BANK_ADAPTER_TIMEOUT_MS = '1';
  try { await guardRun(p, 'shell', SWITCH); }
  finally { process.env.BANK_ADAPTER_TIMEOUT_MS = prev; }
});

test('system prompt: rule with legacy paths: frontmatter loads as a plain rule', async () => {
  const out = await (await load()).system('s2');
  assert.match(out, /SRC LESSON/); assert.match(out, /GO LESSON/);
});

test('session lookup failure: falls back to ctx.location, does not cache', async () => {
  const p = await load({ getFails: true });
  assert.match(await p.system('s4'), /STATE P4/);
  put('work/p4/backlog/p4-item.md', '# STATE P4 NEW\n'); p.opt.getFails = false;
  assert.match(await p.system('s4'), /STATE P4 NEW/); // failed lookup was not cached
  assert.match(await p.system('s4'), /STATE P4 NEW/);
  put('work/p4/backlog/p4-item.md', '# STATE P4\n');
  assert.match(await p.system('s4'), /STATE P4 NEW/); // cached
  await p.hooks.compaction({ sessionID: 's4' });
  assert.match(await p.system('s4'), /STATE P4(?! NEW)/); // compaction re-reads the backlog
});

// Stub tests: own bank + repo per test; fake ctx with a pushable event stream.
async function stubEnv() {
  const b = t(), r = mkrepo('px');
  process.env.MEMORY_BANK = b;
  const { default: plugin } = await import('./bank.js');
  const hooks = {}, q = [], children = new Set(); let wake;
  const events = { async *[Symbol.asyncIterator]() { for (;;) { while (q.length) yield q.shift(); await new Promise(f => (wake = f)); } } };
  await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: () => events } });
  const emit = e => { q.push(e); wake?.(); };
  const stubs = async (n = 1) => { for (let i = 0; i < 400; i++) { const d = join(b, 'work/px/log'); const f = existsSync(d) ? readdirSync(d).filter(x => !x.startsWith('.') && x.endsWith('.md') && x.includes('-stub-')) : []; if (f.length >= n) return f.map(x => readFileSync(join(d, x), 'utf8')); await new Promise(f => setTimeout(f, 50)); } return []; };
  const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
  return { hooks, emit, stubs, r, children, system };
}

test('stubs ignores in-flight dotfile temp entries', async () => {
  const p = await stubEnv();
  const d = join(process.env.MEMORY_BANK, 'work/px/log');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '.2026-11-02-1830-stub-bcdef123.md.66687.tmp'), 'temp');
  assert.equal((await p.stubs(0)).length, 0);
});

test('compaction leaves one stub with session id and cwd; repeat does not duplicate', async () => {
  const p = await stubEnv();
  await p.hooks.compaction({ sessionID: 'ses_abcdef123' });
  const [s] = await p.stubs();
  assert.match(s, /session: ses_abcdef123/); assert.ok(s.includes(`cwd: ${p.r}`));
  await p.hooks.compaction({ sessionID: 'ses_abcdef123' }); await new Promise(f => setTimeout(f, 500));
  assert.equal((await p.stubs()).length, 1);
});

test('session.execution.succeeded leaves a stub; session.deleted is ignored', async () => {
  const p1 = await stubEnv();
  p1.emit(ev('session.step.started', 'ses_other0001')); // ignored
  p1.emit(ev('session.execution.succeeded', 'ses_end123456'));
  const all = await p1.stubs();
  assert.equal(all.length, 1); assert.match(all[0], /session: ses_end123456/); assert.ok(all[0].includes('session.execution.succeeded'));

  const p2 = await stubEnv();
  p2.emit(ev('session.deleted', 'ses_del123456'));
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p2.stubs(0)).length, 0);
});

test('child session: end events and compaction leave no stub', async () => {
  const p = await stubEnv();
  p.children.add('ses_child1');
  p.emit(ev('session.execution.succeeded', 'ses_child1'));
  await p.hooks.compaction({ sessionID: 'ses_child1' });
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p.stubs(0)).length, 0);
});

test('context-check: checked at turn end from the last step tokens; >= 150k warns in later context calls, cleared by compaction', async () => {
  const p = await stubEnv();
  // below threshold: nothing
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 40000, cache: { read: 10000 } } }));
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  await new Promise(f => setTimeout(f, 200));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check/);
  // at or above threshold: next context call contains context-check
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 100000, cache: { read: 60000 } } }));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check/); // not per step
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  // the guard runs a bank subprocess (node startup): deadline poll, not a fixed count, so CPU load cannot make it give up early
  for (const end = Date.now() + 15000; Date.now() < end;) {
    if ((await p.system('ses_main1')).includes('context-check')) break;
    await new Promise(f => setTimeout(f, 25));
  }
  assert.match(await p.system('ses_main1'), /context-check/);
  // after compaction: gone
  await p.hooks.compaction({ sessionID: 'ses_main1' });
  assert.doesNotMatch(await p.system('ses_main1'), /context-check/);
});

const skillMd = d => `---\nname: x\ndescription: ${d}\nsource: user 2026-10-31 "q"\ncreated: 2026-10-31\n---\nbody\n`;

test('context hook links global skills once and injects the project index', async () => {
  const keep = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, MEMORY_BANK: process.env.MEMORY_BANK };
  const home = t(), cfg = t(), b = t();
  process.env.HOME = home; process.env.CLAUDE_CONFIG_DIR = cfg; process.env.MEMORY_BANK = b;
  try {
    mkput(0)(b, 'skills/global/gsk/SKILL.md', skillMd('GLOBAL SKILL DESC'));
    mkput(0)(b, 'skills/p4/psk/SKILL.md', skillMd('PROJECT SKILL DESC'));
    const p = await load(), link = join(cfg, 'skills', 'gsk');
    const out = await p.system('sk1');
    assert.ok(lstatSync(link).isSymbolicLink()); assert.equal(realpathSync(link), join(realpathSync(b), 'skills/global/gsk'));
    assert.match(out, /# SKILLS:/); assert.match(out, /psk: PROJECT SKILL DESC/);
    assert.doesNotMatch(out, /created gsk|created:? .*gsk/); // skills-sync output is not injected
    rmSync(link);
    await p.system('sk1');
    assert.equal(existsSync(link), false); // sync ran once per session
  } finally { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test('recorded events: the real stream and the recorded session.get reply run through the adapter', async () => {
  const p = await stubEnv();
  assert.match(REC_SID, /^[\w-]{8,}$/);
  for (const k of ['event.session.created', 'event.session.inbox.enqueued', 'event.session.execution.started', 'event.session.instructions.updated', 'event.session.inbox.delivered']) p.emit(fx(k));
  p.emit(fx('event.session.execution.failed')); // a failed turn is not a turn end: no stub
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p.stubs(0)).length, 0);
  assert.match(await p.system(REC_SID), /# Memory bank protocol/);
});

test('recorded turn end: session.step.ended then session.execution.succeeded leave one stub for the recorded session and no guard warning below the threshold', async () => {
  const p = await stubEnv(), end = fx('event.session.execution.succeeded'), step = fx('event.session.step.ended');
  assert.ok(step.data.tokens.input < 150000); // the recorded step is a small turn
  p.emit(step); p.emit(end);
  const [s] = await p.stubs();
  assert.match(s, new RegExp(`session: ${end.data.sessionID}`));
  assert.doesNotMatch(await p.system(end.data.sessionID), /context-check/);
});

test('BANK_DUMP_EVENTS: hook inputs, session.get replies and stream events are written as <n>-<kind>.json', async () => {
  const dir = join(t(), 'd');
  const code = `import p from ${JSON.stringify(new URL('./bank.js', import.meta.url).href)};
    const q = [{ type: 'session.execution.failed', data: { sessionID: 'ses_dump0001' } }], hooks = {};
    await p.setup({ location: { directory: process.cwd() }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: process.cwd() } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () { yield* q; } } });
    await hooks.context({ sessionID: 'ses_dump0001', system: [] });
    await new Promise(f => setTimeout(f, 300));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, BANK_DUMP_EVENTS: dir }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const kinds = readdirSync(dir).map(f => f.replace(/^\d+-|\.json$/g, '')).sort();
  assert.deepEqual(kinds, ['event.session.execution.failed', 'hook.context', 'session.get']);
});

test('plugin setup spawns log-sweep --bg: an idle transcript under HOME gets a stub, setup does not wait for it', async () => {
  const b = t(), r = mkrepo('px'), home = t(), prevHome = process.env.HOME, dir = join(home, '.claude', 'projects', 'p'), tr = join(dir, 'sweep123-aaaa.jsonl');
  mkdirSync(dir, { recursive: true });
  const rec = (type, ts, text) => JSON.stringify({ type, sessionId: 'sweep123-aaaa', cwd: r, gitBranch: 'main', timestamp: ts, message: { content: text } }) + '\n';
  writeFileSync(tr, rec('user', '2026-01-01T00:00:00Z', 'hello') + rec('user', '2026-01-01T00:10:00Z', 'again'));
  const old = (Date.now() - 3 * 3600e3) / 1000; utimesSync(tr, old, old);
  process.env.MEMORY_BANK = b; process.env.HOME = home;
  try {
    const { default: plugin } = await import('./bank.js');
    await plugin.setup({ location: { directory: r }, session: { hook() {}, get: async () => ({ location: { directory: r } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
  } finally { process.env.HOME = prevHome; }
  const d = join(b, 'work/px/log');
  for (let i = 0; i < 200 && !(existsSync(d) && readdirSync(d).some(f => f.includes('-stub-sweep123'))); i++) await new Promise(f => setTimeout(f, 50));
  const f = readdirSync(d).find(x => x.includes('-stub-sweep123'));
  assert.ok(f, 'sweep wrote the stub');
  assert.match(readFileSync(join(d, f), 'utf8'), /^closed: 2026-01-01T00:10:00.000Z$/m);
});

// Guard engine, before-tool moment (task 15). Routed here: tool.hook('execute.before') -> `bank guard run before-tool --cli opencode`, plus permission.hook('evaluate').
// NOT RECORDED: fixtures for hook.tool.execute.before and hook.permission.evaluate do not exist yet (task 24's live run dumps them with BANK_DUMP_EVENTS), so these payloads are hand-built from the opencode 2.1.0 binary shape { tool, sessionID, input }.
// NOT ROUTED on opencode (no verified payload or reply channel, no recorded fixture; docs/spec/memory/guards.md "Verify live"): session.hook('prompt') (block UNVERIFIED),
// tool.hook('execute.after') (fix UNVERIFIED), session.hook('compaction') (recorded payload is only {sessionID}; spec cell is "rewrite request"), turn end (observe only, no continue).
// A guard on those events does not run on opencode; `bank check` warns. Non-shell resource keys (filePath, path, file_path) are UNVERIFIED: only `shell` was probed.
// Ask without a UI: opencode's own headless auto-reject (probe C) is not testable here; the adapter only emits effect 'ask'. An ask whose evaluate resource differs from the hook key is never asked (fail open).
// The stub replies are the canonical Claude Code hook JSON that bin/feature/guard-reply.test.mjs pins.
const STUB = `import { appendFileSync, readFileSync } from 'node:fs';
const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
if (a[0] === 'guard') {
  appendFileSync(process.env.STUB_LOG, JSON.stringify({ a, input }) + '\\n');
  const m = process.env.STUB_MODE, h = { hookEventName: 'PreToolUse' };
  const out = { deny: { hookSpecificOutput: { ...h, permissionDecision: 'deny', permissionDecisionReason: 'g-one: no rm here' } },
    ask: { hookSpecificOutput: { ...h, permissionDecision: 'ask', permissionDecisionReason: 'g-one: sure?' } },
    system_msg: { systemMessage: 'guard g-broken: error occurred', hookSpecificOutput: {} },
    allow: {}, noreason: { hookSpecificOutput: { ...h, permissionDecision: 'deny' } } }[m];
  if (m === 'garbage') process.stdout.write('not json {');
  else if (m === 'array') process.stdout.write('[1]');
  else if (m === 'nohso') process.stdout.write('{"hookSpecificOutput":null}');
  else if (m === 'crash') process.exit(2);
  else if (m === 'hang') setInterval(() => {}, 1000);
  else if (out) process.stdout.write(JSON.stringify(out));
}
`;

// Copy of the adapter next to a stub bin/bank.mjs (SCRIPT derives from the adapter's own realpath), so the real bank is never spawned for the guard.
async function stubPlugin(opt = {}) {
  const root = t();
  mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true });
  copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
  writeFileSync(join(root, 'bin/bank.mjs'), STUB);
  const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
  const log = process.env.STUB_LOG, tools = {}, perms = {};
  await plugin.setup({
    location: { directory: repo },
    session: {
      hook() {},
      get: async ({ sessionID } = {}) => ({
        location: { directory: repo },
        ...(opt.agentOf?.(sessionID) ? { agent: opt.agentOf(sessionID) } : {}),
        ...(opt.parentOf?.(sessionID) ? { parentID: opt.parentOf(sessionID) } : {}),
      }),
    },
    tool: { hook: (n, f) => { tools[n] = f; } },
    permission: { hook: (n, f) => { perms[n] = f; } },
    event: { subscribe: async function* () {} },
  });
  const calls = () => existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return { tools, perms, calls };
}
async function withMode(mode, fn, opt) {
  const prev = { m: process.env.STUB_MODE, l: process.env.STUB_LOG };
  process.env.STUB_MODE = mode; process.env.STUB_LOG = join(t(), 'log');
  try { return await fn(await stubPlugin(opt)); }
  finally { for (const [k, v] of [['STUB_MODE', prev.m], ['STUB_LOG', prev.l]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}
const exec = (p, tool, input, sid = REC_SID) => p.tools['execute.before']({ tool, sessionID: sid, input });
const evalPerm = async (p, action, resource, sid = REC_SID) => { const e = { sessionID: sid, action, resources: [resource], effect: 'allow' }; await p.perms.evaluate(e); return e; };

test('guard run before-tool: shell call sends the canonical payload with tool_name Bash', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' });
  const [c, ...rest] = p.calls();
  assert.equal(rest.length, 0);
  assert.deepEqual(c.a, ['guard', 'run', 'before-tool', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(c.input), { hook_event_name: 'PreToolUse', session_id: REC_SID, cwd: repo, tool_name: 'Bash', tool_input: { command: 'ls' } });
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

test('guard ask: execute.before does not throw; permission.evaluate sets effect ask with the message', () => withMode('ask', async p => {
  await exec(p, 'shell', { command: 'rm x' });
  const e = await evalPerm(p, 'shell', 'rm x');
  assert.equal(e.effect, 'ask'); assert.equal(e.message, 'g-one: sure?');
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
  await withMode('ask', async q => { p = q; await exec(p, 'shell', { command: 'rm x' }); });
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
  process.env.BANK_ADAPTER_TIMEOUT_MS = '200';
  try {
    await withMode('hang', async p => {
      await exec(p, 'shell', { command: 'rm x' });
      assert.equal((await evalPerm(p, 'shell', 'rm x')).effect, 'allow');
    });
  } finally { if (prev === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = prev; }
});

test('tool input with quotes, newlines and unicode reaches the guard intact', () => withMode('allow', async p => {
  const command = 'echo "a b" \'c\'\n\u00e9cho \u00fc';
  await exec(p, 'shell', { command });
  assert.equal(JSON.parse(p.calls()[0].input).tool_input.command, command);
}));

test('guard systemMessage is logged to stderr via console.error and fails open', () => withMode('system_msg', async p => {
  const errs = [];
  const orig = console.error;
  console.error = (...args) => errs.push(args.join(' '));
  try {
    await exec(p, 'shell', { command: 'ls' });
    assert.ok(errs.some(e => e.includes('guard g-broken: error occurred')), `expected log in ${errs.join('\n')}`);
    assert.equal((await evalPerm(p, 'shell', 'ls')).effect, 'allow');
  } finally {
    console.error = orig;
  }
}));

test('shell call with a missing or empty command spawns no guard; a non-shell tool still does', () => withMode('allow', async p => {
  await exec(p, 'shell', {}); await exec(p, 'shell', { command: '' });
  assert.equal(p.calls().length, 0);
  await exec(p, 'read', { filePath: '/x' });
  assert.equal(p.calls().length, 1);
}));

test('execute.before passes agent_id, agent_type, tool_use_id for child sessions and omits them for main session', () => withMode('allow', async p => {
  // Note: opencode 2.1.0 tool.execute.before passes { tool, sessionID, agent, id, input }
  // (unrecorded event in fixtures/: agent and id fields from binary probe trigger("tool","execute.before",{tool,sessionID,agent,messageID,id,input}))

  await p.tools['execute.before']({
    tool: 'read',
    sessionID: 'child-sess',
    agent: 'critic',
    id: 'call-123',
    input: { path: 'a.txt' },
  });

  await p.tools['execute.before']({
    tool: 'read',
    sessionID: 'main-sess',
    agent: 'default',
    id: 'call-456',
    input: { path: 'b.txt' },
  });

  const captured = p.calls().map(c => ({ args: c.a, input: JSON.parse(c.input) }));
  const childCall = captured.find(c => c.input?.session_id === 'child-sess' && c.args.includes('guard'));
  assert.equal(childCall?.input?.agent_id, 'child-sess');
  assert.equal(childCall?.input?.agent_type, 'critic');
  assert.equal(childCall?.input?.tool_use_id, 'call-123');

  const mainCall = captured.find(c => c.input?.session_id === 'main-sess' && c.args.includes('guard'));
  assert.equal(mainCall?.input?.agent_id, undefined);
  assert.equal(mainCall?.input?.agent_type, undefined);
  assert.equal(mainCall?.input?.tool_use_id, undefined);
}, { parentOf: sid => (sid === 'child-sess' ? 'parent-sess' : undefined) }));

test('execute.before falls back to session.agent and generates tool_use_id when event omits them', () => withMode('allow', async p => {
  await p.tools['execute.before']({
    tool: 'shell',
    sessionID: 'child-sparse',
    input: { command: 'echo 1' },
  });

  const captured = p.calls().map(c => ({ args: c.a, input: JSON.parse(c.input) }));
  const childCall = captured.find(c => c.input?.session_id === 'child-sparse' && c.args.includes('guard'));
  assert.equal(childCall?.input?.agent_id, 'child-sparse');
  assert.equal(childCall?.input?.agent_type, 'probe');
  assert.ok(childCall?.input?.tool_use_id?.startsWith('oc-'));
}, {
  parentOf: sid => (sid === 'child-sparse' ? 'parent-sess' : undefined),
  agentOf: sid => (sid === 'child-sparse' ? 'probe' : undefined),
}));

// pull-main (execute.after on bash/shell): a `gh pr merge` command spawns `bank pull-main`, which fast-forwards the main checkout of the session dir.
// opencode 2.1.0 names the bash tool `shell`; the event is recorded in fixtures/hook.tool.execute.after.json (real run of `gh-axi pr merge` with BANK_DUMP_EVENTS); tests swap command, tool and sessionID.
async function loadIn(dir) {
  const { default: plugin } = await import('./bank.js');
  const tools = {};
  await plugin.setup({ location: { directory: dir }, session: { hook() {}, get: async () => ({ location: { directory: dir } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
  return tools['execute.after'];
}
const head = cwd => g(cwd, 'log', '--format=%s', '-1').trim();
const until = async f => { for (let i = 0; i < 400 && !f(); i++) await new Promise(r => setTimeout(r, 50)); return f(); };

test('pull-main: gh pr merge on shell pulls the main checkout; other commands and tools do not', async () => {
  const { main, wt } = mergeFixture();
  const after = await loadIn(wt);
  const rec = (command, over = {}) => ({ ...fx('hook.tool.execute.after'), sessionID: 'ses_pm0', input: { command }, ...over });
  await after(rec('gh pr view 3'));
  await after(rec('gh pr merge 3', { tool: 'read' }));
  await new Promise(r => setTimeout(r, 500));
  assert.notEqual(head(main), 'merged pr');
  await after(rec('gh pr merge 3 --squash', { sessionID: 'ses_pm1' }));
  assert.ok(await until(() => head(main) === 'merged pr'), 'main checkout fast-forwarded');
});
