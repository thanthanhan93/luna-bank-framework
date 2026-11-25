// Shared test harness for adapters/opencode/*.test.mjs.
// Imports no bin/ modules (structure[boundary]) and embeds no config default literals (structure[adapter-defaults]).
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

// Events recorded from a real opencode run with BANK_DUMP_EVENTS (adapters/opencode/fixtures/<kind>.json: { kind, data }).
const fxCache = new Map();
export const fx = kind => {
  let v = fxCache.get(kind);
  if (!v) {
    v = JSON.parse(readFileSync(new URL(`./fixtures/${kind}.json`, import.meta.url), 'utf8')).data;
    fxCache.set(kind, v);
  }
  return structuredClone(v);
};

export const REC_SID = fx('hook.context').sessionID;

// ev() builds one event from the recorded envelope of its type with a swapped session and data; an unrecorded type reuses the execution.started envelope.
export const ev = (type, sessionID, data = {}) => {
  const rec = existsSync(new URL(`./fixtures/event.${type}.json`, import.meta.url)) ? fx(`event.${type}`) : fx('event.session.execution.started');
  return { ...rec, type, data: { ...rec.data, sessionID, ...data } };
};

export const MAIN_SET = ['context glossary', 'context index', 'context protocol', 'context rules --global', 'context skills', 'context works', 'skills-sync'];
export const ERR = { result: { content: [{ type: 'text', text: 'out' }], metadata: { exit: 1 } } };

export async function withEnv(patch, fn) {
  const prev = {};
  for (const k of Object.keys(patch)) {
    prev[k] = process.env[k];
    if (patch[k] === undefined) delete process.env[k];
    else process.env[k] = patch[k];
  }
  try { return await fn(); }
  finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

export const withMarker = (value, fn) => withEnv({ BANK_DISPATCH: value }, fn);

export async function pollUntil(pred, { timeoutMs = Math.max(Number(process.env.BANK_ADAPTER_TIMEOUT_MS || 60000), 15000), intervalMs = 15 } = {}) {
  for (const end = Date.now() + timeoutMs; Date.now() < end;) {
    const v = await pred();
    if (v) return v;
    await new Promise(f => setTimeout(f, intervalMs));
  }
  return await pred();
}

export const exec = (p, tool, input, sid = REC_SID) => p.tools['execute.before']({ tool, sessionID: sid, input });
export const evalPerm = async (p, action, resource, sid = REC_SID) => { const e = { sessionID: sid, action, resources: [resource], effect: 'allow' }; await p.perms.evaluate(e); return e; };
export const prompt = (p, text, sid = REC_SID) => { assert.equal(typeof p.hooks.prompt, 'function'); const e = { sessionID: sid, messageID: 'm1', prompt: { text }, metadata: {}, delivery: 'immediate' }; return p.hooks.prompt(e).then(() => e); };
export const after = (p, tool, input, extra = {}, sid = REC_SID) => { assert.equal(typeof p.tools['execute.after'], 'function'); const e = { tool, sessionID: sid, input, status: 'completed', result: { content: [{ type: 'text', text: 'out' }] }, ...extra }; return p.tools['execute.after'](e).then(() => e); };
export const ctxCall = async (p, sid) => { const e = { sessionID: sid, system: [] }; await p.hooks.context(e); return e.system; };
export const ctxCalls = p => p.allCalls().filter(c => c.a[0] === 'context' || c.a[0] === 'skills-sync').map(c => c.a);
export const subCalls = p => p.calls().filter(c => c.a[2] === 'subagent-start');
export const ctxOnce = (p, sid) => p.hooks.context({ sessionID: sid, system: [] });

export const curatesAfter = async (p, n) => {
  await pollUntil(() => p.curates().length >= n && p.audits().length >= n);
  return p.curates();
};

export const shutdownCalls = async p => {
  p.emit(ev('session.execution.succeeded', REC_SID));
  p.emit(fx('event.location.shutdown'));
  await pollUntil(() => p.allCalls().some(c => c.a[0] === 'sync'));
  return p.allCalls().map(c => c.a[0]);
};

// The stub replies are the canonical Claude Code hook JSON that bin/feature/guard-reply.test.mjs pins.
const REAL_BANK_URL = new URL('../../bin/bank.mjs', import.meta.url).href;
const STUB = `import { appendFileSync, readFileSync } from 'node:fs';
if (process.env.STUB_REAL) {
  const a = process.argv.slice(2), allow = process.env.STUB_REAL.split(',');
  if (allow.includes(a[0]) || allow.includes(a[0] + ':' + a[1]) || allow.includes(a[0] + ':' + a[1] + ':' + a[2])) await import(${JSON.stringify(REAL_BANK_URL)});
} else if (process.env.STUB_CUSTOM) {
  await import(process.env.STUB_CUSTOM);
} else {
  const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
  if (process.env.STUB_LOG) appendFileSync(process.env.STUB_LOG, JSON.stringify({ a, input }) + '\\n');
  if (process.env.STUB_LOG && (a[0] === 'curate-bg' || a[0] === 'audit')) appendFileSync(process.env.STUB_LOG + '.curate', JSON.stringify({ a, cwd: process.cwd() }) + '\\n');
  const slowMs = Number(process.env.STUB_SLOW_MS);
  if (a[0] === 'log-stub' && process.env.STUB_LOG_STUB === 'slow') await new Promise(f => setTimeout(f, slowMs || 150)).then(() => appendFileSync(process.env.STUB_LOG, JSON.stringify({ a: ['log-stub-done'], input }) + '\\n'));
  if (a[0] === 'skills-sync' && process.env.STUB_SKILLS_SYNC === 'slow') await new Promise(f => setTimeout(f, slowMs || 200)).then(() => appendFileSync(process.env.STUB_LOG, JSON.stringify({ a: ['skills-sync-done'], input }) + '\\n'));
  if (a[0] === 'log-stub' && process.env.STUB_LOG_STUB === 'hang') setTimeout(() => {}, 60000);
  if (a[0] === 'guard') {
    let m = process.env.STUB_MODE;
    if (m === 'by-sid') { try { m = JSON.parse(input).session_id.split('__')[1]; } catch {} }
    const h = { hookEventName: 'PreToolUse' };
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
}
`;

export function createHarness({ tmp, mkrepo, mkput, spawnBank, withDefaultBank = false }) {
  const t = () => tmp('bank-oc-');
  // setup() spawns `log-sweep --bg`, which reads ~/.claude/projects: point HOME at an empty dir so no test sweeps the real machine's sessions.
  process.env.HOME = t();
  process.env.BANK_OPENCODE_DB = join(t(), 'none.db'); // the sweep's opencode source: never the machine's own store
  // log-stub runs `opencode session export <sid>` for the made-up session ids below; the real binary waits out the 10 s export timeout. A fake that fails at once gives the same null records (export format: bin/source/opencode.test.mjs).
  const fakeBin = t();
  writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  process.env.PATH = `${fakeBin}:${process.env.PATH}`;

  const bank = t();
  const kput = mkput(0);
  const put = (rel, s) => kput(bank, rel, s);
  const lesson = (paths, body) => `---\npaths: ${paths}\nsource: x\ncreated: 2026-01-01\n---\n${body}\n`;
  const repo = mkrepo('p4');
  if (withDefaultBank) {
    put('rules/global/g.md', 'GLOBAL RULE\n');
    put('rules/global/go.md', lesson('["**/*.go"]', 'GO LESSON'));
    put('rules/p4/l.md', lesson('[src/**]', 'SRC LESSON'));
    put('work/p4/backlog/p4-item.md', '# STATE P4\n');
    put('knowledge/p4/n.md', '---\nsource: a:1\ncreated: 2026-01-01\nsummary: NOTE SUMMARY\n---\nx\n');
    put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill description\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n');
    put('work/p4/backlog/p4-item.claim', `${execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()}\n`);
  }
  process.env.MEMORY_BANK = bank;

  // Fake opencode v2 ctx: records hooks; `get` returns the session dir unless told to fail.
  async function load(opt = { getFails: false }) {
    const { default: plugin } = await import('./bank.js');
    const hooks = {};
    const hook = (n, f) => { hooks[n] = f; }, toolHooks = [], tools = {}, perms = {};
    await plugin.setup({ location: { directory: repo }, session: { hook, get: async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: repo } }; } }, tool: { hook: (n, f) => { toolHooks.push(n); tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: async function* () {} } });
    const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
    return { hooks, toolHooks, tools, perms, system, opt };
  }

  // Cached read-only repo for stubEnv() callers that never mutate git state.
  let pxRepo = null;
  const getPxRepo = () => (pxRepo ??= mkrepo('px'));

  const makeStubEnvHelpers = (b, r, hooks, children, subs) => {
    const emit = e => { for (const sub of subs) { sub.q.push(e); sub.wake?.(); } };
    const stubDir = join(b, 'work/px/log');
    const stubFiles = () => existsSync(stubDir) ? readdirSync(stubDir).filter(x => !x.startsWith('.') && x.endsWith('.md') && x.includes('-stub-')) : [];
    const stubs = async (n = 1) => {
      if (n === 0) return stubFiles().map(x => readFileSync(join(stubDir, x), 'utf8'));
      const files = await pollUntil(() => { const f = stubFiles(); return f.length >= n ? f : null; });
      return (files || []).map(x => readFileSync(join(stubDir, x), 'utf8'));
    };
    const stubStat = () => {
      const f = stubFiles();
      return f.length ? { count: f.length, ino: statSync(join(stubDir, f[0])).ino } : { count: 0, ino: 0 };
    };
    const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
    return { hooks, emit, stubs, stubStat, r, children, system };
  };

  // Stub tests: own bank + cached repo copy per test; fake ctx with a pushable event stream.
  async function stubEnv() {
    const b = t(), r = getPxRepo();
    process.env.MEMORY_BANK = b;
    const { default: plugin } = await import('./bank.js');
    const hooks = {}, children = new Set(), subs = [];
    const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
    await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
    return makeStubEnvHelpers(b, r, hooks, children, subs);
  }

  // Scoped stubEnv backed by the stub bank.mjs with STUB_REAL delegating only the named commands to real bin/bank.mjs.
  async function withStubEnv(real, fn) {
    const b = t(), r = getPxRepo();
    return withEnv({ MEMORY_BANK: b, TMPDIR: t(), STUB_REAL: real, STUB_CUSTOM: undefined, STUB_LOG: undefined }, async () => {
      const { plugin } = await getStubPlugin();
      const hooks = {}, children = new Set(), subs = [];
      const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
      await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
      return fn(makeStubEnvHelpers(b, r, hooks, children, subs));
    });
  }

  // Shared stubEnv: reuses one stubPlugin setup() across tests with a fresh bank + TMPDIR per call.
  let sharedStubEnvInst = null;
  async function withSharedStubEnv(real, fn) {
    const b = t(), r = getPxRepo();
    return withEnv({ MEMORY_BANK: b, TMPDIR: t(), STUB_REAL: real, STUB_CUSTOM: undefined, STUB_LOG: undefined }, async () => {
      if (!sharedStubEnvInst) {
        const { plugin } = await getStubPlugin();
        const hooks = {}, children = new Set(), subs = [];
        const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
        await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
        sharedStubEnvInst = { hooks, children, subs };
      }
      sharedStubEnvInst.children.clear();
      return fn(makeStubEnvHelpers(b, r, sharedStubEnvInst.hooks, sharedStubEnvInst.children, sharedStubEnvInst.subs));
    });
  }

  // Real adapter backed by stub bin/bank.mjs that delegates only `real` commands (comma list of `cmd` or `cmd:sub`) to real bin/bank.mjs.
  async function withReal(real, fn, opt = {}) {
    const dir = opt.dir ?? repo;
    return withEnv({ STUB_REAL: real, STUB_CUSTOM: undefined, STUB_LOG: undefined, ...opt.env }, async () => {
      const { plugin } = await getStubPlugin();
      const hooks = {}, toolHooks = [], tools = {}, perms = {};
      const get = opt.get ?? (async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: dir } }; });
      await plugin.setup({ location: { directory: dir }, session: { hook: (n, f) => { hooks[n] = f; }, get }, tool: { hook: (n, f) => { toolHooks.push(n); tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: async function* () {} } });
      const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
      return fn({ hooks, toolHooks, tools, perms, system, opt });
    });
  }

  // Copy of the adapter next to a stub bin/bank.mjs, cached once per test process (each setup() creates fresh per-world state).
  let cachedStubPromise = null;
  const getStubPlugin = () => {
    if (!cachedStubPromise) {
      cachedStubPromise = (async () => {
        const root = t();
        mkdirSync(join(root, 'adapters/opencode'), { recursive: true });
        mkdirSync(join(root, 'bin'), { recursive: true });
        mkdirSync(join(root, 'config'), { recursive: true });
        copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
        copyFileSync(new URL('../../config/defaults.json', import.meta.url), join(root, 'config/defaults.json'));
        writeFileSync(join(root, 'bin/bank.mjs'), STUB);
        const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
        return { plugin, root };
      })();
    }
    return cachedStubPromise;
  };

  async function stubPlugin(get, { dynamicLog = false } = {}) {
    const { plugin } = await getStubPlugin();
    const fixedLog = process.env.STUB_LOG, tools = {}, perms = {}, hooks = {}, told = [], subs = [];
    const logPath = () => (dynamicLog ? process.env.STUB_LOG : fixedLog);
    // One queue per subscribe() call, like the real bus: every subscriber sees every event.
    const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
    await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, synthetic: async m => { told.push(m); return {}; }, get: get ?? (async ({ sessionID } = {}) => ({ location: { directory: repo }, ...(String(sessionID).startsWith('ses_child') ? { parentID: 'ses_parent', ...(sessionID === 'ses_child_noagent' ? {} : { agent: 'probe-cap' }) } : {}) })) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe } });
    const emit = e => { for (const sub of subs) { sub.q.push(e); sub.wake?.(); } };
    const allCalls = () => { const l = logPath(); return l && existsSync(l) ? readFileSync(l, 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x)) : []; };
    const calls = () => allCalls().filter(c => c.a[0] === 'guard');
    const bgAll = () => { const l = logPath(); return l && existsSync(l + '.curate') ? readFileSync(l + '.curate', 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x)) : []; };
    const curates = () => bgAll().filter(x => x.a[0] === 'curate-bg'), audits = () => bgAll().filter(x => x.a[0] === 'audit');
    return { tools, perms, hooks, calls, allCalls, curates, audits, emit, told };
  }

  async function withMode(mode, fn, get) {
    return withEnv({ STUB_MODE: mode, STUB_LOG: join(t(), 'log'), STUB_CUSTOM: undefined, STUB_REAL: undefined }, async () => fn(await stubPlugin(get)));
  }

  // Reuses one stubPlugin() per file (one setup() / log-sweep spawn) with a fresh STUB_LOG per call.
  // Callers must not emit stream events and must use distinct session IDs when leaving verdicts or subagent state.
  let sharedPluginPromise = null;
  async function withSharedMode(mode, fn) {
    return withEnv({ STUB_MODE: mode, STUB_LOG: join(t(), 'log'), STUB_CUSTOM: undefined, STUB_REAL: undefined }, async () => {
      const p = await (sharedPluginPromise ??= stubPlugin(undefined, { dynamicLog: true }));
      p.told.length = 0;
      return fn(p);
    });
  }

  async function withCustom(bankScript, fn, get) {
    const customPath = join(t(), 'custom-bank.mjs');
    writeFileSync(customPath, bankScript);
    return withEnv({ STUB_CUSTOM: pathToFileURL(customPath).href, STUB_LOG: undefined, STUB_REAL: undefined }, async () => {
      const { plugin, root } = await getStubPlugin();
      const hooks = {}, tools = {}, perms = {}, subs = [];
      const subscribe = () => { const sub = { q: [], wake: null }; subs.push(sub); return { async *[Symbol.asyncIterator]() { for (;;) { while (sub.q.length) yield sub.q.shift(); await new Promise(f => (sub.wake = f)); } } }; };
      await plugin.setup({ location: { directory: repo }, session: { hook: (n, f) => { hooks[n] = f; }, get: get ?? (async () => ({ location: { directory: repo } })) }, tool: { hook: (n, f) => { tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe } });
      const emit = e => { for (const sub of subs) { sub.q.push(e); sub.wake?.(); } };
      return fn({ hooks, tools, perms, emit, root });
    });
  }

  const recordedGet = async () => ({ ...fx('session.get'), location: { directory: repo } });
  const spawnReal = (bankPath, cwd, args, input, env = {}) => spawnBank(args, {
    env: { ...process.env, MEMORY_BANK: bankPath, ...env },
    cwd,
    input: input === undefined ? '' : (typeof input === 'string' ? input : JSON.stringify(input)),
  });

  return { t, repo, bank, put, kput, load, stubEnv, withStubEnv, withSharedStubEnv, withReal, withMode, withSharedMode, withCustom, recordedGet, spawnReal };
}
