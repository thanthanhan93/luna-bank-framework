// Headless claude -p runner and stream-json parser. Used by: eval/probe/probe.mjs, eval/trigger/trigger.mjs.
import { spawn as nodeSpawn } from 'node:child_process';
import { envAllowlist } from './sandbox.mjs';

const DEFAULT_TIMEOUT_MS = 300000;

export function claudeTimeoutMs(env = process.env) {
  const raw = Number(env.EVAL_CLAUDE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMEOUT_MS;
}

export function parseStream(raw) {
  const events = [];
  for (const line of String(raw || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // Ignore non-JSON lines emitted by CLI wrappers.
    }
  }

  const toolUses = [];
  const textParts = [];
  let resEv = null;
  let sawError = false;

  for (const ev of events) {
    if (ev.type === 'error') sawError = true;
    if (ev.type === 'assistant') {
      const blocks = Array.isArray(ev.message?.content) ? ev.message.content : [];
      for (const b of blocks) {
        if (b?.type === 'tool_use') toolUses.push({ name: b.name, input: b.input ?? {} });
        if (b?.type === 'text' && typeof b.text === 'string') textParts.push(b.text);
      }
    }
    if (ev.type === 'result') resEv = ev;
  }

  const text = typeof resEv?.result === 'string' ? resEv.result : textParts.join('\n');
  const cost = typeof resEv?.total_cost_usd === 'number' ? resEv.total_cost_usd : 0;
  const isError = Boolean(resEv?.is_error) || (!resEv && sawError) || (!resEv && events.length === 0);

  return { cost, toolUses, text, isError };
}

export function buildClaudeArgs({
  prompt,
  model = 'role-fast',
  maxBudgetUsd = null,
  sandboxed = false,
  tools = undefined,
  maxTurns = null,
} = {}) {
  const args = ['-p', prompt, '--model', model, '--output-format', 'stream-json', '--verbose'];
  if (maxBudgetUsd !== null && maxBudgetUsd !== undefined) {
    args.push('--max-budget-usd', String(maxBudgetUsd));
  }
  if (sandboxed) {
    args.push('--dangerously-skip-permissions');
  }
  if (tools !== undefined && tools !== null) {
    args.push('--tools', String(tools));
  }
  if (maxTurns !== null && maxTurns !== undefined) {
    args.push('--max-turns', String(maxTurns));
  }
  return args;
}

export async function runClaude({
  prompt,
  cwd = process.cwd(),
  model = 'role-fast',
  maxBudgetUsd = null,
  sandboxed = false,
  tools = undefined,
  maxTurns = null,
  configDir,
  bankDir,
  settingsPath,
  timeoutMs = claudeTimeoutMs(),
  spawn = nodeSpawn,
} = {}) {
  const args = buildClaudeArgs({ prompt, model, maxBudgetUsd, sandboxed, tools, maxTurns });
  const env = envAllowlist({ settingsPath, configDir, bankDir });

  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: `${stderr}\n${err.message}`, timedOut, cost: 0, toolUses: [], text: '', isError: true });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const parsed = parseStream(stdout);
      const isError = timedOut || code !== 0 || parsed.isError;
      resolve({ code: code ?? 1, stdout, stderr, timedOut, ...parsed, isError });
    });
  });
}
