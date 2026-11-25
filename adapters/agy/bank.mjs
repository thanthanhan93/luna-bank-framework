import { execFile } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const script = join(root, 'bin/bank.mjs');
const defaults = JSON.parse(readFileSync(join(root, 'config/defaults.json'), 'utf8'));
const timeout = Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || defaults.timeouts.adapter_ms.default;
const input = await new Promise(resolve => { let s = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', x => s += x); process.stdin.on('end', () => { try { resolve(JSON.parse(s)); } catch { resolve({}); } }); });
if (process.env.BANK_DUMP_EVENTS) {
  try { mkdirSync(process.env.BANK_DUMP_EVENTS, { recursive: true }); writeFileSync(join(process.env.BANK_DUMP_EVENTS, `${Date.now()}-${process.pid}.json`), JSON.stringify(input, null, 2)); } catch (e) { console.error('bank: event dump:', e.message); }
}
const event = input.hookEventName;
const call = input.toolCall || {};
const tool = call.name === 'run_command' ? 'Bash' : call.name === 'read_file' ? 'Read' : call.name === 'write_to_file' ? 'Write' : call.name;
const args = Object.fromEntries(Object.entries(call.args || {}).map(([k, v]) => [k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase(), v]));
if (args.command_line) args.command = args.command_line;
const canonical = { hook_event_name: event === 'PreInvocation' ? 'UserPromptSubmit' : event, session_id: input.conversationId, transcript_path: input.transcriptPath, cwd: input.cwd, prompt: input.lastUserInput, tool_name: tool, tool_input: args };
const run = (...argv) => new Promise(resolve => {
  const child = execFile(process.execPath, [script, ...argv], { cwd: input.cwd || process.cwd(), timeout }, (error, stdout) => { if (error) console.error('bank:', error.message); resolve(error ? '' : stdout.trim()); });
  child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(canonical));
});
const parse = s => { try { return JSON.parse(s); } catch { return {}; } };
const context = texts => ({ injectSteps: texts.filter(Boolean).map(text => ({ systemMessage: { systemMessage: text } })) });
let result = {};
if (event === 'SessionStart') {
  const parts = await Promise.all(['glossary', 'protocol', 'index', 'rules', 'works', 'skills'].map(name => run('context', name, ...(name === 'rules' ? ['--global'] : []))));
  await Promise.all([run('skills-sync', '--hook'), run('log-sweep', '--bg'), run('backlog', 'sync', '--bg'), run('audit', 'snapshot', '--due', '--bg'), run('curate-bg', '--quiet')]);
  result = context(parts);
} else if (event === 'PreToolUse') {
  const checks = await Promise.all([tool === 'Bash' ? run('git-guard') : '', tool === 'Agent' ? run('agent-isolation') : '', run('guard', 'run', 'before-tool', '--cli', 'agy')]);
  for (const output of checks) { const r = parse(output), h = r.hookSpecificOutput || {}; if (h.permissionDecision === 'deny' || r.decision === 'block') { result = { decision: 'deny', reason: h.permissionDecisionReason || r.reason || 'bank guard denied' }; break; } }
} else if (event === 'PreInvocation') {
  const outputs = await Promise.all([run('context-check'), run('guard', 'run', 'prompt-submit', '--cli', 'agy')]);
  const replies = outputs.map(parse); const blocked = replies.find(r => r.decision === 'block');
  result = blocked ? { terminationBehavior: 'terminate', injectSteps: [{ errorMessage: { userMessage: blocked.reason || 'bank guard denied' } }] } : context(replies.map(r => r.hookSpecificOutput?.additionalContext).filter(Boolean));
} else if (event === 'PostToolUse') {
  await run('guard', 'run', 'after-tool', '--cli', 'agy');
} else if (event === 'Stop') {
  await Promise.all([run('context-check'), run('log-stub'), run('sync', '--bg')]);
}
process.stdout.write(JSON.stringify(result));
