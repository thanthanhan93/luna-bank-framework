import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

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

const makeSubscribe = subs => (/** @type {{ signal?: AbortSignal }} */ { signal } = {}) => {
  const sub = { q: [], wake: null, signal, waiting: false, done: false };
  subs.push(sub);
  if (signal) {
    if (signal.aborted) {
      sub.done = true;
      return { async *[Symbol.asyncIterator]() {} };
    }
    signal.addEventListener('abort', () => { sub.done = true; sub.wake?.(); }, { once: true });
  }
  return {
    async *[Symbol.asyncIterator]() {
      try {
        for (;;) {
          if (sub.signal?.aborted) return;
          while (sub.q.length) {
            if (sub.signal?.aborted) return;
            yield sub.q.shift();
          }
          if (sub.signal?.aborted) return;
          await new Promise(f => { sub.waiting = true; sub.wake = f; });
          sub.waiting = false;
        }
      } finally {
        sub.done = true;
        sub.waiting = false;
      }
    },
  };
};

export const ev = (type, sessionID, data = {}) => {
  const rec = existsSync(new URL(`./fixtures/event.${type}.json`, import.meta.url)) ? fx(`event.${type}`) : fx('event.session.execution.started');
  return { ...rec, type, data: { ...rec.data, sessionID, ...data } };
};

export const MAIN_SET = ['context glossary', 'context protocol', 'context rules --global', 'context skills', 'skills-sync'];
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

const configPath = new URL('../../config/defaults.json', import.meta.url);
let cachedPollCfg;
const pollCfg = () => {
  if (cachedPollCfg !== undefined) return cachedPollCfg;
  const t = JSON.parse(readFileSync(configPath, 'utf8')).timeouts;
  return (cachedPollCfg = { pollMs: t.harness_poll_ms.default, floorMs: t.harness_poll_floor_ms.default });
};
const defaultPollTimeoutMs = () => {
  const { pollMs, floorMs } = pollCfg();
  return Math.max(Number(process.env.BANK_ADAPTER_TIMEOUT_MS || pollMs), floorMs);
};

export async function pollUntil(pred, { timeoutMs = defaultPollTimeoutMs(), intervalMs = 15 } = {}) {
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

const REAL_BANK_URL = new URL('../../bin/bank.mjs', import.meta.url).href;
const STUB = `import { appendFileSync, readFileSync } from 'node:fs';
if (process.env.BANK_STUB_REAL) {
  const a = process.argv.slice(2), allow = process.env.BANK_STUB_REAL.split(',');
  if (allow.includes(a[0]) || allow.includes(a[0] + ':' + a[1]) || allow.includes(a[0] + ':' + a[1] + ':' + a[2])) await import(${JSON.stringify(REAL_BANK_URL)});
} else if (process.env.BANK_STUB_CUSTOM) {
  await import(process.env.BANK_STUB_CUSTOM);
} else {
  const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
  if (process.env.BANK_STUB_LOG) appendFileSync(process.env.BANK_STUB_LOG, JSON.stringify({ a, input }) + '\\n');
  if (process.env.BANK_STUB_LOG && (a[0] === 'curate-bg' || a[0] === 'audit')) appendFileSync(process.env.BANK_STUB_LOG + '.curate', JSON.stringify({ a, cwd: process.cwd() }) + '\\n');
  const slowMs = Number(process.env.BANK_STUB_SLOW_MS);
  if (a[0] === 'log-stub' && process.env.BANK_STUB_LOG_STUB === 'slow') await new Promise(f => setTimeout(f, slowMs || 150)).then(() => appendFileSync(process.env.BANK_STUB_LOG, JSON.stringify({ a: ['log-stub-done'], input }) + '\\n'));
  if (a[0] === 'skills-sync' && process.env.BANK_STUB_SKILLS_SYNC === 'slow') await new Promise(f => setTimeout(f, slowMs || 200)).then(() => appendFileSync(process.env.BANK_STUB_LOG, JSON.stringify({ a: ['skills-sync-done'], input }) + '\\n'));
  if (a[0] === 'log-stub' && process.env.BANK_STUB_LOG_STUB === 'hang') setTimeout(() => {}, 60000);
  if (a[0] === 'guard' && a[1] === 'run') {
    let m = process.env.BANK_STUB_MODE;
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
  // LBF-346: a suite run from an Orca chat inherits these; bank.js reads both and would take the Orca session path under test.
  delete process.env.BANK_DISPATCH;
  delete process.env.ORCA_AGENT_SESSION_ID;
  process.env.HOME = t();
  process.env.BANK_OPENCODE_DB = join(t(), 'none.db');
  const fakeBin = t();
  writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  process.env.PATH = `${fakeBin}:${process.env.PATH}`;

  const bank = t();
  const kput = mkput(0);
  const put = (rel, s) => kput(bank, rel, s);
  const lesson = (paths, body) => `---\npaths: ${paths}\nsource: x\ncreated: 2026-01-01\n---\n${body}\n`;
  const repo = mkrepo('p4', 'main');
  if (withDefaultBank) {
    put('rules/global/g.md', 'GLOBAL RULE\n');
    put('rules/global/go.md', lesson('["**/*.go"]', 'GO LESSON'));
    put('rules/p4/l.md', lesson('[src/**]', 'SRC LESSON'));
    put('work/p4/backlog/p4-item.md', '# STATE P4\n');
    put('knowledge/p4/n.md', '---\nsource: a:1\ncreated: 2026-01-01\nsummary: NOTE SUMMARY\n---\nx\n');
    put('skills/p4/sk1/SKILL.md', '---\nname: sk1\ndescription: P4 test skill description\nsource: test:1\ncreated: 2026-01-01\n---\nbody\n');
    put('work/p4/backlog/p4-item.claim', `${execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: repo, encoding: 'utf8', timeout: Number(process.env.BANK_GIT_TIMEOUT_MS) || 15000 }).trim()}\n`);
  }
  process.env.MEMORY_BANK = bank;

  async function load(opt = { getFails: false }) {
    const { default: plugin } = /** @type {{ default: { id: string, setup: (ctx: unknown) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
    const hooks = {};
    const hook = (n, f) => { hooks[n] = f; }, toolHooks = [], tools = {}, perms = {};
    await plugin.setup({ location: { directory: repo }, session: { hook, get: async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: repo } }; } }, tool: { hook: (n, f) => { toolHooks.push(n); tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: async function* () {} } });
    const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
    return { hooks, toolHooks, tools, perms, system, opt };
  }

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

  async function stubEnv() {
    const b = t(), r = getPxRepo();
    process.env.MEMORY_BANK = b;
    const { default: plugin } = /** @type {{ default: { id: string, setup: (ctx: unknown) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
    const hooks = {}, children = new Set(), subs = [];
    const subscribe = makeSubscribe(subs);
    await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async (/** @type {{ sessionID?: string }} */ { sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
    return makeStubEnvHelpers(b, r, hooks, children, subs);
  }

  async function withStubEnv(real, fn) {
    const b = t(), r = getPxRepo();
    return withEnv({ MEMORY_BANK: b, TMPDIR: t(), BANK_STUB_REAL: real, BANK_STUB_CUSTOM: undefined, BANK_STUB_LOG: undefined }, async () => {
      const { plugin } = await getStubPlugin();
      const hooks = {}, children = new Set(), subs = [];
      const subscribe = makeSubscribe(subs);
      await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async (/** @type {{ sessionID?: string }} */ { sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
      return fn(makeStubEnvHelpers(b, r, hooks, children, subs));
    });
  }

  let sharedStubEnvInst = null;
  async function withSharedStubEnv(real, fn) {
    const b = t(), r = getPxRepo();
    return withEnv({ MEMORY_BANK: b, TMPDIR: t(), BANK_STUB_REAL: real, BANK_STUB_CUSTOM: undefined, BANK_STUB_LOG: undefined }, async () => {
      if (!sharedStubEnvInst) {
        const { plugin } = await getStubPlugin();
        const hooks = {}, children = new Set(), subs = [];
        const subscribe = makeSubscribe(subs);
        await plugin.setup({ location: { directory: r }, session: { hook: (n, f) => { hooks[n] = f; }, get: async (/** @type {{ sessionID?: string }} */ { sessionID } = {}) => ({ ...fx('session.get'), location: { directory: r }, ...(children.has(sessionID) ? { parentID: 'ses_parent' } : {}) }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe } });
        sharedStubEnvInst = { hooks, children, subs };
      }
      sharedStubEnvInst.children.clear();
      return fn(makeStubEnvHelpers(b, r, sharedStubEnvInst.hooks, sharedStubEnvInst.children, sharedStubEnvInst.subs));
    });
  }

  async function withReal(real, fn, opt = {}) {
    const dir = opt.dir ?? repo;
    return withEnv({ BANK_STUB_REAL: real, BANK_STUB_CUSTOM: undefined, BANK_STUB_LOG: undefined, ...opt.env }, async () => {
      const { plugin } = await getStubPlugin();
      const hooks = {}, toolHooks = [], tools = {}, perms = {};
      const get = opt.get ?? (async () => { if (opt.getFails) throw new Error('down'); return { location: { directory: dir } }; });
      await plugin.setup({ location: { directory: dir }, session: { hook: (n, f) => { hooks[n] = f; }, get }, tool: { hook: (n, f) => { toolHooks.push(n); tools[n] = f; } }, permission: { hook: (n, f) => { perms[n] = f; } }, event: { subscribe: async function* () {} } });
      const system = async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
      return fn({ hooks, toolHooks, tools, perms, system, opt });
    });
  }

  let cachedStubPromise = null;
  const getStubPlugin = () => {
    if (!cachedStubPromise) {
      cachedStubPromise = (async () => {
        const root = t();
        mkdirSync(join(root, 'adapters/opencode'), { recursive: true });
        mkdirSync(join(root, 'bin/infra'), { recursive: true });
        mkdirSync(join(root, 'config'), { recursive: true });
        copyFileSync(new URL('./bank.js', import.meta.url), join(root, 'adapters/opencode/bank.js'));
        copyFileSync(new URL('../../config/defaults.json', import.meta.url), join(root, 'config/defaults.json'));
        copyFileSync(new URL('../../bin/infra/detach.mjs', import.meta.url), join(root, 'bin/infra/detach.mjs'));
        writeFileSync(join(root, 'bin/bank.mjs'), STUB);
        const { default: plugin } = await import(pathToFileURL(join(root, 'adapters/opencode/bank.js')).href);
        return { plugin, root };
      })();
    }
    return cachedStubPromise;
  };

  async function stubPlugin(get, { dynamicLog = false } = {}) {
    const { plugin } = await getStubPlugin();
    const fixedLog = process.env.BANK_STUB_LOG, tools = {}, perms = {}, hooks = {}, told = [], subs = [], hookDisposed = [];
    const logPath = () => (dynamicLog ? process.env.BANK_STUB_LOG : fixedLog);
    const subscribe = makeSubscribe(subs);
    const regHook = (map, kind) => (n, f) => {
      map[n] = f;
      return { dispose: () => { hookDisposed.push(`${kind}:${n}`); } };
    };
    const ctx = { location: { directory: repo }, session: { hook: regHook(hooks, 'session'), synthetic: async m => { told.push(m); return {}; }, get: get ?? (async (/** @type {{ sessionID?: string }} */ { sessionID } = {}) => ({ location: { directory: repo }, ...(String(sessionID).startsWith('ses_child') ? { parentID: 'ses_parent', ...(sessionID === 'ses_child_noagent' ? {} : { agent: 'probe-cap' }) } : {}) })) }, tool: { hook: regHook(tools, 'tool') }, permission: { hook: regHook(perms, 'permission') }, event: { subscribe } };
    let disposeFn = await plugin.setup(ctx);
    const dispose = async () => { if (typeof disposeFn === 'function') await disposeFn(); disposeFn = undefined; };
    const reload = async () => { await dispose(); disposeFn = await plugin.setup(ctx); };
    const emit = e => { for (const sub of subs) { if (sub.done) continue; sub.q.push(e); sub.waiting = false; sub.wake?.(); } };
    const flush = () => pollUntil(() => subs.every(s => s.done || (s.waiting && s.q.length === 0)));
    const allCalls = () => { const l = logPath(); return l && existsSync(l) ? readFileSync(l, 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x)).filter(c => !(c.a[0] === 'guard' && c.a[1] === 'signal')) : []; };
    const calls = () => allCalls().filter(c => c.a[0] === 'guard');
    const bgAll = () => { const l = logPath(); return l && existsSync(l + '.curate') ? readFileSync(l + '.curate', 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x)) : []; };
    const curates = () => bgAll().filter(x => x.a[0] === 'curate-bg'), audits = () => bgAll().filter(x => x.a[0] === 'audit');
    return { tools, perms, hooks, calls, allCalls, curates, audits, emit, flush, reload, dispose, hookDisposed, told };
  }

  async function withMode(mode, fn, get) {
    return withEnv({ BANK_STUB_MODE: mode, BANK_STUB_LOG: join(t(), 'log'), BANK_STUB_CUSTOM: undefined, BANK_STUB_REAL: undefined }, async () => fn(await stubPlugin(get)));
  }

  let sharedPluginPromise = null;
  async function withSharedMode(mode, fn) {
    return withEnv({ BANK_STUB_MODE: mode, BANK_STUB_LOG: join(t(), 'log'), BANK_STUB_CUSTOM: undefined, BANK_STUB_REAL: undefined }, async () => {
      const p = await (sharedPluginPromise ??= stubPlugin(undefined, { dynamicLog: true }));
      p.told.length = 0;
      return fn(p);
    });
  }

  async function withCustom(bankScript, fn, get) {
    const customPath = join(t(), 'custom-bank.mjs');
    writeFileSync(customPath, bankScript);
    return withEnv({ BANK_STUB_CUSTOM: pathToFileURL(customPath).href, BANK_STUB_LOG: undefined, BANK_STUB_REAL: undefined }, async () => {
      const { plugin, root } = await getStubPlugin();
      const hooks = {}, tools = {}, perms = {}, subs = [];
      const subscribe = makeSubscribe(subs);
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
