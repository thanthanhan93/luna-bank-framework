// Headless claude -p runner and stream-json parser. Used by: eval/methods/probe/probe.mjs, eval/methods/trigger/trigger.mjs, eval/suites/.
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

  return { cost, toolUses, text, isError, events, resultEvent: resEv };
}

/**
 * @param {object} [opts]
 * @param {string | null} [opts.prompt]
 * @param {string} [opts.model]
 * @param {number | null} [opts.maxBudgetUsd]
 * @param {boolean} [opts.sandboxed]
 * @param {string | null} [opts.tools]
 * @param {number | null} [opts.maxTurns]
 * @param {string | null} [opts.outputFormat]
 * @param {string | null} [opts.systemPromptFile]
 * @param {string | string[] | null} [opts.allowedTools]
 * @param {boolean} [opts.disableSlashCommands]
 * @param {boolean} [opts.noSessionPersistence]
 * @param {string[]} [opts.addDirs]
 * @param {string | null} [opts.effort]
 */
export function buildClaudeArgs({
  prompt,
  model = 'role-fast',
  maxBudgetUsd = null,
  sandboxed = false,
  tools = undefined,
  maxTurns = null,
  outputFormat = 'stream-json',
  systemPromptFile = null,
  allowedTools = null,
  disableSlashCommands = false,
  noSessionPersistence = false,
  addDirs = [],
  effort = null,
} = {}) {
  const args = prompt !== undefined && prompt !== null ? ['-p', prompt] : ['-p'];
  args.push('--model', model);
  if (effort) args.push('--effort', effort);
  if (systemPromptFile) {
    args.push('--system-prompt-file', systemPromptFile);
  }
  if (outputFormat !== null && outputFormat !== undefined) {
    args.push('--output-format', outputFormat, '--verbose');
  }
  if (maxBudgetUsd !== null && maxBudgetUsd !== undefined) {
    args.push('--max-budget-usd', String(maxBudgetUsd));
  }
  if (sandboxed) {
    args.push('--dangerously-skip-permissions');
  }
  if (tools !== undefined && tools !== null) {
    args.push('--tools', String(tools));
  }
  if (allowedTools) {
    const list = Array.isArray(allowedTools) ? allowedTools : [String(allowedTools)];
    args.push('--allowedTools', ...list);
  }
  if (disableSlashCommands) {
    args.push('--disable-slash-commands');
  }
  if (noSessionPersistence) {
    args.push('--no-session-persistence');
  }
  if (maxTurns !== null && maxTurns !== undefined) {
    args.push('--max-turns', String(maxTurns));
  }
  for (const dir of addDirs) {
    args.push('--add-dir', dir);
  }
  return args;
}

/**
 * @param {object} [opts]
 * @param {string | null} [opts.prompt]
 * @param {string} [opts.stdin]
 * @param {string} [opts.cwd]
 * @param {string} [opts.model]
 * @param {number | null} [opts.maxBudgetUsd]
 * @param {boolean} [opts.sandboxed]
 * @param {string | null} [opts.tools]
 * @param {number | null} [opts.maxTurns]
 * @param {string | null} [opts.outputFormat]
 * @param {string | null} [opts.systemPromptFile]
 * @param {string | string[] | null} [opts.allowedTools]
 * @param {boolean} [opts.disableSlashCommands]
 * @param {boolean} [opts.noSessionPersistence]
 * @param {string[]} [opts.addDirs]
 * @param {string | null} [opts.effort]
 * @param {string} [opts.configDir]
 * @param {string} [opts.bankDir]
 * @param {string} [opts.settingsPath]
 * @param {Record<string, string | undefined>} [opts.env]
 * @param {number} [opts.timeoutMs]
 * @param {typeof nodeSpawn} [opts.spawn]
 */
export async function runClaude({
  prompt,
  stdin = undefined,
  cwd = process.cwd(),
  model = 'role-fast',
  maxBudgetUsd = null,
  sandboxed = false,
  tools = undefined,
  maxTurns = null,
  outputFormat = 'stream-json',
  systemPromptFile = null,
  allowedTools = null,
  disableSlashCommands = false,
  noSessionPersistence = false,
  addDirs = [],
  effort = null,
  configDir,
  bankDir,
  settingsPath,
  env: customEnv = undefined,
  timeoutMs = claudeTimeoutMs(),
  spawn = nodeSpawn,
} = {}) {
  const args = buildClaudeArgs({
    prompt,
    model,
    maxBudgetUsd,
    sandboxed,
    tools,
    maxTurns,
    outputFormat,
    systemPromptFile,
    allowedTools,
    disableSlashCommands,
    noSessionPersistence,
    addDirs,
    effort,
  });
  const env = customEnv ?? envAllowlist({ settingsPath, configDir, bankDir });
  /** @type {import('node:child_process').StdioOptions} */
  const stdio = stdin !== undefined ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'];
  const t0 = Date.now();

  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd, env, stdio });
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
      resolve({ code: 1, stdout, stderr: `${stderr}\n${err.message}`, timedOut, durationMs: Date.now() - t0, cost: 0, toolUses: [], text: '', isError: true, events: [], resultEvent: null });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const parsed = parseStream(stdout);
      const isError = timedOut || code !== 0 || parsed.isError;
      resolve({ code: code ?? 1, stdout, stderr, timedOut, durationMs: Date.now() - t0, ...parsed, isError });
    });
    if (stdin !== undefined) child.stdin?.end(stdin);
  });
}
