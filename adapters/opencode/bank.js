// opencode adapter for the memory bank (docs/spec/memory/adapters.md "Terms" and "Parity"). `.js`, not `.mjs`: opencode auto-loads only .js/.ts.
// Per session start the context hook also spawns a detached `backlog sync --bg` in the session dir.
// Same script as Claude Code: glossary + protocol (once, first) + rules (incl. global) + skills + INDEX + works go into the system prompt. A child (worker) session, or a session in a process marked by `dispatched()` (Orca dispatch), gets the subagent group: `context subagent`.
import { spawn, execFile } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// realpath: the plugin is symlinked into opencode's plugin dir; the script sits in the same bank checkout.
const SCRIPT = fileURLToPath(new URL('../../bin/bank.mjs', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
const CONFIG_PATH = fileURLToPath(new URL('../../config/defaults.json', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
let cachedMs;
const adapterMs = () => {
  if (cachedMs !== undefined) return cachedMs;
  try {
    const ms = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))?.timeouts?.adapter_ms?.default;
    if (typeof ms !== 'number') throw new Error('missing adapter_ms');
    return (cachedMs = ms);
  } catch (e) {
    console.error('bank: config:', e instanceof Error ? e.message : e);
    return (cachedMs = null);
  }
};
// Async (never execFileSync: opencode awaits hooks, a sync call blocks every session). `input` (optional) goes to stdin as JSON. Errors: log, return ''.
// `context rules` prints bank/infra/roots.mjs NO_BANK on stdout (exit 0) when the bank is missing; that is a notice for a terminal, never prompt context (process boundary: match its fixed prefix, no import).
const NO_BANK_PREFIX = 'bank: no bank at ';
const dispatched = () => process.env.BANK_DISPATCH === '1'; // Orca-dispatched session marker, set with `opencode --standalone`; read per call so tests can set it
const bank = (cwd, input, ...a) => { const ms = adapterMs(); if (ms === null) return Promise.resolve(''); return new Promise(ok => { const c = execFile('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', timeout: Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || ms }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); }); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(input)); }); };

// BANK_DUMP_EVENTS=<dir>: write every hook input, stream event and session.get reply this adapter sees to <dir>/<n>-<kind>.json,
// so adapters/opencode/bank.test.mjs can replay recorded events instead of hand-built payloads. Off when unset; a write error never reaches opencode.
const dumpTo = process.env.BANK_DUMP_EVENTS;
const dump = (kind, data) => {
  if (!dumpTo) return;
  try { mkdirSync(dumpTo, { recursive: true }); writeFileSync(join(dumpTo, `${String(readdirSync(dumpTo).length + 1).padStart(3, '0')}-${kind}.json`), JSON.stringify({ kind, data }, null, 2)); } catch (e) { console.error('bank: dump:', e.message); }
};

// Guard engine helpers (before-tool and after-tool moments). verdictOf is duplicated in adapters/pi/bank.ts on purpose (process boundary: no shared import between single-file adapters); keep them identical.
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

// opencode v2 (verified 2.0.26): default `{ id, setup }`; v1 hooks are never called.
async function setup(ctx) {
  // Record sessions whose end hook never ran: detached `log-sweep --bg`, never awaited; a spawn failure does not stop setup. (opencode sessions are swept from opencode's own session store.)
  if (adapterMs() !== null) try {
    const c = spawn('node', [SCRIPT, 'log-sweep', '--bg'], { detached: true, stdio: 'ignore' });
    c.on('error', e => console.error('bank: log-sweep:', e.message));
    c.unref();
  } catch (e) { console.error('bank: log-sweep:', e.message); }
  // Per session: cwd, system text (computed once, like SessionStart).
  // ponytail: Maps live as long as the server (a few KB per session); upgrade: drop entries on session delete.
  // ponytail: a session that runs /curate sees the old backlog until a new session or compaction.
  const sessions = new Map(), sys = new Map(), guards = new Map(), lastTokens = new Map(), verdicts = new Map(), subStarted = new Set(), bgStarted = new Set(), stubbed = new Set();
  // A guard's systemMessage goes into the session as a described synthetic message: plugin stderr reaches neither `opencode run` output nor the user (probed 2026-11-14, 2.2.6), and the plugin ctx has no toast API.
  const tell = async (sid, text) => {
    try { await ctx.session.synthetic({ sessionID: sid, text, description: 'bank guard', delivery: 'steer', resume: false }); }
    catch (err) { console.error(text); console.error('bank: tell:', err.message); }
  };
  // One server can serve many dirs: use the session's own directory. Not cached on failure, so a lookup error retries.
  const session = async sid => {
    let s = sessions.get(sid);
    if (s) return s;
    try {
      const res = await ctx.session.get({ sessionID: sid }), d = res?.location?.directory;
      dump('session.get', res);
      if (d) { s = { dir: d, child: !!res.parentID || dispatched(), topLevel: !res.parentID && dispatched(), agent: res.agent }; sessions.set(sid, s); return s; }
    } catch (e) { console.error('bank: session dir:', e.message); }
    return { dir: ctx.location?.directory || process.cwd(), child: false };
  };
  // A child or marked session names itself to the guards: agent_id = its sessionID, agent_type = its agent; the main session sends neither. A marked session with no parentID is a dispatched top-level worker, not a subagent: it also sends top_level_worker so a guard on agent_id can tell it from a child.
  const who = (sid, s) => s.child ? { agent_id: sid, ...(s.agent ? { agent_type: s.agent } : {}), ...(s.topLevel ? { top_level_worker: true } : {}) } : {};
  await ctx.session.hook('context', async e => {
    dump('hook.context', { sessionID: e.sessionID });
    let t = sys.get(e.sessionID);
    if (t === undefined) {
      const { dir: cwd, child } = await session(e.sessionID), worker = child; // failed lookup: child false, full set, uncached, retried
      // Per session start: detached `backlog sync --bg` for the session's project, never awaited. Only once the dir is known and the result is cached (`sessions.has`): a failed lookup retries every call and would respawn; a falsy cwd would spawn in the plugin's own dir, so skip.
      if (cwd && sessions.has(e.sessionID) && adapterMs() !== null) try {
        const c = spawn('node', [SCRIPT, 'backlog', 'sync', '--bg'], { cwd, detached: true, stdio: 'ignore' });
        c.on('error', err => console.error('bank: backlog sync:', err.message));
        c.unref();
      } catch (err) { console.error('bank: backlog sync:', err.message); }
      // Per session start: detached `curate-bg --quiet` (the gate decides whether a run starts), once per main session ID: the Set outlives a failed lookup that retries. Child sessions spawn nothing (like log-stub).
      if (cwd && sessions.has(e.sessionID) && !sessions.get(e.sessionID).child && !bgStarted.has(e.sessionID) && adapterMs() !== null) {
        bgStarted.add(e.sessionID);
        try {
          const c = spawn('node', [SCRIPT, 'curate-bg', '--quiet'], { cwd, detached: true, stdio: 'ignore' });
          c.on('error', err => console.error('bank: curate:', err.message));
          c.unref();
        } catch (err) { console.error('bank: curate:', err.message); }
      }
      // skills-sync output is discarded (never injected); context skills adds the project-skill index.
      const names = ['glossary', 'protocol', 'rules', 'skills', 'index', 'works'];
      const sync = worker ? undefined : bank(cwd, undefined, 'skills-sync');
      const parts = await Promise.all(worker ? [bank(cwd, undefined, 'context', 'subagent', '--cli', 'opencode')] : names.map(c => bank(cwd, undefined, 'context', c, ...(c === 'rules' ? ['--global'] : []))));
      await sync;
      t = parts.filter(x => x && !x.startsWith(NO_BANK_PREFIX)).join('\n\n');
      if (sessions.has(e.sessionID)) sys.set(e.sessionID, t); // cache only once the right dir is known
    }
    if (t) e.system.push({ type: 'text', text: t });
    const g = guards.get(e.sessionID);
    if (g) e.system.push({ type: 'text', text: g });
    // subagent-start inject: first request of a child session only (Claude injects once at spawn). Marked before the call so a concurrent or later request never re-runs it; any failure: nothing pushed.
    try {
      const s = await session(e.sessionID);
      if (s.child && !subStarted.has(e.sessionID)) {
        subStarted.add(e.sessionID);
        const v = verdictOf(await bank(s.dir, { hook_event_name: 'SubagentStart', session_id: e.sessionID, cwd: s.dir, ...who(e.sessionID, s) }, 'guard', 'run', 'subagent-start', '--cli', 'opencode'));
        if (v.systemMessage) await tell(e.sessionID, v.systemMessage);
        if (v.context) e.system.push({ type: 'text', text: v.context });
      }
    } catch (err) { console.error('bank: guard:', err.message); }
  });
  // prompt-submit guards: block throws (the CLI shows UnexpectedStatus: 500 and the reason is lost: recorded limit in docs/spec/memory/guards.md "Recorded CLI limits"), inject appends to the prompt text.
  // Empty text, empty reply, bad JSON, timeout, crash: the prompt goes through.
  await ctx.session.hook('prompt', async e => {
    let blocked;
    try {
      const text = e.prompt?.text;
      if (typeof text !== 'string' || !text) return;
      dump('hook.prompt', { sessionID: e.sessionID, prompt: e.prompt });
      const s = await session(e.sessionID);
      const v = verdictOf(await bank(s.dir, { hook_event_name: 'UserPromptSubmit', session_id: e.sessionID, cwd: s.dir, prompt: text }, 'guard', 'run', 'prompt-submit', '--cli', 'opencode'));
      if (v.systemMessage) await tell(e.sessionID, v.systemMessage);
      if (v.kind === 'block') { blocked = new Error(v.text); throw blocked; }
      if (v.context) e.prompt.text = text + '\n\n' + v.context;
    } catch (err) { if (err === blocked && blocked) throw err; console.error('bank: guard:', err.message); }
  });
  // Guards: git-guard (ADR 0038) and `bank guard run before-tool --cli opencode` run in parallel on every tool call; git-guard's deny is thrown first, else the guard verdict applies.
  // block: throw (blocks the call, the reason reaches the model); the verdict is also cached so permission.evaluate can deny a call whose throw was swallowed upstream.
  // Allow, empty, bad JSON, timeout, crash: the call proceeds. Only block is cached and thrown; there is no ask kind.
  // Routed moments: prompt-submit (block, inject), before-tool (block), after-tool (inject), subagent-start (inject, first context call of a child). Not routed: pre-compact (a throw kills the run), turn end. Child sessions are guarded too.
  // Event shape { tool, sessionID, input } from the opencode 2.1.0 binary (`trigger("tool","execute.before",{tool,sessionID,agent,messageID,id,input})`; the adapter reads `agent` from `session.get`, not the event); the bash tool is `shell` there.
  await ctx.tool.hook('execute.before', async e => {
    let blocked;
    try {
      const tool = canonTool(e.tool), input = e.input ?? {};
      if (tool === 'Bash' && (typeof input.command !== 'string' || !input.command)) return;
      dump('hook.tool.execute.before', { tool: e.tool, sessionID: e.sessionID, input: e.input });
      const s = await session(e.sessionID), cwd = s.dir;
      verdicts.delete(e.sessionID);
      const [gitOut, guardOut] = await Promise.all([
        tool === 'Bash' ? bank(undefined, { tool_name: 'Bash', tool_input: { command: input.command }, cwd }, 'git-guard') : '',
        bank(cwd, { hook_event_name: 'PreToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), ...who(e.sessionID, s) }, 'guard', 'run', 'before-tool', '--cli', 'opencode'),
      ]);
      let d; try { d = JSON.parse(gitOut)?.hookSpecificOutput; } catch {}
      if (d?.permissionDecision === 'deny') { blocked = new Error(d.permissionDecisionReason ?? 'git-guard: denied'); throw blocked; }
      const v = verdictOf(guardOut);
      if (v.systemMessage) await tell(e.sessionID, v.systemMessage);
      if (v.kind !== 'block') return;
      verdicts.set(e.sessionID, { tool, resource: resourceOf(tool, input), ...v });
      blocked = new Error(v.text); throw blocked;
    } catch (err) { if (err === blocked && blocked) throw err; console.error('bank: guard:', err.message); }
  });
  // after-tool inject: only after a successful call (errors skipped: Claude PostToolUse fires on success only). The context joins the tool result the model reads next.
  await ctx.tool.hook('execute.after', async e => {
    try {
      if (isErrorResult(e) || !Array.isArray(e.result?.content)) return;
      const tool = canonTool(e.tool), input = e.input ?? {};
      if (tool === 'Bash' && (typeof input.command !== 'string' || !input.command)) return;
      dump('hook.tool.execute.after', { tool: e.tool, sessionID: e.sessionID, input: e.input, status: e.status, result: e.result });
      const s = await session(e.sessionID), cwd = s.dir;
      const tool_response = e.result.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
      const v = verdictOf(await bank(cwd, { hook_event_name: 'PostToolUse', session_id: e.sessionID, cwd, tool_name: tool, tool_input: canonInput(input), tool_response, ...who(e.sessionID, s) }, 'guard', 'run', 'after-tool', '--cli', 'opencode'));
      if (v.systemMessage) await tell(e.sessionID, v.systemMessage);
      if (v.context) e.result.content.push({ type: 'text', text: v.context });
    } catch (err) { console.error('bank: guard:', err.message); }
  });
  // Deny path: apply the verdict cached by execute.before to the matching permission call (opencode hooks mutate their input; the return is ignored). Spawns nothing.
  await ctx.permission.hook('evaluate', async e => {
    dump('hook.permission.evaluate', { sessionID: e.sessionID, action: e.action, resources: e.resources, effect: e.effect });
    const v = verdicts.get(e.sessionID);
    if (!v || canonTool(e.action) !== v.tool || !(e.resources ?? []).includes(v.resource)) return;
    verdicts.delete(e.sessionID);
    e.effect = 'deny';
    e.message = v.text;
  });
  // Log stub (pointer for the curator), fire and forget, at every turn end and compaction: log-stub reads the session export, so it removes the stub once a log
  // was written and refreshes signals. v2 has no session.idle; turn end = session.execution.succeeded. Not on session.deleted: its export fails, which would leave a pointer stub.
  // Session end = location.shutdown (no sessionID; probed 2026-11-14 on 2.2.6: fires at `opencode run` exit, export still works there): an end event for every main session stubbed in this process, then `sync --bg`.
  const stub = async (sid, ev) => {
    if (adapterMs() === null) return;
    try {
      const s = await session(sid);
      if (s.child) return;
      stubbed.add(sid);
      const c = spawn('node', [SCRIPT, 'log-stub'], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      c.on('error', err => console.error('bank: log-stub:', err.message));
      c.stdin.on('error', () => {});
      c.stdin.end(JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: ev }));
      c.unref();
    } catch (e) { console.error('bank: log-stub:', e.message); }
  };
  await ctx.session.hook('compaction', async e => {
    dump('hook.compaction', { sessionID: e.sessionID });
    guards.delete(e.sessionID); lastTokens.delete(e.sessionID); sys.delete(e.sessionID); // re-read rules + claimed item, like Claude Code SessionStart:compact
    await stub(e.sessionID, 'opencode compaction');
  });
  // ponytail: assumes ctx.event.subscribe() is an async iterable (verified 2.0.26 by probe); the stream ends at shutdown.
  // One detached child runs each end log-stub (bounded by the adapter budget, then killed) and then `sync --bg`, so the commit holds the closed stub.
  // Not awaited here: opencode exits without waiting for this handler (live run 2026-11-15: an awaited log-stub left `sync` never spawned).
  const END = "const [s, ms, ...js] = process.argv.slice(1), cp = require('node:child_process'); for (const j of js) cp.spawnSync('node', [s, 'log-stub'], { input: j, stdio: ['pipe', 'ignore', 'ignore'], timeout: Number(ms) }); cp.spawn('node', [s, 'sync', '--bg'], { detached: true, stdio: 'ignore' }).unref();";
  const end = async () => {
    const ids = [...stubbed]; stubbed.clear();
    if (adapterMs() === null) return;
    const inputs = [];
    for (const sid of ids) try { const s = await session(sid); if (!s.child) inputs.push(JSON.stringify({ session_id: sid, cwd: s.dir, hook_event_name: 'opencode SessionEnd' })); } catch (e) { console.error('bank: log-stub:', e.message); }
    try {
      const c = spawn('node', ['-e', END, SCRIPT, String(Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || adapterMs()), ...inputs], { detached: true, stdio: 'ignore' });
      c.on('error', err => console.error('bank: sync:', err.message));
      c.unref();
    } catch (err) { console.error('bank: sync:', err.message); }
  };
  // Own subscription: the turn-end loop below awaits context-check, and the process exits soon after shutdown, so a queued shutdown event would be lost.
  // Sessions are noted here, at receipt: the turn-end stub of the last turn may not have run yet when shutdown arrives (live run: 20 ms apart).
  (async () => { for await (const e of ctx.event.subscribe()) {
    if (e.type === 'session.execution.succeeded') stubbed.add(e.properties?.sessionID || e.data?.sessionID);
    if (e.type === 'location.shutdown') { dump('event.location.shutdown', e); await end(); }
  } })().catch(err => console.error('bank: events:', err.message));
  (async () => { for await (const e of ctx.event.subscribe()) {
    const sid = e.properties?.sessionID || e.data?.sessionID;
    if (!sid) continue;
    dump('event.' + e.type, e);
    // Context guard: keep the last step's context size; check once per turn (like Claude's UserPromptSubmit), not per step.
    // context.warn_tokens in bin/feature/context-check.mjs owns the threshold; the warning stays in the system prompt (stable, cache-friendly) until compaction.
    const tok = e.data?.tokens || e.properties?.tokens;
    if (e.type === 'session.step.ended' && tok) lastTokens.set(sid, (tok.input || 0) + (tok.cache?.read || 0) + (tok.cache?.write || 0));
    if (e.type !== 'session.execution.succeeded') continue;
    if (lastTokens.has(sid) && !guards.has(sid) && !(await session(sid)).child) {
      let res; try { res = JSON.parse(await bank(undefined, { hook_event_name: 'opencode', session_id: sid, tokens: lastTokens.get(sid) }, 'context-check')); } catch {}
      const extra = res?.hookSpecificOutput?.additionalContext;
      if (extra) guards.set(sid, extra);
    }
    await stub(sid, 'opencode ' + e.type);
  } })().catch(err => console.error('bank: events:', err.message));
}

export default { id: 'memory-bank', setup };
