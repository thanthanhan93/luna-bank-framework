// agy adapter for the memory bank (adapters/agy/README.md; docs/spec/memory/adapters.md "agy"): one script for every agy hook event.
// Reads agy's camelCase payload on stdin, calls bin/bank.mjs with the canonical Claude hook JSON, and translates the reply to agy's output.
// Never imports bin/ (hook-standards rule 1). A failed bank call yields no reply: the host action proceeds.
import { execFile } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const script = join(root, 'bin/bank.mjs');
// Broken checkout (no config): fail open with no bank calls, like the opencode adapter's adapterMs().
const adapterMs = () => {
  try {
    const ms = JSON.parse(readFileSync(join(root, 'config/defaults.json'), 'utf8'))?.timeouts?.adapter_ms?.default;
    if (typeof ms === 'number') return ms;
    throw new Error('missing adapter_ms');
  } catch (e) { console.error('bank: config:', e.message); return null; }
};

// agy tool names, recorded from real runs (adapters/agy/fixtures/), to the canonical names guards match on.
const TOOLS = { run_command: 'Bash', read_file: 'Read', write_file: 'Write', edit_file: 'Edit', invoke_subagent: 'Agent' };
const snake = k => k.replace(/[A-Z]/g, (c, i) => (i ? '_' : '') + c.toLowerCase());
// agy arg keys to the canonical tool_input keys guards read (bin/entity/guard-match.mjs): command, file_path, content, new_string.
const RENAME = { command_line: 'command', path: 'file_path', replacement: 'new_string', target: 'old_string' };

function canonicalEvent(input) {
  const call = input.toolCall || {};
  const args = Object.fromEntries(Object.entries(call.args || {}).map(([k, v]) => [RENAME[snake(k)] ?? snake(k), v]));
  return {
    hook_event_name: input.hookEventName === 'PreInvocation' ? 'UserPromptSubmit' : input.hookEventName,
    session_id: input.conversationId,
    cwd: input.cwd,
    ...(input.hookEventName === 'PreInvocation' ? { prompt: input.lastUserInput } : {}),
    ...(call.name ? { tool_name: TOOLS[call.name] ?? call.name, tool_input: args } : {}),
  };
}

const parse = s => { try { return JSON.parse(s); } catch { return {}; } };
const denyOf = out => { const r = parse(out), h = r.hookSpecificOutput || {}; return h.permissionDecision === 'deny' || r.decision === 'block' ? (h.permissionDecisionReason || r.reason || 'bank guard denied') : null; };
const inject = texts => texts.length ? { injectSteps: texts.map(text => ({ systemMessage: { systemMessage: text } })) } : null;

// One handler per agy event; each returns the agy reply object, or null for no reply.
// PreToolUse must print nothing to proceed: probed 2026-11-25 on agy cli-1.5.16, `{}` and `{"decision":""}` both deny the call.
const HANDLERS = {
  async SessionStart({ run }) {
    const parts = await Promise.all(['glossary', 'protocol', 'index', 'rules', 'works', 'skills'].map(name => run('context', name, ...(name === 'rules' ? ['--global'] : []))));
    await Promise.all([run('skills-sync', '--hook'), run('log-sweep', '--bg'), run('backlog', 'sync', '--bg'), run('audit', 'snapshot', '--due', '--bg'), run('curate-bg', '--quiet')]);
    return inject(parts.filter(Boolean));
  },
  async PreToolUse({ run, ev }) {
    const outs = await Promise.all([ev.tool_name === 'Bash' ? run('git-guard') : '', run('guard', 'run', 'before-tool', '--cli', 'agy')]);
    const reason = outs.map(denyOf).find(Boolean);
    return reason ? { decision: 'deny', reason } : null;
  },
  // PreInvocation fires before every model call; only invocation 0 is the user's prompt, so prompt-submit guards run there only.
  async PreInvocation({ run, input }) {
    if (input.invocationNum !== 0) return null;
    const replies = (await Promise.all([run('context-check'), run('guard', 'run', 'prompt-submit', '--cli', 'agy')])).map(parse);
    const blocked = replies.find(r => r.decision === 'block');
    if (blocked) return { terminationBehavior: 'terminate', injectSteps: [{ errorMessage: { userMessage: blocked.reason || 'bank guard denied' } }] };
    return inject(replies.map(r => r.hookSpecificOutput?.additionalContext).filter(Boolean));
  },
  // after-tool guards still run (signals); agy has no channel to inject their context.
  async PostToolUse({ run, input }) {
    if (!input.error) await run('guard', 'run', 'after-tool', '--cli', 'agy');
    return {};
  },
  async Stop({ run }) {
    await Promise.all([run('context-check'), run('sync', '--bg')]);
    return null;
  },
};

async function main() {
  const raw = await new Promise(ok => { let s = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', x => s += x); process.stdin.on('end', () => ok(s)); });
  const input = parse(raw);
  // BANK_DUMP_EVENTS=<dir>: record each raw payload for adapters/agy/fixtures/; a write error never reaches agy.
  if (process.env.BANK_DUMP_EVENTS) {
    try { mkdirSync(process.env.BANK_DUMP_EVENTS, { recursive: true }); writeFileSync(join(process.env.BANK_DUMP_EVENTS, `${Date.now()}-${process.pid}.json`), JSON.stringify(input, null, 2)); } catch (e) { console.error('bank: event dump:', e.message); }
  }
  const handler = HANDLERS[input.hookEventName], ms = adapterMs();
  if (!handler || ms === null) return;
  const ev = canonicalEvent(input);
  const run = (...argv) => new Promise(ok => {
    const c = execFile(process.execPath, [script, ...argv], { cwd: input.cwd || process.cwd(), timeout: Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || ms }, (e, out) => { if (e) console.error('bank:', e.message); ok(e ? '' : out.trim()); });
    c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(ev));
  });
  const reply = await handler({ run, ev, input });
  if (reply) process.stdout.write(JSON.stringify(reply));
}

await main();
