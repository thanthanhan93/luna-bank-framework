// Headless agy -p runner and stream-json parser. Used by: eval/methods/scenario/scenario.mjs.
import { spawn as nodeSpawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { agyDir } from '../../../bin/infra/roots.mjs';
import { parseBashArgv } from '../../../bin/feature/audit/role-normalize.mjs';
import { envAllowlist } from '../sandbox.mjs';

const DEFAULT_TIMEOUT_MS = 300000;

export function agyTimeoutMs(env = process.env) {
  const raw = Number(env.EVAL_AGY_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMEOUT_MS;
}

/**
 * Build an env allowlist for agy: keeps real HOME, sets MEMORY_BANK and BANK_BG=1, drops ORCA_* vars.
 *
 * @param {object} [opts]
 * @param {NodeJS.ProcessEnv} [opts.baseEnv]
 * @param {string} [opts.bankDir]
 * @param {Record<string, string | undefined>} [opts.extra]
 */
export function agyEnvAllowlist({ baseEnv = process.env, bankDir, extra = {} } = {}) {
  const env = envAllowlist({
    baseEnv,
    settingsPath: null,
    bankDir,
    extra: {
      HOME: baseEnv.HOME || homedir(),
      BANK_BG: '1',
      ...extra,
    },
  });
  delete env.CLAUDE_CONFIG_DIR;
  for (const k of Object.keys(env)) {
    if (k.startsWith('ORCA_')) delete env[k];
  }
  return env;
}

function mapAgyToolCall(step) {
  const rawName = String(step.tool_name ?? step.tool_info?.name ?? '');
  const params = step.tool_info?.parameters && typeof step.tool_info.parameters === 'object'
    ? step.tool_info.parameters
    : {};
  const at = typeof step.timestamp === 'string' && step.timestamp ? step.timestamp : null;
  const output = typeof step.output === 'string'
    ? step.output
    : (typeof step.error === 'string' ? step.error : '');
  const exitMatch = /\bCommand exited with code (\d+)\b/.exec(output);
  const failed = step.state === 'ERROR' || step.state === 'FAILED' || Boolean(step.error);
  const exit = typeof step.exit_code === 'number'
    ? step.exit_code
    : (exitMatch ? Number(exitMatch[1]) : (failed ? 1 : (step.state === 'DONE' ? 0 : null)));

  let name = rawName;
  let args = { ...params };
  if (rawName === 'run_command') {
    name = 'Bash';
    const command = String(params.CommandLine ?? params.command ?? '');
    args = { command, ...parseBashArgv(command) };
  } else if (rawName === 'read_file' || rawName === 'view_file') {
    name = 'Read';
    const file_path = params.Path ?? params.path ?? params.AbsolutePath;
    args = file_path !== undefined ? { file_path: String(file_path) } : {};
  } else if (rawName === 'write_file' || rawName === 'write_to_file') {
    name = 'Write';
    const file_path = params.Path ?? params.path ?? params.TargetFile;
    const content = params.Content ?? params.content ?? params.CodeContent;
    args = {
      ...(file_path !== undefined ? { file_path: String(file_path) } : {}),
      ...(content !== undefined ? { content: String(content) } : {}),
    };
  } else if (rawName === 'edit_file' || rawName === 'replace_file_content' || rawName === 'multi_replace_file_content') {
    name = 'Edit';
    const file_path = params.Path ?? params.path ?? params.TargetFile;
    const old_string = params.Target ?? params.target ?? params.TargetContent;
    const new_string = params.Replacement ?? params.replacement ?? params.ReplacementContent;
    args = {
      ...(file_path !== undefined ? { file_path: String(file_path) } : {}),
      ...(old_string !== undefined ? { old_string: String(old_string) } : {}),
      ...(new_string !== undefined ? { new_string: String(new_string) } : {}),
    };
  } else if (rawName === 'invoke_subagent') {
    name = 'Agent';
    const prompt = params.Prompt ?? params.prompt;
    args = prompt !== undefined ? { prompt: String(prompt) } : {};
  }

  return { name, args, exit, at, output, afterTurn: 1 };
}

/**
 * Parse agy stream-json NDJSON output into normalized toolCalls, edits, reply, and cost.
 *
 * @param {string} raw
 */
export function parseAgyStream(raw) {
  const events = [];
  for (const line of String(raw || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
    }
  }

  const toolSteps = new Map();
  let anonymousIdx = 0;
  const textParts = [];
  let resEv = null;
  let sawError = false;
  let conversationId = null;

  for (const ev of events) {
    if (ev.conversation_id && !conversationId) conversationId = String(ev.conversation_id);
    if (ev.event === 'error' || ev.type === 'error') sawError = true;
    const step = ev.event === 'step_update' ? ev.step_update : (ev.step_type ? ev : null);
    if (step) {
      if (step.conversation_id && !conversationId) conversationId = String(step.conversation_id);
      if (step.step_type === 'tool') {
        const key = typeof step.step_index === 'number' ? `idx:${step.step_index}` : `anon:${anonymousIdx++}`;
        const prev = toolSteps.get(key);
        if (!prev || step.state === 'DONE' || step.state === 'ERROR' || step.state === 'FAILED') {
          toolSteps.set(key, step);
        }
      } else if (step.step_type === 'agent_response' && typeof step.content === 'string') {
        textParts.push(step.content);
      }
    }
    if (ev.event === 'result' && ev.result) {
      resEv = ev.result;
      if (resEv.conversation_id) conversationId = String(resEv.conversation_id);
    }
  }

  const toolCalls = Array.from(toolSteps.values()).map(mapAgyToolCall);
  const edits = [];
  for (const tc of toolCalls) {
    if ((tc.name === 'Edit' || tc.name === 'Write') && typeof tc.args?.file_path === 'string') {
      if (!edits.includes(tc.args.file_path)) edits.push(tc.args.file_path);
    }
  }
  const toolUses = toolCalls.map((tc) => ({ name: tc.name, input: tc.args }));
  const reply = typeof resEv?.response === 'string' ? resEv.response : textParts.join('\n');
  const usage = resEv?.usage && typeof resEv.usage === 'object' ? resEv.usage : null;
  const cost = typeof resEv?.cost === 'number'
    ? resEv.cost
    : (typeof resEv?.total_cost_usd === 'number' ? resEv.total_cost_usd : null);
  const costUnknown = cost === null;
  const statusOk = resEv && (!resEv.status || resEv.status === 'SUCCESS');
  const isError = !statusOk || sawError || events.length === 0;

  return {
    calls: toolCalls,
    toolCalls,
    edits,
    reply,
    text: reply,
    cost,
    costUnknown,
    usage,
    toolUses,
    isError,
    events,
    resultEvent: resEv,
    conversationId,
  };
}

/**
 * agy stream-json `write_file` steps carry only `Path`; the content lives in the agy transcript
 * (`brain/<conversation>/.system_generated/logs/transcript_full.jsonl`). Fill each content-less
 * Write from the transcript's write_file calls to the same path, in order.
 *
 * @param {Array<{ name: string, args: Record<string, any> }>} toolCalls
 * @param {string | null} conversationId
 * @param {string} agyRoot
 */
export function fillWriteContent(toolCalls, conversationId, agyRoot) {
  const pending = toolCalls.filter(tc => tc.name === 'Write' && typeof tc.args.file_path === 'string' && tc.args.content === undefined);
  if (!conversationId || !pending.length) return;
  let text = '';
  try {
    text = readFileSync(join(agyRoot, 'brain', conversationId, '.system_generated', 'logs', 'transcript_full.jsonl'), 'utf8');
  } catch { return; }
  /** @type {Map<string, string[]>} */
  const byPath = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let step = null;
    try { step = JSON.parse(line); } catch { continue; }
    for (const call of Array.isArray(step?.tool_calls) ? step.tool_calls : []) {
      const path = call?.args?.Path;
      const content = call?.args?.Content;
      if ((call.name === 'write_file' || call.name === 'write_to_file') && typeof path === 'string' && typeof content === 'string') {
        byPath.set(path, [...(byPath.get(path) ?? []), content]);
      }
    }
  }
  for (const tc of pending) {
    const next = byPath.get(tc.args.file_path)?.shift();
    if (next !== undefined) tc.args.content = next;
  }
}

/**
 * @param {object} [opts]
 * @param {string | null} [opts.prompt]
 * @param {string | null} [opts.model]
 * @param {string | null} [opts.agent]
 * @param {string | null} [opts.outputFormat]
 * @param {string[]} [opts.addDirs]
 */
export function buildAgyArgs({
  prompt,
  model = null,
  agent = null,
  outputFormat = 'stream-json',
  addDirs = [],
} = {}) {
  const args = prompt !== undefined && prompt !== null ? ['-p', prompt] : ['-p'];
  args.push('--dangerously-skip-permissions');
  if (outputFormat !== null && outputFormat !== undefined) {
    args.push('--output-format', outputFormat);
  }
  if (model) args.push('--model', model);
  if (agent) args.push('--agent', agent);
  for (const dir of addDirs) {
    args.push('--add-dir', dir);
  }
  return args;
}

/**
 * Run `agy -p` headlessly with MEMORY_BANK isolation and ORCA_* stripped.
 *
 * @param {object} [opts]
 * @param {string | null} [opts.prompt]
 * @param {string} [opts.cwd]
 * @param {string | null} [opts.model]
 * @param {string | null} [opts.agent]
 * @param {string[]} [opts.addDirs]
 * @param {string} [opts.bankDir]
 * @param {Record<string, string | undefined>} [opts.env]
 * @param {Record<string, string | undefined>} [opts.extraEnv]
 * @param {string | null} [opts.sandboxProfile]
 * @param {number} [opts.timeoutMs]
 * @param {string} [opts.agyRoot]
 * @param {typeof nodeSpawn} [opts.spawn]
 */
export async function runAgy({
  prompt,
  cwd = process.cwd(),
  model = null,
  agent = null,
  addDirs = [],
  bankDir,
  env: customEnv = undefined,
  extraEnv = {},
  sandboxProfile = null,
  timeoutMs = agyTimeoutMs(),
  agyRoot = agyDir(),
  spawn = nodeSpawn,
} = {}) {
  const agyArgs = buildAgyArgs({ prompt, model, agent, addDirs });
  const env = customEnv ? { ...customEnv } : agyEnvAllowlist({ bankDir, extra: extraEnv });
  for (const k of Object.keys(env)) {
    if (k.startsWith('ORCA_')) delete env[k];
  }
  const cmd = sandboxProfile ? 'sandbox-exec' : 'agy';
  const args = sandboxProfile ? ['-p', sandboxProfile, 'agy', ...agyArgs] : agyArgs;
  const t0 = Date.now();

  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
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
      resolve({
        code: 1,
        stdout,
        stderr: `${stderr}\n${err.message}`,
        timedOut,
        durationMs: Date.now() - t0,
        calls: [],
        toolCalls: [],
        edits: [],
        reply: '',
        text: '',
        cost: null,
        costUnknown: true,
        usage: null,
        toolUses: [],
        isError: true,
        events: [],
        resultEvent: null,
        conversationId: null,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const parsed = parseAgyStream(stdout);
      fillWriteContent(parsed.toolCalls, parsed.conversationId, agyRoot);
      const isError = timedOut || code !== 0 || parsed.isError;
      resolve({
        code: code ?? 1,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - t0,
        ...parsed,
        isError,
      });
    });
  });
}
