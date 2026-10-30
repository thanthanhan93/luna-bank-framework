// pi coding agent adapter for the memory bank (ADR 0038). One user-level TypeScript file spawning
// `node bin/bank.mjs <subcommand>` per event, never importing bank code. Erasable-syntax TS only:
// type imports + annotations (no enums/namespaces); pi loads this from ~/.pi/agent/extensions/.
import { execFile, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

// realpath: the extension is symlinked into pi's extensions dir; the script sits in the same bank checkout.
const ROOT: string = dirname(dirname(realpathSync(fileURLToPath(import.meta.url))));
const SCRIPT: string = join(ROOT, 'bin', 'bank.mjs');
const TIMEOUT_MS = 5000;

type ExecOptions = { timeout: number; cwd?: string };
type ExecResult = { stdout?: string; code?: number };
type PiExec = (command: string, args: string[], options: ExecOptions) => Promise<ExecResult>;
type Ctx = { sessionManager: { getSessionId: () => string } };
type BeforeAgentStartEvent = { systemPrompt: string };

// pi.exec, bound when a pi host registers (its process management, no stdio handle to pipe through).
let hostExec: PiExec | null = null;

// Awaited spawn of `node <SCRIPT> ...args`, 5000 ms bound, `opts.input` piped to stdin as JSON.
// Routes through pi.exec when a pi host is present; opts.input needs a stdin handle, which pi.exec
// does not expose, so those calls always use child_process. `context` exits 0 and may print nothing.
// Any error: log, return ''.
export async function bank(args: string[], opts?: { input?: object; cwd?: string }): Promise<string> {
  if (hostExec && opts?.input === undefined) {
    try {
      const r = await hostExec('node', [SCRIPT, ...args], { timeout: TIMEOUT_MS, ...(opts?.cwd ? { cwd: opts.cwd } : {}) });
      if (r.code !== undefined && r.code !== 0) throw new Error(`exit ${r.code}`);
      return (r.stdout ?? '').trim();
    } catch (e) { console.error('bank:', e instanceof Error ? e.message : e); return ''; }
  }
  return new Promise(ok => {
    const c = execFile('node', [SCRIPT, ...args], { cwd: opts?.cwd, encoding: 'utf8', timeout: TIMEOUT_MS }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); });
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

export default function (pi: ExtensionAPI): void {
  if (typeof (pi as { exec?: PiExec }).exec === 'function') hostExec = (pi as { exec: PiExec }).exec.bind(pi);
  const injected = new Set<string>(); // sessions whose context commands already ran; no re-read at compaction

  pi.on('session_start', (_event: unknown, ctx: Ctx): void => {
    injected.delete(ctx.sessionManager.getSessionId()); // reset: the next run re-runs the context commands
  });

  pi.on('before_agent_start', async (event: BeforeAgentStartEvent, ctx: Ctx): Promise<{ systemPrompt: string } | undefined> => {
    const sid = ctx.sessionManager.getSessionId();
    if (injected.has(sid)) return undefined; // once per session
    const [glossary, protocol, rules, index] = await Promise.all([
      bank(['context', 'glossary']), bank(['context', 'protocol']),
      bank(['context', 'rules', '--global']), bank(['context', 'index']),
    ]);
    injected.add(sid);
    const joined = [glossary, protocol, rules, index].filter(Boolean).join('\n\n'); // skip empty parts, never emit empty headers
    return { systemPrompt: joined ? `${event.systemPrompt}\n\n${joined}` : event.systemPrompt };
  });
}
