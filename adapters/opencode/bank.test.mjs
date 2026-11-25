import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmp, mkbank, mkput, mkrepo, put as putBank } from '../../bin/testkit.mjs';
import { UNROUTED } from '../../bin/entity/guard.mjs';
import { today } from '../../bin/infra/time.mjs';

const t = () => tmp('bank-oc-');
// setup() spawns `log-sweep --bg`, which reads ~/.claude/projects: point HOME at an empty dir so no test sweeps the real machine's sessions.
process.env.HOME = t();
process.env.BANK_OPENCODE_DB = join(t(), 'none.db'); // the sweep's opencode source: never the machine's own store
// log-stub runs `opencode session export <sid>` for the made-up session ids below; the real binary waits out the 10 s export timeout. A fake that fails at once gives the same null records (export format: bin/source/opencode.test.mjs).
const fakeBin = t();
writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
// Events recorded from a real opencode run with BANK_DUMP_EVENTS (adapters/opencode/fixtures/<kind>.json: { kind, data }).
const fx = kind => JSON.parse(readFileSync(new URL(`./fixtures/${kind}.json`, import.meta.url), 'utf8')).data;
const REC_SID = fx('hook.context').sessionID;
// Not recorded: session.deleted, hooks.compaction (the recorded `opencode run` emitted no session.deleted; compaction needs a long session).
// ev() builds one event from the recorded envelope of its type (session.step.ended and session.execution.succeeded are recorded; `tokens` sits in data) with a swapped session and data; an unrecorded type reuses the execution.started envelope.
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
put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill description\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n');
process.env.MEMORY_BANK = bank;
const repo = mkrepo('p4');
put('work/p4/backlog/p4-item.claim', `${execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()}\n`);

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
  assert.match(await p.system('s1'), /GLOBAL RULE[\s\S]*NOTE SUMMARY[\s\S]*STATE P4/);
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

test('system prompt: works heading once, after the rules part, after INDEX; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), W = '# Bank works';
  const out = await p.system('sw1');
  assert.equal(count(out, W), 1); assert.match(out, /STATE P4/);
  assert.ok(out.indexOf('# Bank rules') < out.indexOf(W)); assert.ok(out.indexOf('# INDEX:') < out.indexOf(W));
  assert.equal(count(await p.system('sw1'), W), 1); // cached text pushed once per call, not accumulated
});

test('system prompt: context sections inject in exact order glossary, protocol, rules, skills, index, works', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load();
  const out = await p.system('sg-order');
  const pos = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', '# SKILLS:', '# INDEX:', '# Bank works'].map(x => out.indexOf(x));
  assert.ok(pos[0] >= 0, 'glossary present');
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `section ${i} after section ${i - 1}`);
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

test('no read hook: the only tool hooks are execute.before and execute.after, so reading a file triggers no context call', async () => {
  const p = await load();
  assert.deepEqual(Object.keys(p.hooks).sort(), ['compaction', 'context', 'prompt']);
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
  const hooks = {}, children = new Set(), subs = [];
  const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
  await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
  const emit = e => { for (const sub of subs) { sub.q.push(e); sub.wake?.(); } };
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

test('context-check: checked at turn end from the last step tokens; >= 185k warns in later context calls, cleared by compaction', async () => {
  const p = await stubEnv();
  // below threshold: nothing
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 40000, cache: { read: 10000 } } }));
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  await new Promise(f => setTimeout(f, 200));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
  // at or above threshold: next context call contains context-check
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 120000, cache: { read: 70000 } } }));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/); // not per step
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  // the guard runs a bank subprocess (node startup): deadline poll, not a fixed count, so CPU load cannot make it give up early
  for (const end = Date.now() + 15000; Date.now() < end;) {
    if ((await p.system('ses_main1')).includes('context-check: Context')) break;
    await new Promise(f => setTimeout(f, 25));
  }
  assert.match(await p.system('ses_main1'), /context-check: Context/);
  // after compaction: gone
  await p.hooks.compaction({ sessionID: 'ses_main1' });
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
});

test('context-check: turn nudge fires at the turn end with no step tokens, then clears itself on the next turn', async () => {
  const keep = process.env.BANK_TURN_NUDGE_TURNS;
  process.env.BANK_TURN_NUDGE_TURNS = '2';
  try {
    const p = await stubEnv(), sid = `ses_nudge${process.pid}${Date.now()}`;
    const until = async (pred) => { for (const end = Date.now() + 15000; Date.now() < end;) { if (pred(await p.system(sid))) return; await new Promise(f => setTimeout(f, 25)); } };
    p.emit(ev('session.execution.succeeded', sid));
    await new Promise(f => setTimeout(f, 300));
    assert.doesNotMatch(await p.system(sid), /user turns this session/);
    p.emit(ev('session.execution.succeeded', sid));
    await until(s => s.includes('user turns this session'));
    assert.match(await p.system(sid), /2 user turns this session, no bank log written yet/);
    p.emit(ev('session.execution.succeeded', sid));
    await until(s => !s.includes('user turns this session'));
    assert.doesNotMatch(await p.system(sid), /user turns this session/);
  } finally {
    if (keep === undefined) delete process.env.BANK_TURN_NUDGE_TURNS; else process.env.BANK_TURN_NUDGE_TURNS = keep;
  }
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
  assert.ok(step.data.tokens.input < 185000); // the recorded step is a small turn
  p.emit(step); p.emit(end);
  const [s] = await p.stubs();
  assert.match(s, new RegExp(`session: ${end.data.sessionID}`));
  assert.doesNotMatch(await p.system(end.data.sessionID), /context-check: Context/);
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

// Guard engine, before-tool moment. Routed here: tool.hook('execute.before') -> `bank guard run before-tool --cli opencode`, plus permission.hook('evaluate').
// NOT RECORDED: fixtures for hook.tool.execute.before and hook.permission.evaluate do not exist yet, so these payloads are hand-built from the opencode 2.1.0 binary shape { tool, sessionID, input }.
// Routed: prompt-submit (block, inject), before-tool (block), after-tool (inject); tests for prompt-submit and after-tool are at the end of this file.
// NOT ROUTED on opencode: session.hook('compaction') (recorded payload is only {sessionID}; spec cell is "rewrite request"), turn end (observe only, no continue).
// A guard on those events does not run on opencode; `bank check` warns. Non-shell resource keys (filePath, path, file_path) are UNVERIFIED: only `shell` was probed.
// The adapter emits only deny (no ask kind): a stale ask reply degrades to no verdict.
// The stub replies are the canonical Claude Code hook JSON that bin/feature/guard-reply.test.mjs pins.
const STUB = `import { appendFileSync, readFileSync } from 'node:fs';
const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
appendFileSync(process.env.STUB_LOG, JSON.stringify({ a, input }) + '\\n'); // every call, so context calls are visible too
if (a[0] === 'curate-bg' || a[0] === 'audit') appendFileSync(process.env.STUB_LOG + '.curate', JSON.stringify({ a, cwd: process.cwd() }) + '\\n');
// STUB_LOG_STUB: 'slow' logs a log-stub-done entry after 300 ms (the real log-stub runs opencode session export); 'hang' outlives the test's 5 s wait for sync, so only the adapter budget lets sync run.
if (a[0] === 'log-stub' && process.env.STUB_LOG_STUB === 'slow') await new Promise(f => setTimeout(f, 300)).then(() => appendFileSync(process.env.STUB_LOG, JSON.stringify({ a: ['log-stub-done'], input }) + '\\n'));
// STUB_SKILLS_SYNC=slow: skills-sync logs a skills-sync-done entry after 400 ms, so a caller that does not wait for it is visible.
if (a[0] === 'skills-sync' && process.env.STUB_SKILLS_SYNC === 'slow') await new Promise(f => setTimeout(f, 400)).then(() => appendFileSync(process.env.STUB_LOG, JSON.stringify({ a: ['skills-sync-done'], input }) + '\\n'));
if (a[0] === 'log-stub' && process.env.STUB_LOG_STUB === 'hang') setTimeout(() => {}, 60000);
if (a[0] === 'guard') {
  const m = process.env.STUB_MODE, h = { hookEventName: 'PreToolUse' };
  const moment = a[2];
  const hook = { 'before-tool': 'PreToolUse', 'prompt-submit': 'UserPromptSubmit', 'after-tool': 'PostToolUse', 'subagent-start': 'SubagentStart' }[moment];
  const out = { deny: { hookSpecificOutput: { ...h, permissionDecision: 'deny', permissionDecisionReason: 'g-one: no rm here' } },
    inject: { hookSpecificOutput: { hookEventName: hook, additionalContext: 'g-inj: remember x' } },
    pblock: { decision: 'block', reason: 'g-pb: no prompt' },
    askreply: { hookSpecificOutput: { ...h, permissionDecision: 'ask', permissionDecisionReason: 'g-one: sure?' } },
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
async function stubPlugin(get) {
  const root = t();
  mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
  copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
  copyFileSync(new URL('../../config/defaults.json', import.meta.url), join(root, 'config/defaults.json'));
  writeFileSync(join(root, 'bin/bank.mjs'), STUB);
  const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
  const log = process.env.STUB_LOG, tools = {}, perms = {}, hooks = {}, told = [], subs = [];
  // One queue per subscribe() call, like the real bus: every subscriber sees every event.
  const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
  await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, synthetic: async m => { told.push(m); return {}; }, get: get ?? (async ({ sessionID } = {}) => ({ location: { directory: repo }, ...(String(sessionID).startsWith('ses_child') ? { parentID: 'ses_parent', ...(sessionID === 'ses_child_noagent' ? {} : { agent: 'probe-cap' }) } : {}) })) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe } });
  const emit = e => { for (const sub of subs) { sub.q.push(e); sub.wake?.(); } };
  const allCalls = () => existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  const calls = () => allCalls().filter(c => c.a[0] === 'guard'); // existing guard tests count guard spawns only (log-sweep and backlog sync also log)
  const bgAll = () => existsSync(log + '.curate') ? readFileSync(log + '.curate', 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  const curates = () => bgAll().filter(x => x.a[0] === 'curate-bg'), audits = () => bgAll().filter(x => x.a[0] === 'audit');
  return { tools, perms, hooks, calls, allCalls, curates, audits, emit, told };
}
async function withMode(mode, fn, get) {
  const prev = { m: process.env.STUB_MODE, l: process.env.STUB_LOG };
  process.env.STUB_MODE = mode; process.env.STUB_LOG = join(t(), 'log');
  try { return await fn(await stubPlugin(get)); }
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
test('after-tool payload carries tool_response: the text parts of the result, like Claude Code', () => withMode('allow', async p => {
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

// subagent-start moment: the first `context` hook call of a child session runs the guard; the inject rides only that first request (Claude injects at spawn time, once).
// Payload hand-built on the recorded hook.context shape ({ sessionID, system }); a child session.get reply (parentID, agent) is not recorded.
const ctxCall = async (p, sid) => { const e = { sessionID: sid, system: [] }; await p.hooks.context(e); return e.system; };
const ctxCalls = p => p.allCalls().filter(c => c.a[0] === 'context' || c.a[0] === 'skills-sync').map(c => c.a);
const subCalls = p => p.calls().filter(c => c.a[2] === 'subagent-start');
test('subagent-start: a child session first context call pushes the guard message and sends the canonical payload', () => withMode('inject', async p => {
  const sys = await ctxCall(p, 'ses_child_a');
  assert.deepEqual(sys.at(-1), { type: 'text', text: 'g-inj: remember x' });
  const [c, ...rest] = subCalls(p);
  assert.equal(rest.length, 0);
  assert.deepEqual(c.a, ['guard', 'run', 'subagent-start', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(c.input), { hook_event_name: 'SubagentStart', session_id: 'ses_child_a', cwd: repo, agent_id: 'ses_child_a', agent_type: 'probe-cap' });
}));
test('subagent-start: the second context call of the same child runs no guard and pushes nothing', () => withMode('inject', async p => {
  await ctxCall(p, 'ses_child_a');
  const sys = await ctxCall(p, 'ses_child_a');
  assert.equal(sys.some(x => x.text === 'g-inj: remember x'), false);
  assert.equal(subCalls(p).length, 1);
}));
test('subagent-start: a main session never runs the guard', () => withMode('inject', async p => {
  const sys = await ctxCall(p, REC_SID);
  await ctxCall(p, REC_SID);
  assert.equal(sys.some(x => x.text === 'g-inj: remember x'), false);
  assert.equal(subCalls(p).length, 0);
}));
// Hang budget 2000 ms: the stub must start and log its call before the timeout kills it, also under full-suite load.
test('subagent-start: crash, garbage and hang leave e.system unchanged, and the child is still marked done', async () => {
  for (const m of ['crash', 'garbage', 'hang']) await withMode(m, async p => { if (m === 'hang') process.env.BANK_ADAPTER_TIMEOUT_MS = '2000'; try {
    assert.deepEqual(await ctxCall(p, 'ses_child_a'), []);
    assert.deepEqual(await ctxCall(p, 'ses_child_a'), []);
    assert.equal(subCalls(p).length, 1);
  } finally { delete process.env.BANK_ADAPTER_TIMEOUT_MS; } });
});

// Fake gh for the session-start sync tests: appends "$PWD $@" to $GH_LOG, blocks until the $GH_GATE file exists, then appends a line to $GH_DONE, prints [] for `pr`, the default branch for `repo`.
const fakeGhBin = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), ['#!/bin/sh', 'echo "$PWD $@" >> "$GH_LOG"', 'while [ -n "$GH_GATE" ] && [ ! -e "$GH_GATE" ]; do sleep 0.05; done', 'echo done >> "$GH_DONE"', 'if [ "$1" = pr ]; then printf "[]"; else printf \'{"defaultBranchRef":{"name":"main"}}\'; fi', ''].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const PR_LIST = /pr list --head feat-s --state all/g;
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

test('context hook spawns backlog sync --bg in the session dir: detached, context returns before gh ends, one spawn per session start, non-git dir fails open', async () => {
  const b = t(), repoX = mkrepo('px'), plainDir = t(), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  const saved = { MEMORY_BANK: process.env.MEMORY_BANK, PATH: process.env.PATH, GH_LOG: process.env.GH_LOG, GH_GATE: process.env.GH_GATE, GH_DONE: process.env.GH_DONE };
  process.env.MEMORY_BANK = b; process.env.PATH = fakeGhBin() + ':' + saved.PATH; process.env.GH_LOG = log; process.env.GH_GATE = gate; process.env.GH_DONE = done;
  try {
    const open = async dirPath => {
      const { default: plugin } = await import('./bank.js'), hooks = {};
      await plugin.setup({ location: { directory: dirPath }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: dirPath } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
      return async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
    };
    const system = await open(repoX), text = await system('ses_sync1');
    assert.ok(text.length > 0, 'context is non-empty');
    // The first gh call is `repo view` (default branch): it blocks on the gate, and `pr list` only starts once it ends, so waiting for `pr list` here would wait out gh_ms (5 s).
    assert.ok(await ghSeen(log, /repo view/), 'sync reached gh');
    assert.ok(!existsSync(done), 'gh is still blocked on the gate: context did not wait for it');
    writeFileSync(gate, ''); // release gh; later spawns run to completion
    assert.ok(await ghSeen(log, /pr list --head feat-s --state all/), 'sync reached gh pr list');
    assert.ok(readFileSync(log, 'utf8').includes(realpathSync(repoX) + '/.git pr list'), 'gh ran in the session repo (sync runs it in the checkout .git dir)');
    await system('ses_sync1'); // cached: no second spawn
    await system('ses_sync3'); // sentinel: a new session start spawns; once it is logged, a wrongly spawned cached call (started before it) would be logged too
    assert.ok(await ghSeen(log, /pr list --head feat-s --state all[\s\S]*pr list --head feat-s --state all/), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 2, 'cached call must not spawn again');
    const plain = await open(plainDir);
    assert.equal(typeof await plain('ses_sync2'), 'string'); // non-git dir: no throw, context returns
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('context hook spawns no backlog sync while the session lookup fails (nothing is cached, so every call would respawn)', async () => {
  const b = t(), repoX = mkrepo('px'), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  writeFileSync(gate, ''); // gh never blocks here
  const saved = { MEMORY_BANK: process.env.MEMORY_BANK, PATH: process.env.PATH, GH_LOG: process.env.GH_LOG, GH_GATE: process.env.GH_GATE, GH_DONE: process.env.GH_DONE };
  process.env.MEMORY_BANK = b; process.env.PATH = fakeGhBin() + ':' + saved.PATH; process.env.GH_LOG = log; process.env.GH_GATE = gate; process.env.GH_DONE = done;
  try {
    const open = async get => {
      const { default: plugin } = await import('./bank.js'), hooks = {};
      await plugin.setup({ location: { directory: repoX }, session: { hook: (n, f) => { hooks[n] = f; }, get }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
      return sid => hooks.context({ sessionID: sid, system: [] });
    };
    const failing = await open(async () => { throw new Error('down'); });
    await failing('ses_fail1'); await failing('ses_fail1');
    const ok = await open(async () => ({ location: { directory: repoX } }));
    await ok('ses_ok1'); // sentinel, spawned after the failing calls: once its gh line is logged, an earlier wrong spawn would be logged too
    assert.ok( await ghSeen(log, PR_LIST), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 1, 'failing lookup must not spawn');
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('config: broken or missing defaults.json spawns nothing and logs one error', async () => {
  for (const mode of ['missing', 'malformed']) {
    const root = t();
    mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true });
    copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
    const marker = join(root, 'spawned.log');
    writeFileSync(join(root, 'bin/bank.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(' ') + '\\n');\n`);
    if (mode === 'malformed') {
      mkdirSync(join(root, 'config'), { recursive: true });
      writeFileSync(join(root, 'config/defaults.json'), '{');
    }
    const errs = [];
    const origError = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    try {
      const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
      const hooks = {}, tools = {}, perms = {}, q = []; let wake;
      const events = { async *[Symbol.asyncIterator]() { for (;;) { while (q.length) yield q.shift(); await new Promise(f => (wake = f)); } } };
      await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: repo } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: () => events } });
      assert.equal(typeof hooks.context, 'function', `${mode}: context hook must be registered`);
      assert.equal(typeof hooks.prompt, 'function', `${mode}: prompt hook must be registered`);
      assert.equal(typeof hooks.compaction, 'function', `${mode}: compaction hook must be registered`);
      assert.equal(typeof tools['execute.before'], 'function', `${mode}: execute.before hook must be registered`);
      const ctxEv = { sessionID: REC_SID, system: [] };
      await hooks.context(ctxEv);
      assert.deepEqual(ctxEv.system, []);
      await hooks.prompt({ sessionID: REC_SID, messageID: 'm1', prompt: { text: 'hello' }, metadata: {}, delivery: 'immediate' });
      await tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'ls' } });
      await hooks.compaction({ sessionID: REC_SID });
      q.push(ev('session.step.ended', REC_SID, { tokens: { input: 999999 } }), ev('session.execution.succeeded', REC_SID));
      wake?.();
      await new Promise(r => setTimeout(r, 150));
      assert.equal(existsSync(marker), false, `${mode}: marker log must not exist`);
      const cfgErrs = errs.filter(x => x.startsWith('bank: config:'));
      assert.equal(cfgErrs.length, 1, `${mode}: expected 1 config error, got ${JSON.stringify(errs)}`);
    } finally {
      console.error = origError;
    }
  }
});

test('config: adapter timeout comes from config/defaults.json', async () => {
  const saved = process.env.BANK_ADAPTER_TIMEOUT_MS;
  try {
    delete process.env.BANK_ADAPTER_TIMEOUT_MS;
    const root = t();
    mkdirSync(join(root, 'adapters/opencode'), { recursive: true }); mkdirSync(join(root, 'bin'), { recursive: true }); mkdirSync(join(root, 'config'), { recursive: true });
    copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
    const defaults = JSON.parse(readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8'));
    defaults.timeouts.adapter_ms.default = 200;
    writeFileSync(join(root, 'config/defaults.json'), JSON.stringify(defaults));
    writeFileSync(join(root, 'bin/bank.mjs'), "import { readFileSync } from 'node:fs'; readFileSync(0); if (process.argv[2] === 'guard') setInterval(() => {}, 1000);\n");
    const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
    const tools = {};
    await plugin.setup({ location: { directory: repo }, session: { hook() {}, get: async () => ({ location: { directory: repo } }) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
    const t0 = Date.now();
    await tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'ls' } });
    assert.ok(Date.now() - t0 < 1000, 'should timeout in <1s using config default 200ms');
  } finally {
    if (saved === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = saved;
  }
});

// Context policy: a child session gets rules only; the main session keeps all six parts plus skills-sync (proposal 2026-11-08-subagent-bank-context-policy).
test('context policy: a child session first context call runs one `context subagent --cli opencode`, no skills-sync', () => withMode('allow', async p => {
  await ctxCall(p, 'ses_child_a');
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
}));
test('context policy: the main session runs the six context commands plus skills-sync', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  const got = ctxCalls(p).map(a => a.join(' ')).sort();
  assert.deepEqual(got, ['context glossary', 'context index', 'context protocol', 'context rules --global', 'context skills', 'context works', 'skills-sync']);
}));

// Background curate trigger: the context miss branch spawns detached `curate-bg --quiet` once per main session (own Set, like subStarted).
const ctxOnce = (p, sid) => p.hooks.context({ sessionID: sid, system: [] });
const curatesAfter = async (p, n) => { for (let i = 0; i < 200 && p.curates().length < n; i++) await new Promise(f => setTimeout(f, 25)); await new Promise(f => setTimeout(f, 150)); return p.curates(); };

test('context hook spawns curate-bg --quiet once per session: two calls spawn once, a second session spawns again, a child session spawns none', () => withMode('allow', async p => {
  await ctxOnce(p, 'ses_bg1'); await ctxOnce(p, 'ses_bg1');
  await ctxOnce(p, 'ses_child_bg');
  await ctxOnce(p, 'ses_bg2');
  const c = await curatesAfter(p, 2);
  assert.equal(c.length, 2);
  assert.deepEqual(c.map(x => x.a), [['curate-bg', '--quiet'], ['curate-bg', '--quiet']]);
  assert.equal(realpathSync(c[0].cwd), realpathSync(repo));
  assert.deepEqual(p.audits().map(x => x.a), [['audit', 'snapshot', '--due', '--bg'], ['audit', 'snapshot', '--due', '--bg']], 'audit snapshot --due --bg follows the same once-per-main-session gate');
}));

test('context hook spawns curate-bg --quiet once when the first session lookup fails and the second succeeds', async () => {
  let fail = true;
  await withMode('allow', async p => {
    await ctxOnce(p, 'ses_bgf'); await ctxOnce(p, 'ses_bgf'); // lookup fails, then not
    fail = false; await ctxOnce(p, 'ses_bgf'); await ctxOnce(p, 'ses_bgf');
    await ctxOnce(p, 'ses_bgsentinel');
    assert.equal((await curatesAfter(p, 2)).length, 2);
  }, async () => { if (fail) throw new Error('down'); return { location: { directory: repo } }; });
});

// Orca dispatch marker: a top-level session (recorded session.get, no parentID) in a process with the marker set is a child session. The marker name is owned by bank.js.
const MAIN_SET = ['context glossary', 'context index', 'context protocol', 'context rules --global', 'context skills', 'context works', 'skills-sync'];
const recordedGet = async () => ({ ...fx('session.get'), location: { directory: repo } });
const withMarker = async (value, fn) => {
  const prev = process.env.BANK_DISPATCH;
  process.env.BANK_DISPATCH = value;
  try { return await fn(); } finally { if (prev === undefined) delete process.env.BANK_DISPATCH; else process.env.BANK_DISPATCH = prev; }
};
test('marked session: first context call runs one context subagent --cli opencode, no skills-sync', () => withMarker('1', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
}, recordedGet)));
test('marked session: second context call keeps the subagent set and runs no second subagent-start', () => withMarker('1', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  await ctxCall(p, REC_SID);
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
  assert.equal(subCalls(p).length, 1);
}, recordedGet)));
test('marked session: execute.before sends agent_id (the sessionID)', () => withMarker('1', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  const c = JSON.parse(p.calls().at(-1).input);
  assert.equal(c.agent_id, REC_SID);
}, recordedGet)));
test('marked top-level session: execute.before sends top_level_worker; a child and the main session send none', () => withMarker('1', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, 'ses_child_a');
  const [t, c] = p.calls().slice(-2).map(x => JSON.parse(x.input));
  assert.equal(t.agent_id, REC_SID);
  assert.equal(t.top_level_worker, true);
  assert.equal(c.agent_id, 'ses_child_a');
  assert.equal('top_level_worker' in c, false);
}, async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: REC_SID, agent: 'probe-cap' } : {}) }))));
test('unmarked main session: execute.before sends no top_level_worker', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  const c = JSON.parse(p.calls().at(-1).input);
  assert.equal('top_level_worker' in c, false);
}));
// stubs(0) returns at once, so absence needs a sentinel: an unmarked session (cached as main before the marker is set) ends after the marked one and must leave its stub.
test('marked session: turn end leaves no stub', async () => {
  const p = await stubEnv(), SENTINEL = 'ses_sentinel01';
  await p.system(SENTINEL);
  await withMarker('1', async () => {
    p.emit(ev('session.execution.succeeded', REC_SID));
    p.emit(ev('session.execution.succeeded', SENTINEL));
    const got = await p.stubs(1);
    await new Promise(f => setTimeout(f, 300));
    const all = await p.stubs(1);
    assert.ok(got.some(x => x.includes(`session: ${SENTINEL}`)), 'sentinel stub written');
    assert.equal(all.some(x => x.includes(`session: ${REC_SID}`)), false);
  });
});
// Absence needs a sentinel, not a wait for the 5 s poll bound: an unmarked main session (marker read at its first lookup) calls after the marked one and must spawn curate-bg; once that one is logged, a wrong spawn by the marked session (started earlier) is logged too.
test('marked session: no curate-bg', () => withMode('allow', async p => {
  await withMarker('1', () => ctxOnce(p, REC_SID));
  await ctxOnce(p, 'ses_sentinel_bg');
  assert.equal((await curatesAfter(p, 1)).length, 1, 'only the unmarked sentinel spawned curate-bg');
  assert.equal(p.audits().length, 1, 'audit snapshot follows the same gate: only the unmarked sentinel spawned it');
}, recordedGet));
test('BANK_DISPATCH=0 and empty are not marked: the main set runs', async () => {
  for (const v of ['0', '']) await withMarker(v, () => withMode('allow', async p => {
    await ctxCall(p, REC_SID);
    assert.deepEqual(ctxCalls(p).map(a => a.join(' ')).sort(), MAIN_SET, `BANK_DISPATCH=${JSON.stringify(v)}`);
  }, recordedGet));
});

// Skills-sync links the global skills that `context skills` indexes (bank knowledge skills-sync-link-timing): the system text must not resolve before it ends.
test('context policy: the main session system text waits for a slow skills-sync to finish', async () => {
  process.env.STUB_SKILLS_SYNC = 'slow';
  try {
    await withMode('allow', async p => {
      await ctxCall(p, REC_SID);
      assert.ok(p.allCalls().some(c => c.a[0] === 'skills-sync-done'), 'skills-sync had finished when the context call returned');
    });
  } finally { delete process.env.STUB_SKILLS_SYNC; }
});

// A stream event with no sessionID (location.shutdown shape) must not set tokens, run context-check or leave a stub. The sentinel turn after it is logged last, so a wrong spawn by the earlier events would be logged first.
test('stream events without a sessionID: no context-check, no log-stub; a later event with one still runs', () => withMode('allow', async p => {
  const noSid = (type, data = {}) => ({ ...ev(type, undefined, data), properties: undefined });
  p.emit(noSid('session.step.ended', { tokens: { input: 999999 } }));
  p.emit(noSid('session.execution.succeeded'));
  p.emit(ev('session.execution.succeeded', REC_SID));
  for (let i = 0; i < 200 && !p.allCalls().some(c => c.a[0] === 'log-stub'); i++) await new Promise(f => setTimeout(f, 50));
  await new Promise(f => setTimeout(f, 300));
  const all = p.allCalls();
  const checks = all.filter(c => c.a[0] === 'context-check'), stubs = all.filter(c => c.a[0] === 'log-stub');
  assert.equal(checks.length, 1); assert.equal(JSON.parse(checks[0].input).session_id, REC_SID); assert.equal(JSON.parse(checks[0].input).tokens, undefined);
  assert.equal(stubs.length, 1); assert.equal(JSON.parse(stubs[0].input).session_id, REC_SID);
}));

// A detached child whose spawn fails asynchronously (session dir gone: ENOENT) must be logged, never an uncaught 'error' event that kills the server.
test('detached background spawn failure (session dir missing) is logged and does not crash the process', () => withMode('allow', async p => {
  const gone = join(t(), 'gone');
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await p.hooks.context({ sessionID: 'ses_gone1', system: [] });
    await new Promise(f => setTimeout(f, 300));
  } finally { console.error = prev; }
  assert.ok(errs.some(e => e.startsWith('bank: backlog sync:') || e.startsWith('bank: curate:')), errs.join('\n'));
}, async () => ({ location: { directory: join(tmp('bank-oc-'), 'gone') } })));

const spawnReal = (bankPath, cwd, args, input, env = {}) => spawnSync('node', [new URL('../../bin/bank.mjs', import.meta.url).pathname, ...args], {
  env: { ...process.env, MEMORY_BANK: bankPath, ...env },
  cwd,
  input: input === undefined ? undefined : (typeof input === 'string' ? input : JSON.stringify(input)),
  encoding: 'utf8',
});

async function customPlugin(bankScript, get) {
  const root = t();
  mkdirSync(join(root, 'adapters/opencode'), { recursive: true });
  mkdirSync(join(root, 'bin'), { recursive: true });
  mkdirSync(join(root, 'config'), { recursive: true });
  copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
  copyFileSync(new URL('../../config/defaults.json', import.meta.url), join(root, 'config/defaults.json'));
  writeFileSync(join(root, 'bin/bank.mjs'), bankScript);
  const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
  const hooks = {}, tools = {}, perms = {}, subs = [];
  const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
  await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, get: get ?? (async () => ({ location: { directory: repo } })) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe } });
  const emit = e => { for (const sub of subs) { sub.q.push(e); sub.wake?.(); } };
  return { hooks, tools, perms, emit, root };
}

test('opencode main session: joins glossary, protocol, global and project rules, skills, index and works in order and caches per session', async () => {
  process.env.MEMORY_BANK = bank;
  put('rules/p4/proj-order.md', '---\nsource: x\ncreated: 2026-01-01\n---\nPROJECT ORDER RULE\n');
  try {
    const p = await load();
    const out1 = await p.system('ses_order_cache');
    const markers = ['# Bank glossary', '# Memory bank protocol', 'GLOBAL RULE', 'PROJECT ORDER RULE', '# SKILLS:', '# INDEX:', '# Bank works'];
    const pos = markers.map(m => out1.indexOf(m));
    assert.ok(pos[0] >= 0, 'glossary present');
    for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${markers[i]} after ${markers[i - 1]}`);
    put('rules/p4/proj-order.md', '---\nsource: x\ncreated: 2026-01-01\n---\nCHANGED PROJECT RULE\n');
    const out2 = await p.system('ses_order_cache');
    assert.equal(out2, out1);
    assert.doesNotMatch(out2, /CHANGED PROJECT RULE/);
  } finally { rmSync(join(bank, 'rules/p4/proj-order.md'), { force: true }); }
});

test('opencode session lookup: empty directory falls back to ctx.location and main-session treatment, uncached, retries next call', async () => {
  process.env.MEMORY_BANK = bank;
  let reply = { parentID: 'ses_parent' }; // no location.directory -> falls back to ctx.location and main treatment
  const { default: plugin } = await import('./bank.js');
  const hooks = {};
  await plugin.setup({
    location: { directory: repo },
    session: { hook: (n, f) => { hooks[n] = f; }, get: async () => reply },
    tool: { hook() {} },
    permission: { hook() {} },
    event: { subscribe: async function* () {} },
  });
  const sys = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
  const first = await sys('ses_nodir1');
  assert.match(first, /# Memory bank protocol/);
  assert.match(first, /STATE P4/);
  reply = { location: { directory: repo }, parentID: 'ses_parent' }; // now has directory + parentID -> retried as child
  const second = await sys('ses_nodir1');
  assert.doesNotMatch(second, /# Memory bank protocol/);
  assert.match(second, /GLOBAL RULE/);
});

test('context command failure: failed context command omits only that block in opencode; context-building exception prints an error line', async () => {
  const script = `
    const a = process.argv.slice(2);
    if (a[0] === 'context' && a[1] === 'works') process.exit(1);
    if (a[0] === 'context') process.stdout.write('BLOCK:' + a[1] + '\\n');
  `;
  const p = await customPlugin(script);
  const e = { sessionID: 'ses_failblk', system: [] };
  await p.hooks.context(e);
  const joined = e.system.map(x => x.text).join('\n');
  for (const b of ['glossary', 'protocol', 'rules', 'skills', 'index']) assert.match(joined, new RegExp(`BLOCK:${b}`));
  assert.doesNotMatch(joined, /BLOCK:works/);

  const bErr = t(), rErr = mkrepo('ctxerr');
  mkdirSync(join(bErr, 'rules'), { recursive: true });
  writeFileSync(join(bErr, 'rules/ctxerr'), 'file-not-dir');
  const cli = spawnReal(bErr, rErr, ['context', 'rules']);
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /^bank: context rules failed: /);
});

test('opencode context: successful lookup starts backlog sync in session dir; main session also syncs skills and starts curate-bg and due audit', () => withMode('allow', async p => {
  await ctxOnce(p, REC_SID);
  await ctxOnce(p, 'ses_child_a');
  for (let i = 0; i < 200 && p.curates().length < 1; i++) await new Promise(f => setTimeout(f, 25));
  await new Promise(f => setTimeout(f, 150));
  const cmds = p.allCalls().map(c => c.a.join(' '));
  assert.ok(cmds.includes('skills-sync'));
  assert.ok(cmds.includes('curate-bg --quiet'));
  assert.ok(cmds.includes('audit snapshot --due --bg'));
  assert.equal(cmds.filter(c => c === 'backlog sync --bg').length, 2, 'backlog sync started for both main and child');
  assert.equal(p.curates().length, 1);
  assert.equal(p.audits().length, 1);
  assert.equal(realpathSync(p.curates()[0].cwd), realpathSync(repo));
}));

test('opencode lookup failure: skips backlog sync, curate-bg and audit snapshot until a later lookup succeeds', async () => {
  let fail = true;
  await withMode('allow', async p => {
    await ctxOnce(p, 'ses_lfail');
    await new Promise(f => setTimeout(f, 200));
    assert.equal(p.allCalls().filter(c => ['backlog', 'curate-bg', 'audit'].includes(c.a[0])).length, 0);
    fail = false;
    await ctxOnce(p, 'ses_lfail');
    await curatesAfter(p, 1);
    const cmds = p.allCalls().map(c => c.a[0]);
    assert.ok(cmds.includes('backlog'));
    assert.ok(cmds.includes('curate-bg'));
    assert.ok(cmds.includes('audit'));
  }, async () => { if (fail) throw new Error('down'); return { location: { directory: repo } }; });
});

test('subagent start: injects subagent context and runs subagent-start guard (once per child on opencode)', async () => {
  // Claude Code SubagentStart commands in hooks.json
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  const subCmds = hooksJson.SubagentStart.flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]));
  assert.deepEqual(subCmds, ['context subagent --cli claude', 'guard run subagent-start --cli claude']);
  const b = t(), r = mkrepo('subboth');
  mkput(0)(b, 'rules/subboth/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nSUB RULE\n');
  mkput(0)(b, 'guards/global/sg/GUARD.md', '---\nid: sg\nbehaviour: sub\nfact: sub\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: subagent-start\neffect: inject\n---\nsub inject\n');
  mkput(0)(b, 'guards/global/sg/check.mjs', 'export default () => ({ fire: true });\n');
  const cCtx = spawnReal(b, r, ['context', 'subagent', '--cli', 'claude']);
  assert.equal(JSON.parse(cCtx.stdout).hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(JSON.parse(cCtx.stdout).hookSpecificOutput.additionalContext, /SUB RULE/);
  const cGuard = spawnReal(b, r, ['guard', 'run', 'subagent-start', '--cli', 'claude'], { hook_event_name: 'SubagentStart', session_id: 'ses-sub-1', cwd: r });
  assert.match(JSON.parse(cGuard.stdout).hookSpecificOutput.additionalContext, /sub inject/);

  // opencode child runs context subagent + subagent-start guard once
  await withMode('inject', async p => {
    const sys1 = await ctxCall(p, 'ses_child_a');
    assert.match(sys1.map(x => x.text).join('\n'), /g-inj: remember x/);
    const sys2 = await ctxCall(p, 'ses_child_a');
    assert.equal(sys2.some(x => x.text === 'g-inj: remember x'), false);
    assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
    assert.equal(subCalls(p).length, 1);
  });
});

test('opencode marked worker: uses child context and sends agent_id, with top_level_worker: true only when parentless', () => withMarker('1', () => withMode('inject', async p => {
  await ctxCall(p, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, 'ses_child_a');
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
  const sub = JSON.parse(subCalls(p)[0].input);
  assert.equal(sub.agent_id, REC_SID);
  assert.equal(sub.top_level_worker, true);
  const [topExec, childExec] = p.calls().filter(c => c.a[2] === 'before-tool').map(c => JSON.parse(c.input));
  assert.equal(topExec.agent_id, REC_SID);
  assert.equal(topExec.top_level_worker, true);
  assert.equal(childExec.agent_id, 'ses_child_a');
  assert.equal('top_level_worker' in childExec, false);
}, async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: REC_SID, agent: 'probe-cap' } : {}) }))));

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
    const p = await customPlugin(`
      const a = process.argv.slice(2);
      if (a[0] === 'git-guard') process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'git-guard: main stays on main' } }));
      if (a[0] === 'guard') process.stdout.write(JSON.stringify({ systemMessage: 'guard g-other: err', hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'g-other: blocked' } }));
    `);
    await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'git-guard: main stays on main');
    assert.equal(errs.filter(e => e.includes('g-other')).length, 0);
    const perm = { sessionID: REC_SID, action: 'shell', resources: ['git checkout x'], effect: 'allow' };
    await p.perms.evaluate(perm);
    assert.equal(perm.effect, 'allow');
  } finally { console.error = prev; }
});

test('before tool: git-guard or guard error produces no denial and allows other checks to decide', async () => {
  const modeFile = join(t(), 'mode');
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
  const p = await customPlugin(script);
  writeFileSync(modeFile, 'gg-err-allow');
  await p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } });
  writeFileSync(modeFile, 'gg-err-gblock');
  await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'guard-denied');
  writeFileSync(modeFile, 'g-err-ggdeny');
  await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'gg-denied');
});

test('before tool: git-guard or guard timeout produces no denial and allows other checks to decide', async () => {
  const prev = process.env.BANK_ADAPTER_TIMEOUT_MS;
  process.env.BANK_ADAPTER_TIMEOUT_MS = '250';
  try {
    const modeFile = join(t(), 'mode');
    const script = `
      import { readFileSync } from 'node:fs';
      const mode = readFileSync(${JSON.stringify(modeFile)}, 'utf8').trim(), a = process.argv.slice(2);
      if (a[0] === 'git-guard') {
        if (mode === 'gg-hang-allow' || mode === 'gg-hang-gblock') setInterval(() => {}, 1000);
        else process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'gg-denied' } }));
      }
      if (a[0] === 'guard') {
        if (mode === 'g-hang-ggdeny') setInterval(() => {}, 1000);
        else if (mode === 'gg-hang-gblock') process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'guard-denied' } }));
      }
    `;
    const p = await customPlugin(script);
    writeFileSync(modeFile, 'gg-hang-allow');
    await p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } });
    writeFileSync(modeFile, 'gg-hang-gblock');
    await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'guard-denied');
    writeFileSync(modeFile, 'g-hang-ggdeny');
    await assert.rejects(p.tools['execute.before']({ tool: 'shell', sessionID: REC_SID, input: { command: 'git checkout x' } }), e => e.message === 'gg-denied');
  } finally {
    if (prev === undefined) delete process.env.BANK_ADAPTER_TIMEOUT_MS; else process.env.BANK_ADAPTER_TIMEOUT_MS = prev;
  }
});

test('after-tool: non-array result.content skips guard and leaves result unchanged', () => withMode('inject', async p => {
  const e1 = await after(p, 'shell', { command: 'ls' }, { result: {} });
  const e2 = await after(p, 'shell', { command: 'ls' }, { result: { content: 'plain text' } });
  assert.equal(p.calls().length, 0);
  assert.deepEqual(e1.result, {});
  assert.deepEqual(e2.result, { content: 'plain text' });
}));

test('turn end context check: main session emits context-size warning or log nudge, held by opencode for later context calls', async () => {
  const keep = process.env.BANK_TURN_NUDGE_TURNS;
  process.env.BANK_TURN_NUDGE_TURNS = '1';
  try {
    const p = await stubEnv(), sid = `ses_bothchk${process.pid}${Date.now()}`;
    p.emit(ev('session.step.ended', sid, { tokens: { input: 120000, cache: { read: 70000 } } }));
    p.emit(ev('session.execution.succeeded', sid));
    for (const end = Date.now() + 15000; Date.now() < end;) {
      const s = await p.system(sid);
      if (s.includes('context-check: Context') && s.includes('user turns this session')) break;
      await new Promise(f => setTimeout(f, 25));
    }
    const out = await p.system(sid);
    assert.match(out, /context-check: Context 190k tokens/);
    assert.match(out, /1 user turns this session, no bank log written yet/);
  } finally {
    if (keep === undefined) delete process.env.BANK_TURN_NUDGE_TURNS; else process.env.BANK_TURN_NUDGE_TURNS = keep;
  }
});

const runReplyCheckTest = async (clearReply) => {
  const stepFile = join(t(), 'step');
  writeFileSync(stepFile, '1');
  const script = `
    import { readFileSync } from 'node:fs';
    if (process.argv[2] === 'context-check') {
      const step = readFileSync(${JSON.stringify(stepFile)}, 'utf8').trim();
      if (step === '1') process.stdout.write(JSON.stringify({ hookSpecificOutput: { additionalContext: 'WARN-ONE' } }));
      else if (step === '2') process.stdout.write(${JSON.stringify(clearReply)});
      else if (step === '3') process.stdout.write(JSON.stringify({ hookSpecificOutput: { additionalContext: 'WARN-THREE' } }));
    }
  `;
  const p = await customPlugin(script);
  const sys = async () => { const e = { sessionID: REC_SID, system: [] }; await p.hooks.context(e); return e.system.map(x => x.text).join('\n'); };
  const waitFor = async (pred) => { for (let i = 0; i < 200; i++) { if (pred(await sys())) return; await new Promise(f => setTimeout(f, 25)); } };
  p.emit(ev('session.execution.succeeded', REC_SID));
  await waitFor(s => s.includes('WARN-ONE'));
  assert.match(await sys(), /WARN-ONE/);
  writeFileSync(stepFile, '2');
  p.emit(ev('session.execution.succeeded', REC_SID));
  await waitFor(s => !s.includes('WARN-ONE'));
  assert.doesNotMatch(await sys(), /WARN-ONE/);
  writeFileSync(stepFile, '3');
  p.emit(ev('session.execution.succeeded', REC_SID));
  await waitFor(s => s.includes('WARN-THREE'));
  assert.match(await sys(), /WARN-THREE/);
};

test('opencode turn end: empty context-check reply clears prior warning and next turn checks again', () => runReplyCheckTest(''));

test('opencode turn end: invalid context-check reply clears prior warning and next turn checks again', () => runReplyCheckTest('not json {'));

test('compaction: Claude Code runs stub, context-check and pre-compact guard; opencode clears cached context and warning and starts stub', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.deepEqual(hooksJson.PreCompact.flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1])), ['log-stub', 'context-check', 'guard run pre-compact --cli claude']);
  const log = join(t(), 'cmp.log');
  const script = `
    import { appendFileSync, readFileSync } from 'node:fs';
    const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
    appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
    if (a[0] === 'context' && a[1] === 'works') process.stdout.write(readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length < 10 ? 'WORKS-1' : 'WORKS-2');
    if (a[0] === 'context-check') process.stdout.write(JSON.stringify({ hookSpecificOutput: { additionalContext: 'CTX-WARN' } }));
  `;
  const p = await customPlugin(script);
  const sys = async () => { const e = { sessionID: REC_SID, system: [] }; await p.hooks.context(e); return e.system.map(x => x.text).join('\n'); };
  p.emit(ev('session.execution.succeeded', REC_SID));
  for (let i = 0; i < 100 && !(await sys()).includes('CTX-WARN'); i++) await new Promise(f => setTimeout(f, 25));
  assert.match(await sys(), /CTX-WARN/);
  await p.hooks.compaction({ sessionID: REC_SID });
  for (let i = 0; i < 100 && !readFileSync(log, 'utf8').includes('log-stub'); i++) await new Promise(f => setTimeout(f, 25));
  const after = await sys();
  assert.doesNotMatch(after, /CTX-WARN/);
  assert.match(after, /WORKS-2/, 'cached context was cleared and re-fetched');
  assert.match(readFileSync(log, 'utf8'), /\["log-stub"\]/);
});

test('session end: Claude runs stub then sync --bg; opencode writes turn stubs and shutdown runs end stubs then sync --bg', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.equal(hooksJson.SessionEnd.length, 1);
  assert.match(hooksJson.SessionEnd[0].hooks[0].command, /log-stub;\s*node .* sync --bg/);
  process.env.STUB_LOG_STUB = 'slow';
  try {
    await withMode('allow', async p => {
      p.emit(ev('session.execution.succeeded', REC_SID));
      for (let i = 0; i < 100 && !p.allCalls().some(c => c.a[0] === 'log-stub-done'); i++) await new Promise(f => setTimeout(f, 25));
      p.emit(fx('event.location.shutdown'));
      for (let i = 0; i < 100 && !p.allCalls().some(c => c.a[0] === 'sync'); i++) await new Promise(f => setTimeout(f, 25));
      const all = p.allCalls();
      const endStubs = all.filter(c => c.a[0] === 'log-stub' && JSON.parse(c.input).hook_event_name === 'opencode SessionEnd');
      assert.equal(endStubs.length, 1);
      assert.ok(all.some(c => c.a[0] === 'sync' && c.a[1] === '--bg'));
    });
  } finally { delete process.env.STUB_LOG_STUB; }
});

test('invariant: failed opencode awaited calls return no reply and never deny the host action', async () => {
  const p = await customPlugin('process.exit(2);\n', async ({ sessionID } = {}) => ({ location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: 'ses_parent' } : {}) }));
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
  await new Promise(f => setTimeout(f, 150));
  const ctxAfter = { sessionID: REC_SID, system: [] };
  await p.hooks.context(ctxAfter);
  assert.deepEqual(ctxAfter.system, []);
});

test('invariant: opencode child sessions write no session stubs and start no background curate', async () => {
  const p = await stubEnv(), SENTINEL = 'ses_main_sentinel';
  await p.system(SENTINEL);
  p.children.add('ses_child_inv');
  await p.system('ses_child_inv');
  p.emit(ev('session.execution.succeeded', 'ses_child_inv'));
  await p.hooks.compaction({ sessionID: 'ses_child_inv' });
  await withMarker('1', async () => {
    await p.system(REC_SID);
    p.emit(ev('session.execution.succeeded', REC_SID));
    await p.hooks.compaction({ sessionID: REC_SID });
  });
  p.emit(ev('session.execution.succeeded', SENTINEL));
  const got = await p.stubs(1);
  await new Promise(f => setTimeout(f, 300));
  const all = await p.stubs(1);
  assert.ok(got.some(s => s.includes(`session: ${SENTINEL}`)));
  assert.equal(all.some(s => s.includes('ses_child_inv') || s.includes(REC_SID)), false);
  await withMode('allow', async m => {
    await ctxOnce(m, 'ses_child_a');
    await withMarker('1', () => ctxOnce(m, REC_SID));
    await ctxOnce(m, 'ses_main_sent2');
    const curates = await curatesAfter(m, 1);
    assert.equal(curates.length, 1);
  });
});

test('bank guard run: reply lost after stdout on adapter error delivers no effect and does not repeat claimed notice', () => {
  const b = mkbank(), td = t(), home = t(), rDir = mkrepo('p');
  putBank(b, 'guards/global/inj/GUARD.md', `---\nid: inj\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: after-tool\neffect: inject\n---\ninjected note\n`);
  putBank(b, 'guards/global/inj/check.mjs', 'export default () => true;\n');
  putBank(b, 'guards/global/bad/GUARD.md', `---\nid: bad\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: after-tool\neffect: inject\n---\nmsg\n`);
  putBank(b, 'guards/global/bad/check.mjs', 'export default () => { throw new Error("boom"); };\n');
  const pluginUrl = new URL('./bank.js', import.meta.url).href;
  const script = `
    import plugin from ${JSON.stringify(pluginUrl)};
    const tools = {};
    await plugin.setup({
      location: { directory: ${JSON.stringify(rDir)} },
      session: { hook: () => {}, get: async () => ({ location: { directory: ${JSON.stringify(rDir)} } }) },
      tool: { hook: (n, f) => { tools[n] = f; } },
      permission: { hook: () => {} },
      event: { subscribe: async function* () {} },
    });
    const frozen = Object.freeze([{ type: 'text', text: 'out' }]);
    const e1 = { tool: 'shell', sessionID: 'ses_lost1', input: { command: 'ls' }, status: 'completed', result: { content: frozen } };
    await tools['execute.after'](e1);
    const e2 = { tool: 'shell', sessionID: 'ses_lost1', input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] } };
    await tools['execute.after'](e2);
    console.log(JSON.stringify({ firstLen: e1.result.content.length, second: e2.result.content }));
  `;
  const r = spawnSync('node', ['--input-type=module', '-e', script], { env: { ...process.env, HOME: home, BANK_OPENCODE_DB: join(home, 'none.db'), MEMORY_BANK: b, TMPDIR: td }, cwd: rDir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.firstLen, 1);
  assert.equal(out.second.length, 2);
  assert.match(out.second[1].text, /injected note/);
  const notices = r.stderr.split('\n').filter(l => l.startsWith('bank: guard: guard '));
  assert.equal(notices.length, 1, r.stderr);
});

test('role map: ORCA_TERMINAL_HANDLE splits lead from worker role and fails open on miss', async () => {
  const b = mkbank(), rDir = mkrepo('oc-role'), br = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: rDir, encoding: 'utf8' }).trim();
  putBank(b, 'rules/global/g.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC GLOBAL RULE\n');
  putBank(b, 'rules/oc-role/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nOC PROJ RULE\n');
  putBank(b, 'work/oc-role/backlog/it.md', '# OC ITEM\nIntent: ship\n');
  putBank(b, 'work/oc-role/backlog/it.claim', `${br}\n`);
  putBank(b, 'guards/global/inj/GUARD.md', `---\nid: inj\nbehaviour: b\nfact: f\nsource: user order\ncreated: ${today()}\nevent: subagent-start\neffect: inject\n---\nrole guard\n`);
  putBank(b, 'guards/global/inj/check.mjs', 'export default e => ({ fire: !!e.agent_id, detail: String(e.agent_type || "") + ":" + String(!!e.top_level_worker) });\n');
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_lead', '--role', 'lead']).status, 0);
  assert.equal(spawnReal(b, rDir, ['role-register', '--terminal', 'term_oc_rev', '--role', 'reviewer']).status, 0);

  const pluginUrl = new URL('./bank.js', import.meta.url).href;
  const runCase = (handle, sid, extraEnv = {}) => {
    const script = `
      import plugin from ${JSON.stringify(pluginUrl)};
      const hooks = {}, tools = {}, evs = [];
      await plugin.setup({
        location: { directory: ${JSON.stringify(rDir)} },
        session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: ${JSON.stringify(rDir)} } }) },
        tool: { hook: (n, f) => { tools[n] = f; } },
        permission: { hook: () => {} },
        event: { subscribe: async function* () {} },
      });
      const e = { sessionID: ${JSON.stringify(sid)}, system: [] };
      await hooks.context(e);
      await tools['execute.before']({ tool: 'shell', sessionID: ${JSON.stringify(sid)}, input: { command: 'ls' } });
      console.log(JSON.stringify({ system: e.system.map(x => x.text).join('\\n') }));
    `;
    const r = spawnSync('node', ['--input-type=module', '-e', script], {
      env: { ...process.env, MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: handle, ...extraEnv },
      cwd: rDir,
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    return { ...JSON.parse(r.stdout), stderr: r.stderr };
  };

  // Lead gets full main context even when BANK_DISPATCH=1 is set.
  const lead = runCase('term_oc_lead', 'ses_oc_lead1', { BANK_DISPATCH: '1' });
  assert.match(lead.system, /# Bank glossary/);
  assert.match(lead.system, /# Memory bank protocol/);
  assert.match(lead.system, /OC ITEM/);
  assert.doesNotMatch(lead.system, /role guard/);

  // Worker role gets subagent rules + subagent-start guard (with role & top_level_worker) and no main parts.
  const worker = runCase('term_oc_rev', 'ses_oc_rev1');
  assert.doesNotMatch(worker.system, /# Bank glossary|# Memory bank protocol|OC ITEM/);
  assert.match(worker.system, /OC GLOBAL RULE/);
  assert.match(worker.system, /OC PROJ RULE/);
  assert.match(worker.system, /inj: role guard\nreviewer:true/);

  // Missing handle on a dispatched launch (ORCA_AGENT_LAUNCH set) polls BANK_ROLE_MAP_WAIT_MS, logs miss, and fails open to full main context.
  const miss = runCase('term_oc_miss', 'ses_oc_miss1', { ORCA_AGENT_LAUNCH: 'launch-1', BANK_ROLE_MAP_WAIT_MS: '60', BANK_ROLE_MAP_POLL_MS: '15' });
  assert.match(miss.system, /# Bank glossary/);
  assert.match(miss.system, /OC ITEM/);
  assert.doesNotMatch(miss.system, /role guard/);
  assert.match(readFileSync(join(b, '.cache/role-map-misses.jsonl'), 'utf8'), /term_oc_miss/);
});
