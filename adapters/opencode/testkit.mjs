import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmp, mkput, mkrepo } from '../../bin/testkit.mjs';

export const t = () => tmp('bank-oc-');
// setup() spawns `log-sweep --bg`, which reads ~/.claude/projects: point HOME at an empty dir so no test sweeps the real machine's sessions.
process.env.HOME = t();
process.env.BANK_OPENCODE_DB = join(t(), 'none.db'); // the sweep's opencode source: never the machine's own store
// log-stub runs `opencode session export <sid>` for the made-up session ids below; the real binary waits out the 10 s export timeout. A fake that fails at once gives the same null records (export format: bin/source/opencode.test.mjs).
const fakeBin = t();
writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
// Events recorded from a real opencode run with BANK_DUMP_EVENTS (adapters/opencode/fixtures/<kind>.json: { kind, data }).
export const fx = kind => JSON.parse(readFileSync(new URL(`./fixtures/${kind}.json`, import.meta.url), 'utf8')).data;
export const REC_SID = fx('hook.context').sessionID;
// Not recorded: session.deleted, hooks.compaction (the recorded `opencode run` emitted no session.deleted; compaction needs a long session).
// ev() builds one event from the recorded envelope of its type (session.step.ended and session.execution.succeeded are recorded; `tokens` sits in data) with a swapped session and data; an unrecorded type reuses the execution.started envelope (backlog re-record-opencode-and-pi-compaction-and-step-end-adapter-fi).
export const ev = (type, sessionID, data = {}) => {
  const rec = existsSync(new URL(`./fixtures/event.${type}.json`, import.meta.url)) ? fx(`event.${type}`) : fx('event.session.execution.started');
  return { ...rec, type, data: { ...rec.data, sessionID, ...data } };
};
export const bank = t();
const kput = mkput(0);
export const put = (rel, s) => kput(bank, rel, s);
const lesson = (paths, body) => `---\npaths: ${paths}\nsource: x\ncreated: 2026-01-01\n---\n${body}\n`;
put('rules/global/g.md', 'GLOBAL RULE\n');
put('rules/global/go.md', lesson('["**/*.go"]', 'GO LESSON'));
put('rules/p4/l.md', lesson('[src/**]', 'SRC LESSON'));
put('work/p4/backlog/p4-item.md', '# STATE P4\n');
put('knowledge/p4/n.md', '---\nsource: a:1\ncreated: 2026-01-01\nsummary: NOTE SUMMARY\n---\nx\n');
put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill description\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n');
process.env.MEMORY_BANK = bank;
export const repo = mkrepo('p4');

// Fake opencode v2 ctx: records hooks; `get` returns the session dir unless told to fail.
export async function load(opt = { getFails: false }) {
  const { default: plugin } = await import('./bank.js');
  const hooks = {};
  const hook = (n, f) => { hooks[n] = f; }, toolHooks = [], tools = {}, perms = {};
  await plugin.setup({ location: { directory: repo }, session: { hook, get: async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: repo } }; } }, tool: { hook: (n, f) => { toolHooks.push(n); tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: async function* () {} } });
  const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
  return { hooks, toolHooks, tools, perms, system, opt };
}

// Stub tests: own bank + repo per test; fake ctx with a pushable event stream.
export async function stubEnv() {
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
const STUB = `import { appendFileSync, readFileSync } from 'node:fs';
const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
appendFileSync(process.env.STUB_LOG, JSON.stringify({ a, input }) + '\\n'); // every call, so context calls are visible too
if (a[0] === 'curate-bg' || a[0] === 'audit') appendFileSync(process.env.STUB_LOG + '.curate', JSON.stringify({ a, cwd: process.cwd() }) + '\\n');
// STUB_LOG_STUB: 'slow' logs a log-stub-done entry after 300 ms (the real log-stub runs opencode session export); 'hang' outlives the test's 5 s wait for sync, so only the adapter budget lets sync run.
if (a[0] === 'log-stub' && process.env.STUB_LOG_STUB === 'slow') await new Promise(f => setTimeout(f, 300)).then(() => appendFileSync(process.env.STUB_LOG, JSON.stringify({ a: ['log-stub-done'], input }) + '\\n'));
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
export async function stubPlugin(get) {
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
export async function withMode(mode, fn, get) {
  const prev = { m: process.env.STUB_MODE, l: process.env.STUB_LOG };
  process.env.STUB_MODE = mode; process.env.STUB_LOG = join(t(), 'log');
  try { return await fn(await stubPlugin(get)); }
  finally { for (const [k, v] of [['STUB_MODE', prev.m], ['STUB_LOG', prev.l]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}
export const exec = (p, tool, input, sid = REC_SID) => p.tools['execute.before']({ tool, sessionID: sid, input });
export const evalPerm = async (p, action, resource, sid = REC_SID) => { const e = { sessionID: sid, action, resources: [resource], effect: 'allow' }; await p.perms.evaluate(e); return e; };
export const ctxCall = async (p, sid) => { const e = { sessionID: sid, system: [] }; await p.hooks.context(e); return e.system; };
export const ctxCalls = p => p.allCalls().filter(c => c.a[0] === 'context' || c.a[0] === 'skills-sync').map(c => c.a);
