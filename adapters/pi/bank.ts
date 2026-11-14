// pi coding agent adapter for the memory bank (ADR 0038). One user-level TypeScript file spawning
// `node bin/bank.mjs <subcommand>` per event, never importing bank code. Erasable-syntax TS only:
// type imports + annotations (no enums/namespaces); pi loads this from ~/.pi/agent/extensions/.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

// realpath: the extension is symlinked into pi's extensions dir; the script sits in the same bank checkout.
// The resolved file is always <checkout>/adapters/pi/bank.ts (setup.mjs links exactly that path), so three
// dirnames up is the checkout root, home of bin/bank.mjs.
const ROOT: string = dirname(dirname(dirname(realpathSync(fileURLToPath(import.meta.url)))));
const SCRIPT: string = join(ROOT, 'bin', 'bank.mjs');
type AdapterCfg = { adapterMs: number };
let cachedCfg: AdapterCfg | null | undefined;
function adapterCfg(): AdapterCfg | null {
  if (cachedCfg !== undefined) return cachedCfg;
  try {
    const raw = JSON.parse(readFileSync(join(ROOT, 'config', 'defaults.json'), 'utf8'));
    const adapterMs = raw?.timeouts?.adapter_ms?.default;
    if (typeof adapterMs !== 'number') throw new Error('missing adapter_ms');
    return (cachedCfg = { adapterMs });
  } catch (e) {
    console.error('bank: config:', e instanceof Error ? e.message : e);
    return (cachedCfg = null);
  }
}
function timeoutMs(cfg: AdapterCfg): number { return Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || cfg.adapterMs; }
// `context rules` prints bin/infra/roots.mjs NO_BANK on stdout (exit 0) when the bank is missing; that is a notice for a terminal, never prompt context (process boundary: match its fixed prefix, no import).
const NO_BANK_PREFIX = 'bank: no bank at ';

// mirrors bin/infra/roots.mjs BANK (process boundary: no import): $MEMORY_BANK > realpath ~/.config/luna-bank/bank > ~/bank.
// A function, read per call: MEMORY_BANK may change between calls (tests).
function bankPath(): string {
  if (process.env.MEMORY_BANK) return process.env.MEMORY_BANK;
  try { return realpathSync(join(homedir(), '.config', 'luna-bank', 'bank')); } catch { return join(homedir(), 'bank'); }
}

// BANK_DUMP_EVENTS=<dir>: write every pi event this adapter receives (event + the ctx values it reads) to <dir>/<n>-<event>.json,
// so adapters/pi/bank.test.mjs can replay recorded events instead of hand-built payloads. Off when unset; a write error never reaches pi.
export function dumpEvent(dir: string, name: string, event: unknown, ctx: Ctx | undefined): void {
  try {
    mkdirSync(dir, { recursive: true });
    const n = String(readdirSync(dir).length + 1).padStart(3, '0');
    const sm = ctx?.sessionManager;
    const c = { sessionId: sm?.getSessionId?.(), sessionFile: sm?.getSessionFile?.(), usage: ctx?.getContextUsage?.() };
    writeFileSync(join(dir, `${n}-${name}.json`), JSON.stringify({ name, event, ctx: c }, null, 2));
  } catch (e) { console.error('bank: dump:', e instanceof Error ? e.message : e); }
}

type ExecOptions = { timeout: number; cwd?: string };
type ExecResult = { stdout?: string; code?: number };
type PiExec = (command: string, args: string[], options: ExecOptions) => Promise<ExecResult>;
type Ctx = {
  sessionManager: { getSessionId: () => string; getSessionFile?: () => string | undefined };
  getContextUsage?: () => { tokens?: number } | undefined;
  hasUI?: boolean;
  ui?: { notify?: (message: string, type?: string) => void };
};
type BeforeAgentStartEvent = { systemPrompt: string };
type ToolCallEvent = { toolName: string; input?: Record<string, unknown> }; // pi names the field toolName (ToolCallEventBase)
type BlockResult = { block: boolean; reason: string };
type Verdict = { kind: 'block' | 'none'; text: string; context?: string; systemMessage?: string };
type InputEvent = { text: string; images?: unknown[]; source: 'interactive' | 'rpc' | 'extension' };
type ToolResultEvent = { toolName: string; input?: Record<string, unknown>; content: { type: string; text?: string }[]; isError?: boolean };
type ShutdownEvent = { reason?: 'quit' | 'reload' | 'new' | 'resume' | 'fork' };
type CompactEvent = { reason?: 'manual' | 'threshold' | 'overflow' };

// Claude-style tool name for the guard payload: bash (any case, or shell) is Bash, else first letter upper-cased.
const canonTool = (name: string): string => /^(shell|bash)$/i.test(name) ? 'Bash' : name.replace(/^./, c => c.toUpperCase());
// pi names the file key `path`, the canonical payload `file_path`; bash input passes through.
const canonInput = (tool: string, input: Record<string, unknown> | undefined): Record<string, unknown> =>
  tool === 'Bash' || !input ? { ...input } : Object.fromEntries(Object.entries(input).map(([k, v]) => [k === 'path' ? 'file_path' : k, v]));
// Reply JSON of `bank guard run`: a top-level {decision:'block', reason} (after-tool, pre-compact, prompt-submit block) or hookSpecificOutput
// deny blocks, anything else (empty, non-JSON, no hookSpecificOutput) is none.
const replyOf = (out: string): Verdict => {
  let top: { decision?: unknown; reason?: unknown; systemMessage?: unknown } | undefined;
  let hso: { permissionDecision?: unknown; permissionDecisionReason?: unknown; additionalContext?: unknown } | undefined;
  let sys: string | undefined;
  try {
    const r = JSON.parse(out);
    if (r && typeof r === 'object' && !Array.isArray(r)) {
      top = r;
      hso = r.hookSpecificOutput && typeof r.hookSpecificOutput === 'object' ? r.hookSpecificOutput : undefined;
      if (typeof r.systemMessage === 'string' && r.systemMessage) sys = r.systemMessage;
    }
  } catch { /* not JSON: none */ }
  const named = (x: unknown): string | undefined => typeof x === 'string' && x ? x : undefined;
  const reason = named(hso?.permissionDecisionReason) ?? named(top?.reason) ?? 'guard: blocked (no reason given)';
  const context = named(hso?.additionalContext);
  const kind = hso?.permissionDecision === 'deny' || top?.decision === 'block' ? 'block' : 'none';
  return { kind, text: reason, ...(context ? { context } : {}), ...(sys ? { systemMessage: sys } : {}) };
};

// One call of the guard dispatcher: `bank guard run <moment> --cli pi` with the payload on stdin. Any throw is none (fail open).
const runGuard = async (bankFn: typeof bank, moment: string, payload: object): Promise<Verdict> => {
  try { return replyOf(await bankFn(['guard', 'run', moment, '--cli', 'pi'], { input: payload })); } catch { return { kind: 'none', text: '' }; }
};
// Session id of a ctx, undefined when absent (no id: no spawn).
const sidOf = (ctx?: Ctx): string | undefined => { try { return ctx?.sessionManager?.getSessionId?.() || undefined; } catch { return undefined; } };
// Tell the user when pi has a UI; a missing or throwing notify never reaches pi.
const tell = (ctx: Ctx | undefined, text: string): void => { try { if (ctx?.hasUI) ctx.ui?.notify?.(text, 'warning'); } catch { /* no channel */ } };

// pi.exec, bound when a pi host registers (its process management, no stdio handle to pipe through).
let hostExec: PiExec | null = null;

// Awaited spawn of `node <SCRIPT> ...args`, bounded by timeoutMs(), `opts.input` piped to stdin as JSON.
// Routes through pi.exec when a pi host is present; opts.input needs a stdin handle, which pi.exec
// does not expose, so those calls always use child_process. `context` exits 0 and may print nothing.
// Any error: log, return ''.
export async function bank(args: string[], opts?: { input?: object; cwd?: string }): Promise<string> {
  const cfg = adapterCfg();
  if (!cfg) return '';
  if (hostExec && opts?.input === undefined) {
    try {
      const r = await hostExec('node', [SCRIPT, ...args], { timeout: timeoutMs(cfg), ...(opts?.cwd ? { cwd: opts.cwd } : {}) });
      if (r.code !== undefined && r.code !== 0) throw new Error(`exit ${r.code}`);
      return (r.stdout ?? '').trim();
    } catch (e) { console.error('bank:', e instanceof Error ? e.message : e); return ''; }
  }
  return new Promise(ok => {
    const c = execFile('node', [SCRIPT, ...args], { cwd: opts?.cwd, encoding: 'utf8', timeout: timeoutMs(cfg) }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); });
    c.stdin.on('error', () => {});
    c.stdin.end(opts?.input === undefined ? '' : JSON.stringify(opts.input));
  });
}

// Fire-and-forget spawn, detached, stdin JSON, unref() (log-stub pattern; used by the session-end task).
export function detached(args: string[], input: object): void {
  if (!adapterCfg()) return;
  try {
    const c = spawn('node', [SCRIPT, ...args], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    c.on('error', err => console.error('bank:', err.message));
    c.stdin.on('error', () => {});
    c.stdin.end(JSON.stringify(input));
    c.unref();
  } catch (e) { console.error('bank:', e instanceof Error ? e.message : e); }
}

// Depth of a pstack child session: value after `--pstack-depth` (or `--pstack-depth=N`) in argv, 0 when missing or invalid.
// pi.getFlag cannot read it (a flag this extension did not register), so read argv.
export function childDepth(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = a === '--pstack-depth' ? argv[i + 1] : a.startsWith('--pstack-depth=') ? a.slice('--pstack-depth='.length) : undefined;
    if (v === undefined) continue;
    return /^\d+$/.test(v) ? Number.parseInt(v, 10) : 0;
  }
  return 0;
}

export default function (pi: ExtensionAPI, bankFn: typeof bank = bank, argv: string[] = process.argv): void {
  const child = childDepth(argv) >= 1; // pstack child (--pstack-depth set by pstack): `context subagent --cli pi` only, no stub; see docs/spec/memory/adapters.md "Terms" Main session and child session, "4. Subagent start"
  if (typeof (pi as { exec?: PiExec }).exec === 'function') hostExec = (pi as { exec: PiExec }).exec.bind(pi);
  const dump = process.env.BANK_DUMP_EVENTS;
  const on = (name: string, h: (e: any, c: any) => unknown): void => { (pi as any).on(name, dump ? (e: unknown, c: Ctx) => { dumpEvent(dump, name, e, c); return h(e, c); } : h); };
  const contexts = new Map<string, string>(); // per-session joined context ('' = no bank); commands run once per session start and again after a main-session compaction
  const guards = new Map<string, string>(); // per-session context-check reply; rides the system prompt until the next agent_settled replaces it or compaction clears it clears it

  on('session_start', (_event: unknown, ctx: Ctx): void => {
    contexts.delete(ctx.sessionManager.getSessionId()); // reset: the next run re-runs the context commands
    if (!child) detached(['log-sweep', '--bg'], {}); // record sessions whose end hook never ran; never awaited; main session only
    detached(['backlog', 'sync', '--bg'], {}); // move landed backlog items for the cwd project; never awaited
    if (!child) detached(['curate-bg', '--quiet'], {}); // background curate once the gate opens (bank refuses cheaply otherwise); never awaited; main session only
  });

  on('before_agent_start', async (event: BeforeAgentStartEvent, ctx: Ctx): Promise<{ systemPrompt: string } | undefined> => {
    const sid = ctx.sessionManager.getSessionId();
    const guard = guards.get(sid); // the warning repeats on every run until compaction clears the entry
    // pi forces the returned systemPrompt for one run only and resets it when the run ends (agent-session.js
    // `_runSystemPromptOptions = undefined`); each run's event carries the base prompt again, so re-append the cache every run.
    let cached = contexts.get(sid);
    if (cached === undefined) {
      const parts = child
        ? [['context', 'subagent', '--cli', 'pi']]
        : [['context', 'glossary'], ['context', 'protocol'], ['context', 'rules', '--global'], ['context', 'skills'], ['context', 'index'], ['context', 'works']];
      const outs = await Promise.all(parts.map(args => bankFn(args)));
      cached = outs.filter(x => x && !x.startsWith(NO_BANK_PREFIX)).join('\n\n'); // skip empty parts and the no-bank notice, never emit empty headers
      contexts.set(sid, cached);
    }
    const extra = [cached, guard].filter(Boolean).join('\n\n');
    return { systemPrompt: extra ? `${event.systemPrompt}\n\n${extra}` : event.systemPrompt };
  });

  // At every agent_settled of a main session, run `bank.mjs context-check` (same stdin contract as the UserPromptSubmit hook,
  // bin/feature/context-check.mjs, which owns the token threshold and the turn nudge). The reply replaces the stored warning
  // (an empty reply clears it); before_agent_start appends it to the next system prompt, pi's verified injection channel.
  on('agent_settled', async (_event: unknown, ctx: Ctx): Promise<void> => {
    if (child) return;
    const sid = ctx.sessionManager.getSessionId();
    const tokens = ctx.getContextUsage?.()?.tokens;
    const out = await bankFn(['context-check'], { input: { hook_event_name: 'pi', session_id: sid, cwd: process.cwd(), ...(typeof tokens === 'number' ? { tokens } : {}) } });
    let reply: { hookSpecificOutput?: { additionalContext?: string } } | undefined;
    try { reply = JSON.parse(out); } catch { /* not JSON: no warning this turn */ }
    const extra = reply?.hookSpecificOutput?.additionalContext;
    if (extra) guards.set(sid, extra); else guards.delete(sid);
  });

  // ADR 0038 bullet 2: at shutdown, detached log-stub ('pi SessionEnd': closed semantics) then immediately detached
  // `sync --bg` — both spawned up front, in that order, unref'd and never awaited. No chaining on the log-stub child's
  // exit event: the child is detached, pi exits without observing it, so an exit chain would never run on the common
  // quit path (and `sync --bg` is itself fire-and-forget per adapters.md "10. Session end"); order alone keeps the sync from committing
  // before the stub exists. No session file = ephemeral session: nothing to stub, nothing to sync.
  // reload restarts the extension runtime inside the same session (same id and file, probed pi 1.4.0): not an end.
  on('session_shutdown', (event: ShutdownEvent | undefined, ctx: Ctx): void => {
    const transcript = ctx.sessionManager.getSessionFile?.();
    if (!transcript || child || event?.reason === 'reload') return;
    const input = { session_id: ctx.sessionManager.getSessionId(), cwd: process.cwd(), hook_event_name: 'pi SessionEnd', transcript_path: transcript };
    detached(['log-stub'], input);
    detached(['sync', '--bg'], null); // sync --bg never reads stdin; the null keeps detached()'s object signature
  });

  // ADR 0038 bullet 2 names both compaction events: before_compact and compact each write a 'pi compaction' stub and
  // clear the context-check warning (opencode parity, compaction hook). bin/feature/log-stub.mjs dedupes repeated stubs by session
  // id, so a compaction firing both handlers writes one stub, and a cancelled compaction (before_compact without
  // compact) still leaves one. Transcript via ctx.sessionManager.getSessionFile() (ADR 0038).
  const compact = (_event: unknown, ctx: Ctx): void => {
    const sid = ctx.sessionManager.getSessionId();
    guards.delete(sid); // the warning rode the system prompt until compaction; the next run is post-compaction
    const transcript = ctx.sessionManager.getSessionFile?.();
    if (!transcript || child) return;
    detached(['log-stub'], { session_id: sid, cwd: process.cwd(), hook_event_name: 'pi compaction', transcript_path: transcript });
  };
  // pre-compact guard: the stub and warning clear run first; a block cancels, never on overflow (the context no longer fits).
  on('session_before_compact', async (event: CompactEvent, ctx: Ctx): Promise<{ cancel: true } | undefined> => {
    try {
      compact(event, ctx);
      const sid = sidOf(ctx);
      if (!sid) return undefined;
      const v = await runGuard(bankFn, 'pre-compact', { hook_event_name: 'PreCompact', session_id: sid, cwd: process.cwd(), trigger: event?.reason === 'manual' ? 'manual' : 'auto' });
      if (v.systemMessage) tell(ctx, v.systemMessage);
      if (v.kind !== 'block' || event?.reason === 'overflow') return undefined;
      tell(ctx, v.text);
      return { cancel: true };
    } catch (e) { console.error('bank: session_before_compact:', e instanceof Error ? e.message : e); return undefined; }
  });
  on('session_compact', (event: unknown, ctx: Ctx): void => {
    if (!child) contexts.delete(ctx.sessionManager.getSessionId()); // re-read rules, claimed item and backlog at the next run, like Claude Code SessionStart:compact
    compact(event, ctx);
  });

  // prompt-submit guard: interactive and rpc prompts only (an extension prompt, this adapter's own continuation included, would re-enter).
  // pi has no channel returning a reason to the model for a handled prompt, so a block tells the user and drops the prompt.
  on('input', async (event: InputEvent, ctx?: Ctx): Promise<{ action: 'handled' } | { action: 'transform'; text: string; images?: unknown[] } | undefined> => {
    try {
      if (event?.source !== 'interactive' && event?.source !== 'rpc') return undefined;
      const sid = sidOf(ctx);
      if (!sid) return undefined;
      const v = await runGuard(bankFn, 'prompt-submit', { hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: process.cwd(), prompt: event.text });
      if (v.systemMessage) tell(ctx, v.systemMessage);
      if (v.kind === 'block') { tell(ctx, v.text); return { action: 'handled' }; }
      if (v.kind === 'none' && v.context) return { action: 'transform', text: `${event.text}\n\n${v.context}`, images: event.images };
      return undefined;
    } catch (e) { console.error('bank: input:', e instanceof Error ? e.message : e); return undefined; }
  });

  // tool_result runs the after-tool guard: context, or a block reason (it arrives after the action), is appended as one text block; never sets isError; a failed call (isError) fires no after-tool guard.
  on('tool_result', async (event: ToolResultEvent, ctx?: Ctx): Promise<{ content: unknown[] } | undefined> => {
    try {
      if (typeof event?.toolName !== 'string' || !Array.isArray(event.content) || event.isError === true) return undefined;
      const sid = sidOf(ctx);
      if (!sid) return undefined;
      const tool = canonTool(event.toolName);
      const response = event.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
      const v = await runGuard(bankFn, 'after-tool', { hook_event_name: 'PostToolUse', session_id: sid, cwd: process.cwd(), tool_name: tool, tool_input: canonInput(tool, event.input), tool_response: response });
      if (v.systemMessage) tell(ctx, v.systemMessage);
      const text = v.kind === 'block' ? v.text : v.kind === 'none' ? v.context : undefined;
      return text ? { content: [...event.content, { type: 'text', text }] } : undefined;
    } catch (e) { console.error('bank: tool_result:', e instanceof Error ? e.message : e); return undefined; }
  });

  // ADR 0038 bullet 5: the bank's skills reach pi through resources_discover (skillPaths), not symlinks —
  // the served dirs are the checkout's agent-skills/ (from ROOT), the dependency skills dir (~/.claude/skills),
  // and the bank's skills/global when it exists.
  on('resources_discover', (_event: unknown, _ctx: Ctx): { skillPaths: string[] } => {
    const global = join(bankPath(), 'skills', 'global');
    const claudeDir = process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, 'skills') : join(homedir(), '.claude', 'skills');
    return { skillPaths: [join(ROOT, 'agent-skills'), claudeDir, ...(existsSync(global) ? [global] : [])] };
  });

  // ADR 0038: tool_call runs two calls in parallel. git-guard (bash only): pipe the guard JSON to `bank.mjs git-guard` (same
  // stdin contract as the PreToolUse hook, bin/feature/git-guard.mjs); a deny reply blocks. The guard dispatcher (any tool, needs a
  // session id): `bank.mjs guard run before-tool --cli pi`; a deny reply blocks. git-guard deny wins. Anything else (allow, empty output, spawn
  // error) returns undefined: the tool proceeds. The handler never throws: pi blocks a call whose tool_call handler throws, which would break fail-open.
  on('tool_call', async (event: ToolCallEvent, ctx?: Ctx): Promise<BlockResult | undefined> => {
    try {
      if (typeof event.toolName !== 'string') return undefined;
      const tool = canonTool(event.toolName);
      const command = event.input?.command;
      const sid = ctx?.sessionManager?.getSessionId?.();
      const gitGuard = tool === 'Bash' && typeof command === 'string' && command
        ? bankFn(['git-guard'], { input: { tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() } }) : Promise.resolve('');
      const guard: Promise<Verdict> = sid
        ? runGuard(bankFn, 'before-tool', { hook_event_name: 'PreToolUse', session_id: sid, cwd: process.cwd(), tool_name: tool, tool_input: canonInput(tool, event.input) })
        : Promise.resolve({ kind: 'none', text: '' });
      const [gitOut, v] = await Promise.all([gitGuard, guard]);
      if (v.systemMessage) tell(ctx, v.systemMessage);
      const g = replyOf(gitOut);
      if (g.kind === 'block') return { block: true, reason: g.text };
      if (v.kind === 'block') return { block: true, reason: v.text };
      return undefined;
    } catch (e) { console.error('bank: tool_call:', e instanceof Error ? e.message : e); return undefined; }
  });
}
