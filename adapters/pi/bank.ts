// pi coding agent adapter for the memory bank (ADR 0038). One user-level TypeScript file spawning
// `node bin/bank.mjs <subcommand>` per event, never importing bank code. Erasable-syntax TS only:
// type imports + annotations (no enums/namespaces); pi loads this from ~/.pi/agent/extensions/.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

// realpath: the extension is symlinked into pi's extensions dir; the script sits in the same bank checkout.
// The resolved file is always <checkout>/adapters/pi/bank.ts (setup.mjs links exactly that path), so three
// dirnames up is the checkout root, home of bin/bank.mjs.
const ROOT: string = dirname(dirname(dirname(realpathSync(fileURLToPath(import.meta.url)))));
const SCRIPT: string = join(ROOT, 'bin', 'bank.mjs');
function timeoutMs(): number { return Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || 5000; }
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
type Ctx = { sessionManager: { getSessionId: () => string; getSessionFile?: () => string | undefined }; getContextUsage?: () => { tokens?: number } | undefined };
type BeforeAgentStartEvent = { systemPrompt: string };
type ToolCallEvent = { toolName: string; input?: { command?: string } }; // pi names the field toolName (ToolCallEventBase)
type BlockResult = { block: boolean; reason: string };

// pi.exec, bound when a pi host registers (its process management, no stdio handle to pipe through).
let hostExec: PiExec | null = null;

// Awaited spawn of `node <SCRIPT> ...args`, 5000 ms bound, `opts.input` piped to stdin as JSON.
// Routes through pi.exec when a pi host is present; opts.input needs a stdin handle, which pi.exec
// does not expose, so those calls always use child_process. `context` exits 0 and may print nothing.
// Any error: log, return ''.
export async function bank(args: string[], opts?: { input?: object; cwd?: string }): Promise<string> {
  if (hostExec && opts?.input === undefined) {
    try {
      const r = await hostExec('node', [SCRIPT, ...args], { timeout: timeoutMs(), ...(opts?.cwd ? { cwd: opts.cwd } : {}) });
      if (r.code !== undefined && r.code !== 0) throw new Error(`exit ${r.code}`);
      return (r.stdout ?? '').trim();
    } catch (e) { console.error('bank:', e instanceof Error ? e.message : e); return ''; }
  }
  return new Promise(ok => {
    const c = execFile('node', [SCRIPT, ...args], { cwd: opts?.cwd, encoding: 'utf8', timeout: timeoutMs() }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); });
    c.stdin.on('error', () => {});
    c.stdin.end(opts?.input === undefined ? '' : JSON.stringify(opts.input));
  });
}

// Fire-and-forget spawn, detached, stdin JSON, unref() (log-stub pattern; used by the session-end task).
export function detached(args: string[], input: object): void {
  try {
    const c = spawn('node', [SCRIPT, ...args], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    c.on('error', err => console.error('bank:', err.message));
    c.stdin.on('error', () => {});
    c.stdin.end(JSON.stringify(input));
    c.unref();
  } catch (e) { console.error('bank:', e instanceof Error ? e.message : e); }
}

export default function (pi: ExtensionAPI, bankFn: typeof bank = bank): void {
  if (typeof (pi as { exec?: PiExec }).exec === 'function') hostExec = (pi as { exec: PiExec }).exec.bind(pi);
  const dump = process.env.BANK_DUMP_EVENTS;
  const on = (name: string, h: (e: any, c: any) => unknown): void => { (pi as any).on(name, dump ? (e: unknown, c: Ctx) => { dumpEvent(dump, name, e, c); return h(e, c); } : h); };
  const contexts = new Map<string, string>(); // per-session joined context ('' = no bank); commands run once, no re-read at compaction
  const guards = new Map<string, string>(); // per-session context-guard warning; rides the system prompt until compaction clears it
  const CTX_WARN = 150000; // mirrors CTX_WARN in bin/feature/context-guard.mjs (process boundary: no import); the guard owns the message, this only gates the call

  on('session_start', (_event: unknown, ctx: Ctx): void => {
    contexts.delete(ctx.sessionManager.getSessionId()); // reset: the next run re-runs the context commands
    detached(['log-sweep', '--bg'], {}); // record sessions whose end hook never ran; never awaited
  });

  on('before_agent_start', async (event: BeforeAgentStartEvent, ctx: Ctx): Promise<{ systemPrompt: string } | undefined> => {
    const sid = ctx.sessionManager.getSessionId();
    const guard = guards.get(sid); // the warning repeats on every run until compaction clears the entry
    // pi forces the returned systemPrompt for one run only and resets it when the run ends (agent-session.js
    // `_runSystemPromptOptions = undefined`); each run's event carries the base prompt again, so re-append the cache every run.
    let cached = contexts.get(sid);
    if (cached === undefined) {
      const [glossary, protocol, rules, works, index, skills] = await Promise.all([
        bankFn(['context', 'glossary']), bankFn(['context', 'protocol']),
        bankFn(['context', 'rules', '--global']), bankFn(['context', 'works']),
        bankFn(['context', 'index']), bankFn(['context', 'skills']),
      ]);
      cached = [glossary, protocol, rules, works, index, skills].filter(x => x && !x.startsWith(NO_BANK_PREFIX)).join('\n\n'); // skip empty parts and the no-bank notice, never emit empty headers
      contexts.set(sid, cached);
    }
    const extra = [cached, guard].filter(Boolean).join('\n\n');
    return { systemPrompt: extra ? `${event.systemPrompt}\n\n${extra}` : event.systemPrompt };
  });

  // ADR 0038 bullet 2: at agent_settled, read ctx.getContextUsage() and run `bank.mjs context-guard` (same stdin
  // contract as the UserPromptSubmit hook, bin/feature/context-guard.mjs) once per session when tokens are present and no
  // warning is stored; a warning reply is appended to the system prompt by before_agent_start (pi's verified
  // injection channel) until compaction clears it.
  on('agent_settled', async (_event: unknown, ctx: Ctx): Promise<void> => {
    const sid = ctx.sessionManager.getSessionId();
    if (guards.has(sid)) return;
    const tokens = ctx.getContextUsage?.()?.tokens;
    if (typeof tokens !== 'number' || tokens < CTX_WARN) return;
    const out = await bankFn(['context-guard'], { input: { hook_event_name: 'pi', session_id: sid, tokens } });
    let reply: { hookSpecificOutput?: { additionalContext?: string } };
    try { reply = JSON.parse(out); } catch { return; }
    const extra = reply?.hookSpecificOutput?.additionalContext;
    if (extra) guards.set(sid, extra);
  });

  // ADR 0038 bullet 2: at shutdown, detached log-stub ('pi SessionEnd': closed semantics) then immediately detached
  // `sync --bg` — both spawned up front, in that order, unref'd and never awaited. No chaining on the log-stub child's
  // exit event: the child is detached, pi exits without observing it, so an exit chain would never run on the common
  // quit path (and `sync --bg` is itself fire-and-forget per adapters.md); order alone keeps the sync from committing
  // before the stub exists. No session file = ephemeral session: nothing to stub, nothing to sync.
  on('session_shutdown', (_event: unknown, ctx: Ctx): void => {
    const transcript = ctx.sessionManager.getSessionFile?.();
    if (!transcript) return;
    const input = { session_id: ctx.sessionManager.getSessionId(), cwd: process.cwd(), hook_event_name: 'pi SessionEnd', transcript_path: transcript };
    detached(['log-stub'], input);
    detached(['sync', '--bg'], null); // sync --bg never reads stdin; the null keeps detached()'s object signature
  });

  // ADR 0038 bullet 2 names both compaction events: before_compact and compact each write a 'pi compaction' stub and
  // clear the context-guard warning (opencode parity, compaction hook). bin/feature/log-stub.mjs dedupes repeated stubs by session
  // id, so a compaction firing both handlers writes one stub, and a cancelled compaction (before_compact without
  // compact) still leaves one. Transcript via ctx.sessionManager.getSessionFile() (ADR 0038).
  const compact = (_event: unknown, ctx: Ctx): void => {
    const sid = ctx.sessionManager.getSessionId();
    guards.delete(sid); // the warning rode the system prompt until compaction; the next run is post-compaction
    const transcript = ctx.sessionManager.getSessionFile?.();
    if (!transcript) return;
    detached(['log-stub'], { session_id: sid, cwd: process.cwd(), hook_event_name: 'pi compaction', transcript_path: transcript });
  };
  on('session_before_compact', compact);
  on('session_compact', compact);

  // ADR 0038 bullet 5: the bank's skills reach pi through resources_discover (skillPaths), not symlinks —
  // the served dirs are the checkout's agent-skills/ (from ROOT) and the bank's skills/global when it exists.
  on('resources_discover', (_event: unknown, _ctx: Ctx): { skillPaths: string[] } => {
    const global = join(bankPath(), 'skills', 'global');
    return { skillPaths: [join(ROOT, 'agent-skills'), ...(existsSync(global) ? [global] : [])] };
  });

  // ADR 0038: git-guard on bash. Pipe the guard JSON to `bank.mjs git-guard` (same stdin contract as the
  // PreToolUse hook, bin/feature/git-guard.mjs); a deny reply blocks the tool. Anything else (allow reply, empty
  // output, spawn error) returns undefined: the tool proceeds.
  on('tool_call', async (event: ToolCallEvent): Promise<BlockResult | undefined> => {
    if (String(event.toolName).toLowerCase() !== 'bash') return undefined;
    const command = event.input?.command;
    if (typeof command !== 'string' || !command) return undefined;
    const out = await bankFn(['git-guard'], { input: { tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() } });
    if (!out) return undefined;
    let reply: { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } };
    try { reply = JSON.parse(out); } catch { return undefined; }
    const d = reply?.hookSpecificOutput;
    if (d?.permissionDecision !== 'deny') return undefined;
    return { block: true, reason: d.permissionDecisionReason ?? '' };
  });

  // Pull main after a PR merge: on bash, `bank.mjs pull-main` fast-forwards the main checkout (it filters for `gh pr merge` itself).
  // Detached, never awaited: a git pull must not hit the adapter timeout and pi has no channel for its note. tool_result carries toolName and input like tool_call (not recorded in fixtures/ yet).
  on('tool_result', (event: ToolCallEvent): undefined => {
    if (String(event.toolName).toLowerCase() !== 'bash') return undefined;
    const command = event.input?.command;
    if (typeof command !== 'string' || !/\bpr\s+merge\b/.test(command)) return undefined;
    detached(['pull-main'], { tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() });
    return undefined;
  });
}
