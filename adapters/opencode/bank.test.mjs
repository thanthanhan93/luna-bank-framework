import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, mkrepo } from '../../bin/testkit.mjs';

const t = () => tmp('bank-oc-');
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
  const hook = (n, f) => { hooks[n] = f; }, toolHooks = [];
  const prevHome = process.env.HOME; process.env.HOME = t(); // setup's log-sweep child must not scan real transcripts
  try { await plugin.setup({ location: { directory: repo }, session: { hook, get: async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: repo } }; } }, tool: { hook: n => toolHooks.push(n) }, event: { subscribe: async function* () {} } }); } finally { process.env.HOME = prevHome; }
  const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
  return { hooks, toolHooks, system, opt };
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

const count = (s, sub) => s.split(sub).length - 1;

test('system prompt: protocol heading once, before the rules part; again once after compaction; cached between', async () => {
  process.env.MEMORY_BANK = bank;
  const p = await load(), H = '# Memory bank protocol';
  const out = await p.system('sp1');
  assert.equal(count(out, H), 1); assert.ok(out.indexOf(H) < out.indexOf('GLOBAL RULE')); assert.ok(out.indexOf(H) < out.indexOf('# Bank rules & work'));
  assert.equal(count(await p.system('sp1'), H), 1); // cached text pushed once per call, not accumulated
  await p.hooks.compaction({ sessionID: 'sp1' });
  const again = await p.system('sp1');
  assert.equal(count(again, H), 1); assert.ok(again.indexOf(H) < again.indexOf('GLOBAL RULE'));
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

test('no read hook: plugin registers no tool hooks, so reading a file triggers no context call', async () => {
  const p = await load();
  assert.deepEqual(Object.keys(p.hooks).sort(), ['compaction', 'context']);
  assert.equal(p.toolHooks.length, 0);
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
// HOME: setup spawns `log-sweep --bg`, which inherits process.env at spawn time; default is an empty tmp HOME so it never scans real transcripts. `seed(home, r)` runs before setup.
async function stubEnv(seed = () => {}) {
  const b = t(), r = mkrepo('px'), home = t();
  seed(home, r);
  process.env.MEMORY_BANK = b;
  const { default: plugin } = await import('./bank.js');
  const hooks = {}, q = [], children = new Set(); let wake;
  const events = { async *[Symbol.asyncIterator]() { for (;;) { while (q.length) yield q.shift(); await new Promise(f => (wake = f)); } } };
  const ctx = { location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async ({ sessionID } = {}) => ({ location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, event: { subscribe: () => events } };
  const start = async () => { const prev = process.env.HOME; process.env.HOME = home; try { await plugin.setup(ctx); } finally { process.env.HOME = prev; } };
  await start();
  const emit = e => { q.push(e); wake?.(); };
  const stubs = async (n = 1) => { for (let i = 0; i < 400; i++) { const d = join(b, 'work/px/log'); const f = existsSync(d) ? readdirSync(d).filter(x => x.includes('-stub-')) : []; if (f.length >= n) return f.map(x => readFileSync(join(d, x), 'utf8')); await new Promise(f => setTimeout(f, 50)); } return []; };
  const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
  return { hooks, emit, stubs, r, children, system, start };
}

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
  p1.emit({ type: 'session.step.started', properties: { sessionID: 'ses_other0001' } }); // ignored
  p1.emit({ type: 'session.execution.succeeded', properties: { sessionID: 'ses_end123456' } });
  const all = await p1.stubs();
  assert.equal(all.length, 1); assert.match(all[0], /session: ses_end123456/); assert.ok(all[0].includes('session.execution.succeeded'));

  const p2 = await stubEnv();
  p2.emit({ type: 'session.deleted', properties: { sessionID: 'ses_del123456' } });
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p2.stubs(0)).length, 0);
});

test('child session: end events and compaction leave no stub', async () => {
  const p = await stubEnv();
  p.children.add('ses_child1');
  p.emit({ type: 'session.execution.succeeded', properties: { sessionID: 'ses_child1' } });
  await p.hooks.compaction({ sessionID: 'ses_child1' });
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p.stubs(0)).length, 0);
});

test('context-guard: checked at turn end from the last step tokens; >= 150k warns in later context calls, cleared by compaction', async () => {
  const p = await stubEnv();
  // below threshold: nothing
  p.emit({ type: 'session.step.ended', data: { sessionID: 'ses_main1', tokens: { input: 40000, cache: { read: 10000 } } } });
  p.emit({ type: 'session.execution.succeeded', data: { sessionID: 'ses_main1' } });
  await new Promise(f => setTimeout(f, 200));
  assert.doesNotMatch(await p.system('ses_main1'), /context-guard/);
  // at or above threshold: next context call contains context-guard
  p.emit({ type: 'session.step.ended', data: { sessionID: 'ses_main1', tokens: { input: 100000, cache: { read: 60000 } } } });
  assert.doesNotMatch(await p.system('ses_main1'), /context-guard/); // not per step
  p.emit({ type: 'session.execution.succeeded', data: { sessionID: 'ses_main1' } });
  // the guard runs a bank subprocess (node startup): deadline poll, not a fixed count, so CPU load cannot make it give up early
  for (const end = Date.now() + 15000; Date.now() < end;) {
    if ((await p.system('ses_main1')).includes('context-guard')) break;
    await new Promise(f => setTimeout(f, 25));
  }
  assert.match(await p.system('ses_main1'), /context-guard/);
  // after compaction: gone
  await p.hooks.compaction({ sessionID: 'ses_main1' });
  assert.doesNotMatch(await p.system('ses_main1'), /context-guard/);
});

test('plugin setup spawns log-sweep --bg once, never awaits it', async () => {
  const sid = 'bbbb2222-0000-4000-8000-000000000002';
  const seed = (home, r) => {
    const dir = join(home, '.claude', 'projects', 'p'); mkdirSync(dir, { recursive: true });
    const ts = ms => new Date(Date.now() - ms).toISOString(), H = 3600 * 1000;
    const rec = (type, ms, message) => JSON.stringify({ type, timestamp: ts(ms), sessionId: sid, cwd: r, message });
    const f = join(dir, `${sid}.jsonl`);
    writeFileSync(f, [rec('user', 3 * H + 60000, { role: 'user', content: 'please fix the thing' }), rec('assistant', 3 * H, { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'done' }] })].join('\n') + '\n');
    const at = new Date(Date.now() - 2 * H); utimesSync(f, at, at);
  };
  const p = await stubEnv(seed);
  const [s] = await p.stubs();
  assert.ok(s, 'no stub from setup log-sweep');
  assert.match(s, /bbbb2222/);
  await p.start(); await new Promise(f => setTimeout(f, 500)); // second plugin instance may sweep again: still one stub
  assert.equal((await p.stubs()).length, 1);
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
