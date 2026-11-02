// opencode adapter for the memory bank (docs/spec/memory/adapters.md#opencode). `.js`, not `.mjs`: opencode auto-loads only .js/.ts.
// Same script as Claude Code: glossary + protocol (once, first) + rules (incl. global) + claimed backlog item + backlog list + nudge + INDEX go into the system prompt.
import { spawn, execFile } from 'node:child_process';
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// realpath: the plugin is symlinked into opencode's plugin dir; the script sits in the same bank checkout.
const SCRIPT = fileURLToPath(new URL('../../bin/bank.mjs', 'file://' + realpathSync(fileURLToPath(import.meta.url))));
// Async (never execFileSync: opencode awaits hooks, a sync call blocks every session). `input` (optional) goes to stdin as JSON. Errors: log, return ''.
// `context rules` prints bank/infra/roots.mjs NO_BANK on stdout (exit 0) when the bank is missing; that is a notice for a terminal, never prompt context (process boundary: match its fixed prefix, no import).
const NO_BANK_PREFIX = 'bank: no bank at ';
const bank = (cwd, input, ...a) => new Promise(ok => { const c = execFile('node', [SCRIPT, ...a], { cwd, encoding: 'utf8', timeout: Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || 5000 }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); }); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(input)); });

// BANK_DUMP_EVENTS=<dir>: write every hook input, stream event and session.get reply this adapter sees to <dir>/<n>-<kind>.json,
// so adapters/opencode/bank.test.mjs can replay recorded events instead of hand-built payloads. Off when unset; a write error never reaches opencode.
const dumpTo = process.env.BANK_DUMP_EVENTS;
const dump = (kind, data) => {
  if (!dumpTo) return;
  try { mkdirSync(dumpTo, { recursive: true }); writeFileSync(join(dumpTo, `${String(readdirSync(dumpTo).length + 1).padStart(3, '0')}-${kind}.json`), JSON.stringify({ kind, data }, null, 2)); } catch (e) { console.error('bank: dump:', e.message); }
};

// opencode v2 (verified 2.0.26): default `{ id, setup }`; v1 hooks are never called.
async function setup(ctx) {
  // Record sessions whose end hook never ran: detached `log-sweep --bg`, never awaited; a spawn failure does not stop setup. (opencode sessions are not swept: its source has no list().)
  try {
    const c = spawn('node', [SCRIPT, 'log-sweep', '--bg'], { detached: true, stdio: 'ignore' });
    c.on('error', e => console.error('bank: log-sweep:', e.message));
    c.unref();
  } catch (e) { console.error('bank: log-sweep:', e.message); }
  // Per session: cwd, system text (computed once, like SessionStart).
  // ponytail: Maps live as long as the server (a few KB per session); upgrade: drop entries on session delete.
  // ponytail: a session that runs /curate sees the old backlog until a new session or compaction.
  const sessions = new Map(), sys = new Map(), guards = new Map(), lastTokens = new Map();
  // One server can serve many dirs: use the session's own directory. Not cached on failure, so a lookup error retries.
  const session = async sid => {
    let s = sessions.get(sid);
    if (s) return s;
    try {
      const res = await ctx.session.get({ sessionID: sid }), d = res?.location?.directory;
      dump('session.get', res);
      if (d) { s = { dir: d, child: !!res.parentID }; sessions.set(sid, s); return s; }
    } catch (e) { console.error('bank: session dir:', e.message); }
    return { dir: ctx.location?.directory || process.cwd(), child: false };
  };
  const dir = async sid => (await session(sid)).dir;
  await ctx.session.hook('context', async e => {
    dump('hook.context', { sessionID: e.sessionID });
    let t = sys.get(e.sessionID);
    if (t === undefined) {
      const cwd = await dir(e.sessionID);
      // skills-sync output is discarded (never injected); context skills adds the project-skill index.
      const [glossary, protocol, rules, works, index, skills] = await Promise.all([bank(cwd, undefined, 'context', 'glossary'), bank(cwd, undefined, 'context', 'protocol'), bank(cwd, undefined, 'context', 'rules', '--global'), bank(cwd, undefined, 'context', 'works'), bank(cwd, undefined, 'context', 'index'), bank(cwd, undefined, 'context', 'skills'), bank(cwd, undefined, 'skills-sync')]);
      t = [glossary, protocol, rules, works, index, skills].filter(x => x && !x.startsWith(NO_BANK_PREFIX)).join('\n\n');
      if (sessions.has(e.sessionID)) sys.set(e.sessionID, t); // cache only once the right dir is known
    }
    if (t) e.system.push({ type: 'text', text: t });
    const g = guards.get(e.sessionID);
    if (g) e.system.push({ type: 'text', text: g });
  });
  // Git guard (ADR 0038, same as Claude Code PreToolUse and pi tool_call): on the bash tool (`shell` in opencode 2.1.0), pipe the guard JSON to `bank git-guard`;
  // a deny reply throws, which blocks the call and shows the reason to the model. Allow reply, empty output (bank() maps spawn error and timeout to ''),
  // bad JSON: return, the tool proceeds. Child sessions are guarded too (a subagent can switch the main checkout as well). Reminders (additionalContext) are dropped: no channel.
  // Event shape { tool, sessionID, input } from the opencode 2.1.0 binary (`trigger("tool","execute.before",{tool,sessionID,agent,messageID,id,input})`).
  await ctx.tool.hook('execute.before', async e => {
    if (String(e.tool).toLowerCase() !== 'bash' && String(e.tool).toLowerCase() !== 'shell') return;
    const command = e.input?.command;
    if (typeof command !== 'string' || !command) return;
    dump('hook.tool.execute.before', { tool: e.tool, sessionID: e.sessionID, input: e.input });
    let d; try { d = JSON.parse(await bank(undefined, { tool_name: 'Bash', tool_input: { command }, cwd: await dir(e.sessionID) }, 'git-guard'))?.hookSpecificOutput; } catch { return; }
    if (d?.permissionDecision === 'deny') throw new Error(d.permissionDecisionReason ?? 'git-guard: denied');
  });
  // Pull main after a PR merge (same as Claude Code PostToolUse and pi tool_result): on the bash tool, `bank pull-main` fast-forwards the main checkout; it filters for `gh pr merge` itself.
  // Detached, never awaited: a git pull must not be killed by the adapter timeout and the model needs no reply (no channel for its note). Event shape { tool, sessionID, input, status, result, agent, messageID, id } recorded in adapters/opencode/fixtures/hook.tool.execute.after.json.
  await ctx.tool.hook('execute.after', async e => {
    if (String(e.tool).toLowerCase() !== 'bash' && String(e.tool).toLowerCase() !== 'shell') return;
    const command = e.input?.command;
    if (typeof command !== 'string' || !command) return;
    dump('hook.tool.execute.after', e);
    if (!/\bpr\s+merge\b/.test(command)) return;
    try {
      const c = spawn('node', [SCRIPT, 'pull-main'], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      c.on('error', err => console.error('bank: pull-main:', err.message));
      c.stdin.on('error', () => {});
      c.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: await dir(e.sessionID) }));
      c.unref();
    } catch (err) { console.error('bank: pull-main:', err.message); }
  });
  // Log stub (pointer for the curator), fire and forget, at every turn end and compaction: log-stub reads the session export, so it removes the stub once a log
  // was written and refreshes signals. v2 has no session.idle; turn end = session.execution.succeeded. Not on session.deleted: its export fails, which would leave a pointer stub.
  const stub = async (sid, ev) => {
    try {
      const s = await session(sid);
      if (s.child) return;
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
  (async () => { for await (const e of ctx.event.subscribe()) {
    const sid = e.properties?.sessionID || e.data?.sessionID;
    if (!sid) continue;
    dump('event.' + e.type, e);
    // Context guard: keep the last step's context size; check once per turn (like Claude's UserPromptSubmit), not per step.
    // CTX_WARN in bin/feature/context-guard.mjs owns the threshold; the warning stays in the system prompt (stable, cache-friendly) until compaction.
    const tok = e.data?.tokens || e.properties?.tokens;
    if (e.type === 'session.step.ended' && tok) lastTokens.set(sid, (tok.input || 0) + (tok.cache?.read || 0) + (tok.cache?.write || 0));
    if (e.type !== 'session.execution.succeeded') continue;
    if (lastTokens.has(sid) && !guards.has(sid) && !(await session(sid)).child) {
      let res; try { res = JSON.parse(await bank(undefined, { hook_event_name: 'opencode', session_id: sid, tokens: lastTokens.get(sid) }, 'context-guard')); } catch {}
      const extra = res?.hookSpecificOutput?.additionalContext;
      if (extra) guards.set(sid, extra);
    }
    await stub(sid, 'opencode ' + e.type);
  } })().catch(err => console.error('bank: events:', err.message));
}

export default { id: 'memory-bank', setup };
