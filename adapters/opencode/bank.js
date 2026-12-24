// opencode adapter for the memory bank (docs/spec/memory/adapters.md "Terms", bin/adapter-parity.md "Parity"). `.js`, not `.mjs`: opencode auto-loads only .js/.ts.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detachBg } from '../../bin/infra/detach.mjs';

/** @ts-expect-error ESM .js file loaded by opencode */
const ROOT = fileURLToPath(new URL('../..', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
/** @ts-expect-error ESM .js file loaded by opencode */
const SCRIPT = fileURLToPath(new URL('../../bin/bank.mjs', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
/** @ts-expect-error ESM .js file loaded by opencode */
const CONFIG_PATH = fileURLToPath(new URL('../../config/defaults.json', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
let cachedCfg;
const adapterCfg = () => {
  if (cachedCfg !== undefined) return cachedCfg;
  try {
    const file = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')), t = file?.timeouts;
    if (typeof t?.adapter_ms?.default !== 'number') throw new Error('missing adapter_ms');
    const roleWaitMs = typeof t?.role_map_wait_ms?.default === 'number' ? t.role_map_wait_ms.default : 0;
    return (cachedCfg = { adapterMs: t.adapter_ms.default, roleWaitMs, leadTokens: file.context?.lead_handoff_tokens?.default });
  } catch (e) {
    console.error('bank: config:', e instanceof Error ? e.message : e);
    return (cachedCfg = null);
  }
};
const adapterMs = () => adapterCfg()?.adapterMs ?? null;
const leadTokenLimit = () => {
  const n = Number(process.env.BANK_CTX_LEAD_HANDOFF_TOKENS);
  return Number.isInteger(n) && n > 0 ? n : adapterCfg()?.leadTokens;
};
// Async (never execFileSync: opencode awaits hooks, a sync call blocks every session). `input` (optional) goes to stdin as JSON. Errors: log, return ''.
const dispatched = () => process.env.BANK_DISPATCH === '1';
const isServer = () => process.argv.includes('serve');
const bank = (cwd, input, ...a) => bankEnv(serverEnv(''), cwd, input, ...a);
const serverEnv = handle => {
  if (!isServer()) return undefined;
  const env = { ...process.env };
  delete env.ORCA_TERMINAL_HANDLE;
  delete env.ORCA_AGENT_SESSION_ID;
  if (handle) env.ORCA_TERMINAL_HANDLE = handle;
  return env;
};
/**
 * @param {string} cwd
 * @param {string} prefix
 * @param {unknown} detail
 * @param {{ event?: string, sid?: string }} [meta]
 */
const reportError = (cwd, prefix, detail, { event, sid } = {}) => {
  const msg = String(detail ?? '').replace(/\s+/g, ' ').trim();
  console.error(prefix, msg);
  sendSignal(cwd, 'error', { event, sid, detail: `${prefix} ${msg}`.trim() });
};
/**
 * @param {string | undefined} cwd
 * @param {string} kind
 * @param {{ event?: string, sid?: string, detail?: string, ms?: number }} [f]
 */
const sendSignal = (cwd, kind, { event, sid, detail, ms } = {}) => {
  if (adapterMs() === null) return;
  try {
    const args = [SCRIPT, 'guard', 'signal', '--cli', 'opencode', '--kind', kind];
    if (detail) args.push('--detail', detail);
    if (event) args.push('--event', event);
    if (ms !== undefined) args.push('--ms', String(ms));
    if (sid) args.push('--sid', sid);
    const env = serverEnv('');
    let hasProcessCwd = false;
    try { hasProcessCwd = existsSync(process.cwd()); } catch {}
    const spawnCwd = cwd && existsSync(cwd) ? cwd : (hasProcessCwd ? undefined : ROOT);
    detachBg('node', args, { ...(spawnCwd ? { cwd: spawnCwd } : {}), ...(env ? { env } : {}) });
  } catch {}
};

const bankEnv = (env, cwd, input, ...a) => {
  const c0 = adapterCfg();
  if (c0 === null) return Promise.resolve('');
  const extraWait = a[0] === 'context' && a[1] === 'role' && (env ? env.ORCA_TERMINAL_HANDLE : process.env.ORCA_TERMINAL_HANDLE) && process.env.ORCA_AGENT_LAUNCH ? (Number(process.env.BANK_ROLE_MAP_WAIT_MS) || c0.roleWaitMs) : 0;
  const timeout = (Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || c0.adapterMs) + extraWait;
  const t0 = performance.now();
  return new Promise(ok => { const c = execFile('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', timeout, ...(env ? { env } : {}) }, (e, out) => { if (e) reportError(cwd, 'bank:', e.message, { event: input?.hook_event_name || a[0], sid: input?.session_id }); if (input?.hook_event_name) sendSignal(cwd, 'latency', { event: input.hook_event_name, sid: input.session_id, ms: Math.round(performance.now() - t0) }); ok(e ? '' : out.trim()); }); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(input)); });
};

const dumpTo = process.env.BANK_DUMP_EVENTS;
const dump = (kind, data) => {
  if (!dumpTo) return;
  try { mkdirSync(dumpTo, { recursive: true }); writeFileSync(join(dumpTo, `${String(readdirSync(dumpTo).length + 1).padStart(3, '0')}-${kind}.json`), JSON.stringify({ kind, data }, null, 2)); } catch (e) { console.error('bank: dump:', e.message); }
};

const bankRoot = () => {
  if (process.env.MEMORY_BANK) return process.env.MEMORY_BANK;
  try { return realpathSync(join(homedir(), '.config', 'luna-bank', 'bank')); } catch {}
  return join(homedir(), 'bank');
};

const HANDLE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const SID_RE = /^[A-Za-z0-9_.:-]{4,128}$/;
const readSessionHandle = (sid, bankDir = bankRoot()) => {
  if (typeof sid !== 'string' || !SID_RE.test(sid) || !bankDir) return '';
  const file = join(bankDir, '.cache', 'opencode-session-handles', `${sid}.json`);
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') reportError(undefined, 'bank: session-handle:', err?.message, { event: 'session-handle', sid });
    return '';
  }
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) && typeof v.handle === 'string' && HANDLE_RE.test(v.handle) ? v.handle : '';
  } catch (e) {
    reportError(undefined, 'bank: session-handle:', e instanceof Error ? e.message : e, { event: 'session-handle', sid });
    return '';
  }
};
const sessionHandle = sid => (isServer() ? readSessionHandle(sid) : process.env.ORCA_TERMINAL_HANDLE);

// opencode exposes no session id on argv or open files; write one file per pid under <bank>/.cache/opencode-sessions/<pid>.json.
let pidSeq = 0;
const writeSessionPid = (sid, cwd, bankDir = bankRoot()) => {
  if (!sid || !cwd || !bankDir || !existsSync(bankDir)) return false;
  try {
    const cache = join(bankDir, '.cache');
    const ignore = join(cache, '.gitignore');
    const dir = join(cache, 'opencode-sessions');
    mkdirSync(dir, { recursive: true });
    if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
    const file = join(dir, `${process.pid}.json`);
    const tmpFile = `${file}.tmp-${++pidSeq}`;
    writeFileSync(tmpFile, JSON.stringify({ pid: process.pid, sessionId: sid, cwd }) + '\n');
    renameSync(tmpFile, file);
    return true;
  } catch (e) { reportError(cwd, 'bank: session pid:', e.message, { event: 'session-pid', sid }); return false; }
};

const canonTool = name => /^(shell|bash)$/i.test(name) ? 'Bash' : /^subagent$/i.test(name) ? 'Agent' : String(name).replace(/^./, c => c.toUpperCase());
const canonInput = input => Object.fromEntries(Object.entries(input ?? {}).map(([k, v]) => [k.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), v]));
const resourceOf = (tool, input) => tool === 'Bash' ? input?.command : (input?.filePath ?? input?.path ?? input?.file_path);
/** @returns {{ kind: 'none' | 'block', text?: string, context?: string, systemMessage?: string }} */
const verdictOf = out => { let r; try { r = JSON.parse(out); } catch { return { kind: 'none' }; } const h = r?.hookSpecificOutput;
  const sys = typeof r?.systemMessage === 'string' && r.systemMessage ? r.systemMessage : undefined;
  const d = h?.permissionDecision ?? (r?.decision === 'block' ? 'deny' : undefined), text = h?.permissionDecisionReason ?? r?.reason ?? 'guard: blocked (no reason given)';
  const context = typeof h?.additionalContext === 'string' && h.additionalContext ? h.additionalContext : undefined;
  return { kind: d === 'deny' ? 'block' : 'none', text, ...(context ? { context } : {}), ...(sys ? { systemMessage: sys } : {}) }; };
// Failed call marker, probed 2026-11-07 on the shell tool: execute.after status stays 'completed', a failing call has result.metadata.exit = 1 (passing: 0). Other tools carry no exit: not probed.
const isErrorResult = e => Number.isFinite(e?.result?.metadata?.exit) && e.result.metadata.exit !== 0;

// Detached fire-and-forget child, never awaited; a spawn failure is logged under `prefix` and never stops the caller. The prefix is a whole message ('bank: curate:'), never a bare command name: structure[hotpath] reads every quoted command name in this file as a hot command.
const detach = (prefix, args, opts, input) => {
  detachBg('node', args, { ...opts, ...(input !== undefined ? { input: JSON.stringify(input) } : {}), onError: e => reportError(opts?.cwd, prefix, e.message, { event: args[1] }) });
};

function newWorld(ctx) {
  const W = { ctx, sessions: new Map(), pendingSessions: new Map(), sys: new Map(), guards: new Map(), lastTokens: new Map(), warned: new Set(), verdicts: new Map(), subStarted: new Set(), bgStarted: new Set(), stubbed: new Set(), lastPid: null };
  const recordSessionPid = (sid, cwd) => {
    const bankDir = bankRoot();
    if (!sid || !cwd || !bankDir) return;
    if (W.lastPid && W.lastPid.bankDir === bankDir && W.lastPid.sid === sid && W.lastPid.cwd === cwd) return;
    if (writeSessionPid(sid, cwd, bankDir)) W.lastPid = { bankDir, sid, cwd };
  };
  // A guard's failure notice goes to stderr only, never into the session: opencode has no user-only channel (no toast API; a synthetic message is read by the model, probed 2026-11-14 on 2.2.6), and the owner chose audit-only (signals) over a notice the model reads.
  W.tell = text => console.error('bank: guard:', text);
  const resolveRole = async (cwd, sid) => {
    const handle = sessionHandle(sid);
    if (!handle && !process.env.ORCA_AGENT_SESSION_ID) return null;
    try {
      const out = await W.bank(sid, cwd, undefined, 'context', 'role', '--session', sid);
      return out ? JSON.parse(out) : null;
    } catch { return null; }
  };
  W.bank = (sid, cwd, input, ...a) => bankEnv(serverEnv(sessionHandle(sid)), cwd, input, ...a);
  W.session = (sid, { writePid = true } = {}) => {
    const cached = W.sessions.get(sid);
    if (cached) {
      if (isServer() && !cached.subagent && readSessionHandle(sid) !== (cached.handle || '')) {
        W.sessions.delete(sid);
        W.sys.delete(sid);
      } else {
        if (writePid && !cached.subagent) recordSessionPid(sid, cached.dir);
        return Promise.resolve(cached);
      }
    }
    const pending = W.pendingSessions.get(sid);
    if (pending) return pending;
    const p = (async () => {
      try {
        const res = await ctx.session.get({ sessionID: sid }), d = res?.location?.directory;
        dump('session.get', res);
        if (d) {
          const handle = isServer() ? readSessionHandle(sid) : '';
          let s;
          if (res.parentID) {
            s = { dir: d, child: true, topLevel: false, subagent: true, agent: res.agent };
          } else if (handle || (!isServer() && sessionHandle(sid)) || process.env.ORCA_AGENT_SESSION_ID) {
            const r = await resolveRole(d, sid);
            const worker = r?.mode === 'worker' ? true : (r?.hit ? false : (!sessionHandle(sid) && dispatched()));
            s = { dir: d, child: worker, topLevel: worker, subagent: false, agent: worker ? (r?.role || res.agent) : res.agent, context: Array.isArray(r?.context) ? r.context : null, ...(isServer() ? { handle } : {}) };
          } else {
            s = { dir: d, child: dispatched(), topLevel: dispatched(), subagent: false, agent: res.agent, ...(isServer() ? { handle: '' } : {}) };
          }
          W.sessions.set(sid, s);
          if (writePid && !s.subagent) recordSessionPid(sid, s.dir);
          return s;
        }
      } catch (e) { reportError(ctx.location?.directory, 'bank: session dir:', e.message, { event: 'session.get', sid }); }
      return { dir: ctx.location?.directory || process.cwd(), child: false };
    })();
    W.pendingSessions.set(sid, p);
    return p.finally(() => W.pendingSessions.delete(sid));
  };
  W.who = (sid, s) => s.child ? { agent_id: sid, ...(s.agent ? { agent_type: s.agent } : {}), ...(s.topLevel ? { top_level_worker: true } : {}) } : {};
  // was written and refreshes signals. v2 has no session.idle; turn end = session.execution.succeeded. Not on session.deleted: its export fails, which would leave a pointer stub.
  W.stub = async (sid, ev) => {
    if (adapterMs() === null) return;
    try {
      const s = await W.session(sid);
      if (s.child) return;
      W.stubbed.add(sid);
      const env = serverEnv(sessionHandle(sid));
      detachBg('node', [SCRIPT, 'log-stub'], { ...(env ? { env } : {}), input: JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: ev }), onError: err => reportError(s.dir, 'bank: log-stub:', err.message, { event: ev, sid }) });
    } catch (e) { reportError(undefined, 'bank: log-stub:', e.message, { event: ev, sid }); }
  };
  // Not awaited here: opencode exits without waiting for this handler (live run 2026-11-15: an awaited log-stub left `sync` never spawned).
  // Session end = location.shutdown (no sessionID; probed 2026-11-14 on 2.2.6: fires at `opencode run` exit, export still works there): an end event for every main session stubbed in this process, then `sync --bg`.
  const END = "const [s, ms, d, ...js] = process.argv.slice(1), cp = require('node:child_process'); for (const j of js) cp.spawnSync('node', [s, 'log-stub'], { input: j, stdio: ['pipe', 'ignore', 'ignore'], timeout: Number(ms) }); import(d).then(m => m.detachBg('node', [s, 'sync', '--bg']));";
  W.end = async () => {
    const ids = [...W.stubbed]; W.stubbed.clear();
    if (adapterMs() === null) return;
    const inputs = [];
    for (const sid of ids) try { const s = await W.session(sid, { writePid: false }); if (!s.child) inputs.push(JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: 'opencode SessionEnd' })); } catch (e) { reportError(undefined, 'bank: log-stub:', e.message, { event: 'location.shutdown', sid }); }
    try {
      const env = serverEnv('');
      detachBg('node', ['-e', END, SCRIPT, String(Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || adapterMs()), pathToFileURL(join(ROOT, 'bin', 'infra', 'detach.mjs')).href, ...inputs], { ...(env ? { env } : {}), onError: err => reportError(undefined, 'bank: sync:', err.message, { event: 'location.shutdown' }) });
    } catch (err) { reportError(undefined, 'bank: sync:', err.message, { event: 'location.shutdown' }); }
  };
  return W;
}

function startSweep() {
  if (adapterMs() === null) return;
  const env = serverEnv('');
  detach('bank: log-sweep:', [SCRIPT, 'log-sweep', '--bg'], env ? { env } : undefined);
}

function startBackground(W, sid, cwd) {
  if (!cwd || !W.sessions.has(sid) || adapterMs() === null) return;
  const env = serverEnv(sessionHandle(sid));
  const opts = env ? { cwd, env } : { cwd };
  detach('bank: backlog sync:', [SCRIPT, 'backlog', 'sync', '--bg'], opts);
  if (!W.sessions.get(sid).child && !W.bgStarted.has(sid)) {
    W.bgStarted.add(sid);
    detach('bank: curate:', [SCRIPT, 'curate-bg', '--quiet'], opts);
    detach('bank: audit:', [SCRIPT, 'audit', 'snapshot', '--due', '--bg'], opts);
  }
}

async function systemText(W, sid) {
  let t = W.sys.get(sid);
  if (t !== undefined) {
    const cached = W.sessions.get(sid);
    if (isServer() && !cached?.subagent && readSessionHandle(sid) !== (cached?.handle || '')) {
      W.sessions.delete(sid);
      W.sys.delete(sid);
    } else {
      return t;
    }
  }
  const t0 = performance.now();
  const { dir: cwd, child, subagent, context } = await W.session(sid), worker = child;
  startBackground(W, sid, cwd);
  const baseNames = Array.isArray(context) ? context : ['glossary', 'glossary --inbox', 'protocol', 'rules', 'skills'];
  const names = baseNames.includes('glossary') && !baseNames.includes('glossary --inbox')
    ? baseNames.flatMap(c => c === 'glossary' ? [c, 'glossary --inbox'] : [c])
    : baseNames;
  const sync = worker ? undefined : W.bank(sid, cwd, undefined, 'skills-sync');
  const parts = await Promise.all(worker ? [W.bank(sid, cwd, undefined, 'context', 'subagent', '--cli', 'opencode', ...(subagent ? [] : ['--worker']))] : names.map(c => W.bank(sid, cwd, undefined, 'context', ...c.split(' '), ...(c === 'rules' ? ['--global'] : []))));
  await sync;
  sendSignal(cwd, 'latency', { event: 'SessionStart', sid, ms: Math.round(performance.now() - t0) });
  t = parts.filter(Boolean).join('\n\n');
  if (W.sessions.has(sid)) W.sys.set(sid, t);
  return t;
}

async function subagentStart(W, e) {
  try {
    const s = await W.session(e.sessionID);
    if (s.child && !W.subStarted.has(e.sessionID)) {
      W.subStarted.add(e.sessionID);
      const v = verdictOf(await W.bank(e.sessionID, s.dir, { hook_event_name: 'SubagentStart', session_id: e.sessionID, cwd: s.dir, ...W.who(e.sessionID, s) }, 'guard', 'run', 'subagent-start', '--cli', 'opencode'));
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.context) e.system.push({ type: 'text', text: v.context });
    }
  } catch (err) { reportError(undefined, 'bank: guard:', err.message, { event: 'SubagentStart', sid: e.sessionID }); }
}

function hookContext(W) {
  return W.ctx.session.hook('context', async e => {
    dump('hook.context', { sessionID: e.sessionID });
    const t = await systemText(W, e.sessionID);
    if (t) e.system.push({ type: 'text', text: t });
    const g = W.guards.get(e.sessionID);
    if (g) e.system.push({ type: 'text', text: g });
    await subagentStart(W, e);
  });
}

// prompt-submit guards: block throws (the CLI shows UnexpectedStatus: 500 and the reason is lost: recorded limit in docs/spec/memory/guards.md "Recorded CLI limits"), inject appends to the prompt text.
function hookPrompt(W) {
  return W.ctx.session.hook('prompt', async e => {
    let blocked;
    try {
      const text = e.prompt?.text;
      if (typeof text !== 'string' || !text) return;
      dump('hook.prompt', { sessionID: e.sessionID, prompt: e.prompt });
      const s = await W.session(e.sessionID);
      const guardOut = await W.bank(e.sessionID, s.dir, { hook_event_name: 'UserPromptSubmit', session_id: e.sessionID, cwd: s.dir, prompt: text }, 'guard', 'run', 'prompt-submit', '--cli', 'opencode');
      const v = verdictOf(guardOut);
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.kind === 'block') { blocked = new Error(v.text); throw blocked; }
      if (v.context) e.prompt.text = text + '\n\n' + v.context;
    } catch (err) { if (err === blocked && blocked) throw err; reportError(undefined, 'bank: guard:', err.message, { event: 'UserPromptSubmit', sid: e.sessionID }); }
  });
}

// Event shape { tool, sessionID, input } from the opencode 2.1.0 binary (`trigger("tool","execute.before",{tool,sessionID,agent,messageID,id,input})`; the adapter reads `agent` from `session.get`, not the event); the bash tool is `shell` there.
function hookBeforeTool(W) {
  return W.ctx.tool.hook('execute.before', async e => {
    let blocked;
    try {
      const tool = canonTool(e.tool), input = e.input ?? {};
      if (tool === 'Bash' && (typeof input.command !== 'string' || !input.command)) return;
      dump('hook.tool.execute.before', { tool: e.tool, sessionID: e.sessionID, input: e.input });
      const s = await W.session(e.sessionID), cwd = s.dir;
      W.verdicts.delete(e.sessionID);
      const [gitOut, guardOut] = await Promise.all([
        tool === 'Bash' ? bank(undefined, { tool_name: 'Bash', tool_input: { command: input.command }, cwd }, 'git-guard') : '',
        W.bank(e.sessionID, cwd, { hook_event_name: 'PreToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), ...W.who(e.sessionID, s) }, 'guard', 'run', 'before-tool', '--cli', 'opencode'),
        tool === 'Bash' ? W.bank(e.sessionID, cwd, { hook_event_name: 'PreToolUse', session_id: e.sessionID, cwd, tool_name: 'Bash', tool_input: { command: input.command }, ...W.who(e.sessionID, s) }, 'ledger-hook', '--cli', 'opencode') : '',
      ]);
      let d; try { d = JSON.parse(gitOut)?.hookSpecificOutput; } catch {}
      if (d?.permissionDecision === 'deny') { blocked = new Error(d.permissionDecisionReason ?? 'git-guard: denied'); throw blocked; }
      const v = verdictOf(guardOut);
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.kind !== 'block') return;
      W.verdicts.set(e.sessionID, { tool, resource: resourceOf(tool, input), ...v });
      blocked = new Error(v.text); throw blocked;
    } catch (err) { if (err === blocked && blocked) throw err; reportError(undefined, 'bank: guard:', err.message, { event: 'PreToolUse', sid: e.sessionID }); }
  });
}

async function claimLeadWarning(W, sid, s) {
  const tokens = W.lastTokens.get(sid);
  if (s.child || W.warned.has(sid) || !(tokens >= leadTokenLimit())) return undefined;
  W.warned.add(sid);
  const { context } = verdictOf(await W.bank(sid, s.dir, { hook_event_name: 'PostToolUse', session_id: sid, cwd: s.dir, tokens }, 'context-check'));
  if (!context) W.warned.delete(sid);
  return context;
}

// after-tool inject: only after a successful call (errors skipped: Claude PostToolUse fires on success only). The context joins the tool result the model reads next.
function hookAfterTool(W) {
  return W.ctx.tool.hook('execute.after', async e => {
    try {
      const tool = canonTool(e.tool), input = e.input ?? {};
      dump('hook.tool.execute.after', { tool: e.tool, sessionID: e.sessionID, input: e.input, status: e.status, result: e.result });
      const s = await W.session(e.sessionID), cwd = s.dir;
      const hasContent = Array.isArray(e.result?.content);
      const tool_response = hasContent ? e.result.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n') : (typeof e.result?.output === 'string' ? e.result.output : '');
      const exit = Number.isFinite(e?.result?.metadata?.exit) ? e.result.metadata.exit : null;
      const status = typeof e?.status === 'string' ? e.status : (typeof e?.result?.metadata?.status === 'string' ? e.result.metadata.status : '');
      const isErr = isErrorResult(e) || status === 'error';
      const base = { hook_event_name: 'PostToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), ...W.who(e.sessionID, s) };
      const eventPayload = { ...base, tool_response: { text: tool_response, exit, status, is_error: isErr } };
      const runGuards = !isErr && hasContent && !(tool === 'Bash' && (typeof input.command !== 'string' || !input.command));
      if (!runGuards) {
        await Promise.all([
          W.bank(e.sessionID, cwd, eventPayload, 'tool-event', '--cli', 'opencode'),
          isErr && tool === 'Bash' ? W.bank(e.sessionID, cwd, { ...base, hook_event_name: 'PostToolUseFailure', error: tool_response }, 'ledger-hook', '--cli', 'opencode') : '',
        ]);
        return;
      }
      const payload = { ...base, tool_response };
      const ledgerResp = e.tool === 'subagent' ? { ...(e.result?.output && typeof e.result.output === 'object' ? e.result.output : {}), ...(e.result?.metadata && typeof e.result.metadata === 'object' ? e.result.metadata : {}) } : tool_response;
      if (e.tool === 'subagent' && !ledgerResp.sessionID) {
        const sidMatch = tool_response.match(/sessionID:\s*(ses_[A-Za-z0-9]+)/);
        if (sidMatch) ledgerResp.sessionID = sidMatch[1];
      }
      const [guardOut, handoff] = await Promise.all([
        W.bank(e.sessionID, cwd, payload, 'guard', 'run', 'after-tool', '--cli', 'opencode'),
        claimLeadWarning(W, e.sessionID, s),
        W.bank(e.sessionID, cwd, eventPayload, 'tool-event', '--cli', 'opencode'),
        tool === 'Bash' || e.tool === 'subagent' ? W.bank(e.sessionID, cwd, { ...payload, tool_response: ledgerResp }, 'ledger-hook', '--cli', 'opencode') : '',
      ]);
      const v = verdictOf(guardOut);
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.context) e.result.content.push({ type: 'text', text: v.context });
      if (handoff) e.result.content.push({ type: 'text', text: handoff });
    } catch (err) { reportError(undefined, 'bank: guard:', err.message, { event: 'PostToolUse', sid: e.sessionID }); }
  });
}

// Deny path: apply the verdict cached by execute.before to the matching permission call (opencode hooks mutate their input; the return is ignored). Spawns nothing.
function hookPermission(W) {
  return W.ctx.permission.hook('evaluate', async e => {
    dump('hook.permission.evaluate', { sessionID: e.sessionID, action: e.action, resources: e.resources, effect: e.effect });
    const v = W.verdicts.get(e.sessionID);
    if (!v || canonTool(e.action) !== v.tool || !(e.resources ?? []).includes(v.resource)) return;
    W.verdicts.delete(e.sessionID);
    e.effect = 'deny';
    e.message = v.text;
  });
}

function hookCompaction(W) {
  return W.ctx.session.hook('compaction', async e => {
    dump('hook.compaction', { sessionID: e.sessionID });
    W.guards.delete(e.sessionID); W.sys.delete(e.sessionID); W.sessions.delete(e.sessionID);
    await W.stub(e.sessionID, 'opencode compaction');
  });
}

// ponytail: assumes ctx.event.subscribe() is an async iterable (verified 2.0.26 by probe); the stream ends at shutdown.
function watchShutdown(W, signal) {
  return (async () => { for await (const e of W.ctx.event.subscribe({ signal })) {
    if (signal.aborted) break;
    if (e.type === 'session.execution.succeeded') W.stubbed.add(e.properties?.sessionID || e.data?.sessionID);
    if (e.type === 'location.shutdown') { dump('event.location.shutdown', e); await W.end(); }
  } })().catch(err => {
    if (signal.aborted || err?.name === 'AbortError') return;
    reportError(undefined, 'bank: events:', err.message, { event: 'events' });
  });
}

function watchTurns(W, signal) {
  return (async () => { for await (const e of W.ctx.event.subscribe({ signal })) {
    if (signal.aborted) break;
    const sid = e.properties?.sessionID || e.data?.sessionID;
    if (!sid) continue;
    dump('event.' + e.type, e);
    const tok = e.data?.tokens || e.properties?.tokens;
    if (e.type === 'session.step.ended' && tok) W.lastTokens.set(sid, (tok.input || 0) + (tok.cache?.read || 0) + (tok.cache?.write || 0));
    if (e.type === 'session.inbox.enqueued') {
      const p = e.data?.item?.payload, m = p?.metadata;
      if (m?.source === 'subagent' && (m.state === 'completed' || m.state === 'failed')) {
        const s = await W.session(sid);
        if (signal.aborted) break;
        await W.bank(sid, s.dir, { hook_event_name: 'SubagentStop', session_id: sid, cwd: s.dir, agent_id: m.childID, agent_type: m.agent, status: m.state, last_assistant_message: p?.text ?? '' }, 'ledger-hook', '--cli', 'opencode');
      }
      continue;
    }
    if (e.type === 'session.compaction.ended') {
      const s = await W.session(sid);
      if (!s.child) await W.bank(sid, s.dir, { hook_event_name: 'PreCompact', session_id: sid, cwd: s.dir }, 'context-check');
      W.guards.delete(sid); W.lastTokens.delete(sid); W.warned.delete(sid);
      continue;
    }
    if (e.type === 'session.created' || e.type === 'session.execution.started') { await W.session(sid); continue; }
    if (e.type !== 'session.execution.succeeded') continue;
    const s = await W.session(sid);
    if (signal.aborted) break;
    if (!s.child) {
      let res; try { res = JSON.parse(await W.bank(sid, s.dir, { hook_event_name: 'opencode', session_id: sid, cwd: s.dir, tokens: W.warned.has(sid) ? undefined : W.lastTokens.get(sid) }, 'context-check')); } catch {}
      const extra = res?.hookSpecificOutput?.additionalContext;
      if (extra) W.guards.set(sid, extra); else W.guards.delete(sid);
      if (extra) await claimLeadWarning(W, sid, s);
    }
    if (signal.aborted) break;
    await W.stub(sid, 'opencode ' + e.type);
  } })().catch(err => {
    if (signal.aborted || err?.name === 'AbortError') return;
    reportError(undefined, 'bank: events:', err.message, { event: 'events' });
  });
}

// opencode v2 (verified 2.0.26): default `{ id, setup }`; v1 hooks are never called.
async function setup(ctx) {
  startSweep();
  const W = newWorld(ctx);
  const ac = new AbortController();
  const regs = [];
  for (const h of [hookContext, hookPrompt, hookBeforeTool, hookAfterTool, hookPermission, hookCompaction]) {
    regs.push(await h(W));
  }
  const tasks = [
    watchShutdown(W, ac.signal),
    watchTurns(W, ac.signal),
  ];
  return async () => {
    ac.abort();
    for (const r of regs) {
      try {
        if (typeof r === 'function') await r();
        else if (typeof r?.dispose === 'function') await r.dispose();
      } catch {}
    }
    await Promise.allSettled(tasks);
  };
}

export default { id: 'memory-bank', setup };
