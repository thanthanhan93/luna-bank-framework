// opencode adapter for the memory bank (docs/spec/memory/adapters.md "Terms" and "Parity"). `.js`, not `.mjs`: opencode auto-loads only .js/.ts.
// Per session start the context hook also spawns a detached `backlog sync --bg` in the session dir.
// Same script as Claude Code: glossary + protocol (once, first) + rules (incl. global) + skills + INDEX + works go into the system prompt. A child (worker) session, or a session in a process marked by `dispatched()` (Orca dispatch), gets the subagent group: `context subagent`.
import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// realpath: the plugin is symlinked into opencode's plugin dir; the script sits in the same bank checkout.
const SCRIPT = fileURLToPath(new URL('../../bin/bank.mjs', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
const CONFIG_PATH = fileURLToPath(new URL('../../config/defaults.json', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
let cachedCfg;
const adapterCfg = () => {
  if (cachedCfg !== undefined) return cachedCfg;
  try {
    const t = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))?.timeouts;
    if (typeof t?.adapter_ms?.default !== 'number') throw new Error('missing adapter_ms');
    const roleWaitMs = typeof t?.role_map_wait_ms?.default === 'number' ? t.role_map_wait_ms.default : 0;
    return (cachedCfg = { adapterMs: t.adapter_ms.default, roleWaitMs });
  } catch (e) {
    console.error('bank: config:', e instanceof Error ? e.message : e);
    return (cachedCfg = null);
  }
};
const adapterMs = () => adapterCfg()?.adapterMs ?? null;
// Async (never execFileSync: opencode awaits hooks, a sync call blocks every session). `input` (optional) goes to stdin as JSON. Errors: log, return ''.
const dispatched = () => process.env.BANK_DISPATCH === '1'; // Orca-dispatched session marker, set with `opencode --standalone`; read per call so tests can set it
const bank = (cwd, input, ...a) => {
  const c0 = adapterCfg();
  if (c0 === null) return Promise.resolve('');
  const extraWait = a[0] === 'context' && a[1] === 'role' && process.env.ORCA_AGENT_LAUNCH ? (Number(process.env.BANK_ROLE_MAP_WAIT_MS) || c0.roleWaitMs) : 0;
  const timeout = (Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || c0.adapterMs) + extraWait;
  return new Promise(ok => { const c = execFile('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', timeout }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); }); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(input)); });
};

// BANK_DUMP_EVENTS=<dir>: write every hook input, stream event and session.get reply this adapter sees to <dir>/<n>-<kind>.json,
// so adapters/opencode/bank.test.mjs can replay recorded events instead of hand-built payloads. Off when unset; a write error never reaches opencode.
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
  } catch (e) { console.error('bank: session pid:', e.message); return false; }
};

// Guard engine helpers (before-tool and after-tool moments).
const canonTool = name => /^(shell|bash)$/i.test(name) ? 'Bash' : String(name).replace(/^./, c => c.toUpperCase());
const canonInput = input => Object.fromEntries(Object.entries(input ?? {}).map(([k, v]) => [k.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), v]));
const resourceOf = (tool, input) => tool === 'Bash' ? input?.command : (input?.filePath ?? input?.path ?? input?.file_path);
// reply text -> {kind:'block'|'none', text, context?, systemMessage?}
const verdictOf = out => { let r; try { r = JSON.parse(out); } catch { return { kind: 'none' }; } const h = r?.hookSpecificOutput;
  const sys = typeof r?.systemMessage === 'string' && r.systemMessage ? r.systemMessage : undefined;
  const d = h?.permissionDecision ?? (r?.decision === 'block' ? 'deny' : undefined), text = h?.permissionDecisionReason ?? r?.reason ?? 'guard: blocked (no reason given)';
  const context = typeof h?.additionalContext === 'string' && h.additionalContext ? h.additionalContext : undefined;
  return { kind: d === 'deny' ? 'block' : 'none', text, ...(context ? { context } : {}), ...(sys ? { systemMessage: sys } : {}) }; };
// Failed call marker, probed 2026-11-07 on the shell tool: execute.after status stays 'completed', a failing call has result.metadata.exit = 1 (passing: 0). Other tools carry no exit: not probed.
const isErrorResult = e => Number.isFinite(e?.result?.metadata?.exit) && e.result.metadata.exit !== 0;

// Detached fire-and-forget child, never awaited; a spawn failure is logged under `prefix` and never stops the caller. The prefix is a whole message ('bank: curate:'), never a bare command name: structure[hotpath] reads every quoted command name in this file as a hot command.
const detach = (prefix, args, opts) => {
  try {
    const c = spawn('node', args, { detached: true, stdio: 'ignore', ...opts });
    c.on('error', e => console.error(prefix, e.message));
    c.unref();
  } catch (e) { console.error(prefix, e.message); }
};

// Per-server state shared by the hooks, and the helpers over it.
// ponytail: Maps live as long as the server (a few KB per session); upgrade: drop entries on session delete.
// ponytail: a session that runs /curate sees the old backlog until a new session or compaction.
function newWorld(ctx) {
  const W = { ctx, sessions: new Map(), pendingSessions: new Map(), sys: new Map(), guards: new Map(), lastTokens: new Map(), verdicts: new Map(), subStarted: new Set(), bgStarted: new Set(), stubbed: new Set(), lastPid: null };
  const recordSessionPid = (sid, cwd) => {
    const bankDir = bankRoot();
    if (!sid || !cwd || !bankDir) return;
    if (W.lastPid && W.lastPid.bankDir === bankDir && W.lastPid.sid === sid && W.lastPid.cwd === cwd) return;
    if (writeSessionPid(sid, cwd, bankDir)) W.lastPid = { bankDir, sid, cwd };
  };
  // A guard's failure notice goes to stderr only, never into the session: opencode has no user-only channel (no toast API; a synthetic message is read by the model, probed 2026-11-14 on 2.2.6), and the owner chose audit-only (signals) over a notice the model reads.
  W.tell = text => console.error('bank: guard:', text);
  const resolveRole = async (cwd, sid) => {
    if (!process.env.ORCA_TERMINAL_HANDLE) return null;
    try {
      const out = await bank(cwd, undefined, 'context', 'role', '--session', sid);
      return out ? JSON.parse(out) : null;
    } catch { return null; }
  };
  // One server can serve many dirs: use the session's own directory. Not cached on failure, so a lookup error retries.
  W.session = (sid, { writePid = true } = {}) => {
    const cached = W.sessions.get(sid);
    if (cached) {
      if (writePid && !cached.subagent) recordSessionPid(sid, cached.dir);
      return Promise.resolve(cached);
    }
    const pending = W.pendingSessions.get(sid);
    if (pending) return pending;
    const p = (async () => {
      try {
        const res = await ctx.session.get({ sessionID: sid }), d = res?.location?.directory;
        dump('session.get', res);
        if (d) {
          let s;
          if (res.parentID) {
            s = { dir: d, child: true, topLevel: false, subagent: true, agent: res.agent };
          } else if (process.env.ORCA_TERMINAL_HANDLE) {
            const r = await resolveRole(d, sid);
            const worker = Boolean(r?.hit && r.mode === 'worker');
            s = { dir: d, child: worker, topLevel: worker, subagent: false, agent: worker ? (r.role || res.agent) : res.agent };
          } else {
            s = { dir: d, child: dispatched(), topLevel: dispatched(), subagent: false, agent: res.agent };
          }
          W.sessions.set(sid, s);
          if (writePid && !s.subagent) recordSessionPid(sid, s.dir);
          return s;
        }
      } catch (e) { console.error('bank: session dir:', e.message); }
      return { dir: ctx.location?.directory || process.cwd(), child: false };
    })();
    W.pendingSessions.set(sid, p);
    return p.finally(() => W.pendingSessions.delete(sid));
  };
  // A child or marked session names itself to the guards: agent_id = its sessionID, agent_type = its agent; the main session sends neither. A marked session with no parentID is a dispatched top-level worker, not a subagent: it also sends top_level_worker so a guard on agent_id can tell it from a child.
  W.who = (sid, s) => s.child ? { agent_id: sid, ...(s.agent ? { agent_type: s.agent } : {}), ...(s.topLevel ? { top_level_worker: true } : {}) } : {};
  // Log stub (pointer for the curator), fire and forget, at every turn end and compaction: log-stub reads the session export, so it removes the stub once a log
  // was written and refreshes signals. v2 has no session.idle; turn end = session.execution.succeeded. Not on session.deleted: its export fails, which would leave a pointer stub.
  W.stub = async (sid, ev) => {
    if (adapterMs() === null) return;
    try {
      const s = await W.session(sid);
      if (s.child) return;
      W.stubbed.add(sid);
      const c = spawn('node', [SCRIPT, 'log-stub'], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      c.on('error', err => console.error('bank: log-stub:', err.message));
      c.stdin.on('error', () => {});
      c.stdin.end(JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: ev }));
      c.unref();
    } catch (e) { console.error('bank: log-stub:', e.message); }
  };
  // One detached child runs each end log-stub (bounded by the adapter budget, then killed) and then `sync --bg`, so the commit holds the closed stub.
  // Not awaited here: opencode exits without waiting for this handler (live run 2026-11-15: an awaited log-stub left `sync` never spawned).
  // Session end = location.shutdown (no sessionID; probed 2026-11-14 on 2.2.6: fires at `opencode run` exit, export still works there): an end event for every main session stubbed in this process, then `sync --bg`.
  const END = "const [s, ms, ...js] = process.argv.slice(1), cp = require('node:child_process'); for (const j of js) cp.spawnSync('node', [s, 'log-stub'], { input: j, stdio: ['pipe', 'ignore', 'ignore'], timeout: Number(ms) }); cp.spawn('node', [s, 'sync', '--bg'], { detached: true, stdio: 'ignore' }).unref();";
  W.end = async () => {
    const ids = [...W.stubbed]; W.stubbed.clear();
    if (adapterMs() === null) return;
    const inputs = [];
    for (const sid of ids) try { const s = await W.session(sid, { writePid: false }); if (!s.child) inputs.push(JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: 'opencode SessionEnd' })); } catch (e) { console.error('bank: log-stub:', e.message); }
    try {
      const c = spawn('node', ['-e', END, SCRIPT, String(Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || adapterMs()), ...inputs], { detached: true, stdio: 'ignore' });
      c.on('error', err => console.error('bank: sync:', err.message));
      c.unref();
    } catch (err) { console.error('bank: sync:', err.message); }
  };
  return W;
}

// Record sessions whose end hook never ran: detached `log-sweep --bg`, never awaited; a spawn failure does not stop setup. (opencode sessions are swept from opencode's own session store.)
function startSweep() {
  if (adapterMs() !== null) detach('bank: log-sweep:', [SCRIPT, 'log-sweep', '--bg']);
}

// Per session start: detached `backlog sync --bg` for the session's project, never awaited. Only once the dir is known and the result is cached (`sessions.has`): a failed lookup retries every call and would respawn; a falsy cwd would spawn in the plugin's own dir, so skip.
// Then detached `curate-bg --quiet` (the gate decides whether a run starts), once per main session ID: the Set outlives a failed lookup that retries. Child sessions spawn nothing (like log-stub).
function startBackground(W, sid, cwd) {
  if (cwd && W.sessions.has(sid) && adapterMs() !== null) detach('bank: backlog sync:', [SCRIPT, 'backlog', 'sync', '--bg'], { cwd });
  if (cwd && W.sessions.has(sid) && !W.sessions.get(sid).child && !W.bgStarted.has(sid) && adapterMs() !== null) {
    W.bgStarted.add(sid);
    detach('bank: curate:', [SCRIPT, 'curate-bg', '--quiet'], { cwd });
    // Weekly audit snapshot (audit spec R6): the command checks audit.snapshot_days and detaches; same once-per-main-session gate.
    detach('bank: audit:', [SCRIPT, 'audit', 'snapshot', '--due', '--bg'], { cwd });
  }
}

// The session's system text, computed once like SessionStart.
async function systemText(W, sid) {
  let t = W.sys.get(sid);
  if (t !== undefined) return t;
  const { dir: cwd, child } = await W.session(sid), worker = child; // failed lookup: child false, full set, uncached, retried
  startBackground(W, sid, cwd);
  // skills-sync output is discarded (never injected); context skills adds the project-skill index.
  const names = ['glossary', 'protocol', 'rules', 'skills', 'index', 'works'];
  const sync = worker ? undefined : bank(cwd, undefined, 'skills-sync');
  const parts = await Promise.all(worker ? [bank(cwd, undefined, 'context', 'subagent', '--cli', 'opencode')] : names.map(c => bank(cwd, undefined, 'context', c, ...(c === 'rules' ? ['--global'] : []))));
  await sync;
  t = parts.filter(Boolean).join('\n\n');
  if (W.sessions.has(sid)) W.sys.set(sid, t); // cache only once the right dir is known
  return t;
}

// subagent-start inject: first request of a child session only (Claude injects once at spawn). Marked before the call so a concurrent or later request never re-runs it; any failure: nothing pushed.
async function subagentStart(W, e) {
  try {
    const s = await W.session(e.sessionID);
    if (s.child && !W.subStarted.has(e.sessionID)) {
      W.subStarted.add(e.sessionID);
      const v = verdictOf(await bank(s.dir, { hook_event_name: 'SubagentStart', session_id: e.sessionID, cwd: s.dir, ...W.who(e.sessionID, s) }, 'guard', 'run', 'subagent-start', '--cli', 'opencode'));
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.context) e.system.push({ type: 'text', text: v.context });
    }
  } catch (err) { console.error('bank: guard:', err.message); }
}

async function hookContext(W) {
  await W.ctx.session.hook('context', async e => {
    dump('hook.context', { sessionID: e.sessionID });
    const t = await systemText(W, e.sessionID);
    if (t) e.system.push({ type: 'text', text: t });
    const g = W.guards.get(e.sessionID);
    if (g) e.system.push({ type: 'text', text: g });
    await subagentStart(W, e);
  });
}

// prompt-submit guards: block throws (the CLI shows UnexpectedStatus: 500 and the reason is lost: recorded limit in docs/spec/memory/guards.md "Recorded CLI limits"), inject appends to the prompt text.
// Empty text, empty reply, bad JSON, timeout, crash: the prompt goes through.
async function hookPrompt(W) {
  await W.ctx.session.hook('prompt', async e => {
    let blocked;
    try {
      const text = e.prompt?.text;
      if (typeof text !== 'string' || !text) return;
      dump('hook.prompt', { sessionID: e.sessionID, prompt: e.prompt });
      const s = await W.session(e.sessionID);
      const v = verdictOf(await bank(s.dir, { hook_event_name: 'UserPromptSubmit', session_id: e.sessionID, cwd: s.dir, prompt: text }, 'guard', 'run', 'prompt-submit', '--cli', 'opencode'));
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.kind === 'block') { blocked = new Error(v.text); throw blocked; }
      if (v.context) e.prompt.text = text + '\n\n' + v.context;
    } catch (err) { if (err === blocked && blocked) throw err; console.error('bank: guard:', err.message); }
  });
}

// Guards: git-guard (ADR 0038) and `bank guard run before-tool --cli opencode` run in parallel on every tool call; git-guard's deny is thrown first, else the guard verdict applies.
// block: throw (blocks the call, the reason reaches the model); the verdict is also cached so permission.evaluate can deny a call whose throw was swallowed upstream.
// Allow, empty, bad JSON, timeout, crash: the call proceeds. Only block is cached and thrown; there is no ask kind.
// Routed moments: prompt-submit (block, inject), before-tool (block), after-tool (inject), subagent-start (inject, first context call of a child). Not routed: pre-compact (a throw kills the run), turn end. Child sessions are guarded too.
// Event shape { tool, sessionID, input } from the opencode 2.1.0 binary (`trigger("tool","execute.before",{tool,sessionID,agent,messageID,id,input})`; the adapter reads `agent` from `session.get`, not the event); the bash tool is `shell` there.
async function hookBeforeTool(W) {
  await W.ctx.tool.hook('execute.before', async e => {
    let blocked;
    try {
      const tool = canonTool(e.tool), input = e.input ?? {};
      if (tool === 'Bash' && (typeof input.command !== 'string' || !input.command)) return;
      dump('hook.tool.execute.before', { tool: e.tool, sessionID: e.sessionID, input: e.input });
      const s = await W.session(e.sessionID), cwd = s.dir;
      W.verdicts.delete(e.sessionID);
      const [gitOut, guardOut] = await Promise.all([
        tool === 'Bash' ? bank(undefined, { tool_name: 'Bash', tool_input: { command: input.command }, cwd }, 'git-guard') : '',
        bank(cwd, { hook_event_name: 'PreToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), ...W.who(e.sessionID, s) }, 'guard', 'run', 'before-tool', '--cli', 'opencode'),
      ]);
      let d; try { d = JSON.parse(gitOut)?.hookSpecificOutput; } catch {}
      if (d?.permissionDecision === 'deny') { blocked = new Error(d.permissionDecisionReason ?? 'git-guard: denied'); throw blocked; }
      const v = verdictOf(guardOut);
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.kind !== 'block') return;
      W.verdicts.set(e.sessionID, { tool, resource: resourceOf(tool, input), ...v });
      blocked = new Error(v.text); throw blocked;
    } catch (err) { if (err === blocked && blocked) throw err; console.error('bank: guard:', err.message); }
  });
}

// after-tool inject: only after a successful call (errors skipped: Claude PostToolUse fires on success only). The context joins the tool result the model reads next.
async function hookAfterTool(W) {
  await W.ctx.tool.hook('execute.after', async e => {
    try {
      if (isErrorResult(e) || !Array.isArray(e.result?.content)) return;
      const tool = canonTool(e.tool), input = e.input ?? {};
      if (tool === 'Bash' && (typeof input.command !== 'string' || !input.command)) return;
      dump('hook.tool.execute.after', { tool: e.tool, sessionID: e.sessionID, input: e.input, status: e.status, result: e.result });
      const s = await W.session(e.sessionID), cwd = s.dir;
      const tool_response = e.result.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
      const v = verdictOf(await bank(cwd, { hook_event_name: 'PostToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), tool_response, ...W.who(e.sessionID, s) }, 'guard', 'run', 'after-tool', '--cli', 'opencode'));
      if (v.systemMessage) W.tell(v.systemMessage);
      if (v.context) e.result.content.push({ type: 'text', text: v.context });
    } catch (err) { console.error('bank: guard:', err.message); }
  });
}

// Deny path: apply the verdict cached by execute.before to the matching permission call (opencode hooks mutate their input; the return is ignored). Spawns nothing.
async function hookPermission(W) {
  await W.ctx.permission.hook('evaluate', async e => {
    dump('hook.permission.evaluate', { sessionID: e.sessionID, action: e.action, resources: e.resources, effect: e.effect });
    const v = W.verdicts.get(e.sessionID);
    if (!v || canonTool(e.action) !== v.tool || !(e.resources ?? []).includes(v.resource)) return;
    W.verdicts.delete(e.sessionID);
    e.effect = 'deny';
    e.message = v.text;
  });
}

async function hookCompaction(W) {
  await W.ctx.session.hook('compaction', async e => {
    dump('hook.compaction', { sessionID: e.sessionID });
    W.guards.delete(e.sessionID); W.lastTokens.delete(e.sessionID); W.sys.delete(e.sessionID); // re-read rules + claimed item, like Claude Code SessionStart:compact
    await W.stub(e.sessionID, 'opencode compaction');
  });
}

// ponytail: assumes ctx.event.subscribe() is an async iterable (verified 2.0.26 by probe); the stream ends at shutdown.
// Own subscription: the turn-end loop below awaits context-check, and the process exits soon after shutdown, so a queued shutdown event would be lost.
// Sessions are noted here, at receipt: the turn-end stub of the last turn may not have run yet when shutdown arrives (live run: 20 ms apart).
function watchShutdown(W) {
  (async () => { for await (const e of W.ctx.event.subscribe()) {
    if (e.type === 'session.execution.succeeded') W.stubbed.add(e.properties?.sessionID || e.data?.sessionID);
    if (e.type === 'location.shutdown') { dump('event.location.shutdown', e); await W.end(); }
  } })().catch(err => console.error('bank: events:', err.message));
}

function watchTurns(W) {
  (async () => { for await (const e of W.ctx.event.subscribe()) {
    const sid = e.properties?.sessionID || e.data?.sessionID;
    if (!sid) continue;
    dump('event.' + e.type, e);
    // Context guard: keep the last step's context size; check once per turn (like Claude's UserPromptSubmit), not per step.
    // bin/feature/context-check.mjs owns the threshold and the turn nudge; each turn's reply replaces the system-prompt entry, so a nudge or warning lasts one turn.
    const tok = e.data?.tokens || e.properties?.tokens;
    if (e.type === 'session.step.ended' && tok) W.lastTokens.set(sid, (tok.input || 0) + (tok.cache?.read || 0) + (tok.cache?.write || 0));
    if (e.type === 'session.created' || e.type === 'session.execution.started') { await W.session(sid); continue; }
    if (e.type !== 'session.execution.succeeded') continue;
    const s = await W.session(sid);
    if (!s.child) {
      let res; try { res = JSON.parse(await bank(s.dir, { hook_event_name: 'opencode', session_id: sid, cwd: s.dir, tokens: W.lastTokens.get(sid) }, 'context-check')); } catch {}
      const extra = res?.hookSpecificOutput?.additionalContext;
      if (extra) W.guards.set(sid, extra); else W.guards.delete(sid);
    }
    await W.stub(sid, 'opencode ' + e.type);
  } })().catch(err => console.error('bank: events:', err.message));
}

// opencode v2 (verified 2.0.26): default `{ id, setup }`; v1 hooks are never called.
async function setup(ctx) {
  startSweep();
  const W = newWorld(ctx);
  await hookContext(W);
  await hookPrompt(W);
  await hookBeforeTool(W);
  await hookAfterTool(W);
  await hookPermission(W);
  await hookCompaction(W);
  watchShutdown(W);
  watchTurns(W);
}

export default { id: 'memory-bank', setup };
