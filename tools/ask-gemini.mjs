#!/usr/bin/env node
// Drive the Gemini macOS app in the background via `orca computer` and print the answer to stdout. Used by: gemini-research skill.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { cfg } from '../bin/infra/config.mjs';
import { takeLock, releaseLock, refreshLock, lockPath, lockToken } from '../bin/infra/lock.mjs';

const execFileAsync = promisify(execFile);

const BUNDLE_ID = 'com.google.GeminiMacOS';

export const EXIT = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  APP_NOT_RUNNING: 3,
  NO_WINDOW: 4,
  NOT_SIGNED_IN: 5,
  QUOTA_EXCEEDED: 6,
  TIMED_OUT: 7,
  LOCK_BUSY: 8,
  MODEL_UNAVAILABLE: 9,
};

const MODEL_LABELS = {
  neon: 'Neon',
  hydrogen: 'Hydrogen',
};

const QUOTA_PATTERNS = [
  /reached (?:your )?(?:usage )?limit/i,
  /usage limit/i,
  /quota (?:exceeded|reached)/i,
  /too many requests/i,
  /limit reached/i,
];

const UI_STOP_ROLES = new Set(['button', 'menu button', 'popover', 'toolbar', 'splitter']);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class GeminiError extends Error {
  /** @param {number} exitCode @param {string} message */
  constructor(exitCode, message) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** @param {string} treeText */
export function parseTree(treeText) {
  const nodes = [];
  for (const rawLine of String(treeText || '').split('\n')) {
    const match = rawLine.match(/^(\t*)(\d+)\s+(.*)$/);
    if (!match) continue;
    const depth = match[1].length;
    const index = Number(match[2]);
    const rest = match[3];
    nodes.push({
      index,
      depth,
      raw: rawLine,
      text: rest,
      selected: /\(selected\)/.test(rest),
      settable: /\(settable\)/.test(rest),
      disabled: /\(disabled\)/.test(rest),
    });
  }
  return nodes;
}

const stripMeta = (text) => text
  .replace(/,\s*Secondary Actions:.*$/, '')
  .replace(/,\s*Value:.*$/, '')
  .replace(/\s*\((?:selected|settable|disabled)\)/g, '')
  .trim();

const CONTROL_MATCHERS = {
  newChat: (n) => /^button\b/.test(n.text) && /\bNew chat\b/i.test(stripMeta(n.text)),
  input: (n) => n.settable && /^text entry area\b/.test(n.text) && /\bAsk Gemini\b/i.test(stripMeta(n.text)),
  modelPicker: (n) => /^button\b/.test(n.text) && /\bChoose model\b/i.test(stripMeta(n.text)),
  submit: (n) => /^button\b/.test(n.text) && /\bSubmit\b/i.test(stripMeta(n.text)),
  stop: (n) => /^button\b/.test(n.text) && /\bStop(?:\s+(?:generating|response))?\b/i.test(stripMeta(n.text)),
  accountMenu: (n) => /^menu button\b/.test(n.text) && /\bAccount and settings\b/i.test(stripMeta(n.text)),
  signIn: (n) => /^(?:button|text)\b/.test(n.text) && /\bSign in\b/i.test(stripMeta(n.text)),
};

/** @param {ReturnType<typeof parseTree>} nodes @param {keyof typeof CONTROL_MATCHERS} kind */
export function findControl(nodes, kind) {
  const match = CONTROL_MATCHERS[kind];
  if (!match) return null;
  return nodes.find(match) ?? null;
}

const PRIVACY_FOOTER_RE = /^(?:Your privacy & Gemini|Gemini is AI and can make mistakes\b)/i;

function extractNodeContent(text) {
  const clean = stripMeta(text);
  for (const prefix of ['heading ', 'text ', 'cell ']) {
    if (clean.startsWith(prefix)) return clean.slice(prefix.length).trim();
  }
  return '';
}

const RESPONSE_FEEDBACK_RE = /^button\b.*\b(?:Good response|Bad response|Copy response|Regenerate)\b/i;

function findPromptHeadingIndex(nodes, prompt) {
  const normalizedPrompt = String(prompt || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalizedPrompt) return -1;
  const prefix = normalizedPrompt.length >= 40 ? normalizedPrompt.slice(0, 40) : '';
  let lastExactIdx = -1;
  let lastPrefixIdx = -1;
  for (let i = 0; i < nodes.length; i++) {
    const clean = stripMeta(nodes[i].text);
    if (!clean.startsWith('heading ')) continue;
    const headingText = clean.slice('heading '.length).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!headingText) continue;
    if (headingText === normalizedPrompt) {
      lastExactIdx = i;
    } else if (prefix && headingText.startsWith(prefix)) {
      lastPrefixIdx = i;
    }
  }
  return lastExactIdx !== -1 ? lastExactIdx : lastPrefixIdx;
}

function findScrollAncestorDepth(nodes, index) {
  let depth = nodes[index].depth;
  for (let i = index - 1; i >= 0; i--) {
    if (nodes[i].depth >= depth) continue;
    depth = nodes[i].depth;
    if (/^scroll area\b/.test(stripMeta(nodes[i].text))) {
      return nodes[i].depth;
    }
  }
  return -1;
}

/** @param {ReturnType<typeof parseTree>} nodes @param {string} prompt */
export function extractAnswer(nodes, prompt) {
  const headingIdx = findPromptHeadingIndex(nodes, prompt);
  if (headingIdx === -1) return '';
  const scrollDepth = findScrollAncestorDepth(nodes, headingIdx);
  const baseDepth = nodes[headingIdx].depth;
  const lines = [];
  for (let i = headingIdx + 1; i < nodes.length; i++) {
    const node = nodes[i];
    if (scrollDepth >= 0 ? node.depth <= scrollDepth : node.depth < baseDepth) break;
    const clean = stripMeta(node.text);
    if (clean.startsWith('scroll area') && /Value:\s*Ask Gemini/i.test(node.text)) break;
    if (CONTROL_MATCHERS.input(node)) break;
    const roleMatch = clean.match(/^(menu button|table row|text entry area|standard window|split group|scroll area|outline row|toolbar|popover|button|heading|text|cell|list|container|splitter)\b/);
    const role = roleMatch?.[1] ?? '';
    if (UI_STOP_ROLES.has(role)) continue;
    if (role === 'container') {
      const containerText = node.text.trim().slice('container'.length).trim();
      if (PRIVACY_FOOTER_RE.test(containerText)) break;
      if (containerText) {
        lines.push(containerText);
        while (i + 1 < nodes.length && nodes[i + 1].depth > node.depth) i++;
      }
      continue;
    }
    const hasChildren = i + 1 < nodes.length && nodes[i + 1].depth > node.depth;
    if (role === 'cell' && hasChildren) {
      const cellText = clean.slice('cell '.length).trim();
      if (PRIVACY_FOOTER_RE.test(cellText)) break;
      continue;
    }
    const content = extractNodeContent(node.text);
    if (PRIVACY_FOOTER_RE.test(content)) break;
    if (content) lines.push(content);
  }
  return lines.join('\n').trim();
}

/** @param {ReturnType<typeof parseTree>} nodes */
export function extractAccountName(nodes) {
  const accountBtn = findControl(nodes, 'accountMenu');
  if (accountBtn) {
    const valMatch = accountBtn.text.match(/,\s*Value:\s*([^,]+)/);
    if (valMatch && valMatch[1].trim()) return valMatch[1].trim();
  }
  for (const node of nodes) {
    const content = extractNodeContent(node.text);
    const hiMatch = content.match(/^Hi\s+(.+?),\s+what[’']s on your mind\?/i);
    if (hiMatch && hiMatch[1].trim()) return hiMatch[1].trim();
  }
  return '';
}

function collectQuotaScanNodes(nodes, prompt) {
  if (!prompt) return nodes;
  const headingIdx = findPromptHeadingIndex(nodes, prompt);
  if (headingIdx === -1) return nodes;
  const scrollDepth = findScrollAncestorDepth(nodes, headingIdx);
  const baseDepth = nodes[headingIdx].depth;
  const scoped = [];
  for (let i = headingIdx + 1; i < nodes.length; i++) {
    const node = nodes[i];
    if (scrollDepth >= 0 ? node.depth <= scrollDepth : node.depth < baseDepth) break;
    const clean = stripMeta(node.text);
    if (clean.startsWith('scroll area') && /Value:\s*Ask Gemini/i.test(node.text)) break;
    if (CONTROL_MATCHERS.input(node)) break;
    scoped.push(node);
  }
  return scoped;
}

/** @param {ReturnType<typeof parseTree>} nodes @param {string} [accountName] @param {{ checkQuota?: boolean, prompt?: string }} [opts] */
export function detectFailureState(nodes, accountName = '', { checkQuota = true, prompt = '' } = {}) {
  const hasInput = Boolean(findControl(nodes, 'input'));
  const hasAccount = Boolean(findControl(nodes, 'accountMenu'));
  const hasSignIn = Boolean(findControl(nodes, 'signIn'));
  if (hasSignIn && !hasInput && !hasAccount) {
    return {
      code: EXIT.NOT_SIGNED_IN,
      message: 'ask-gemini: Gemini app is not signed in; sign in to Gemini in the app window.',
    };
  }
  if (!checkQuota || findControl(nodes, 'stop')) return null;

  const scanNodes = collectQuotaScanNodes(nodes, prompt);
  if (scanNodes.some((n) => RESPONSE_FEEDBACK_RE.test(stripMeta(n.text)))) {
    return null;
  }

  const account = accountName || extractAccountName(nodes) || 'unknown';
  for (const node of scanNodes) {
    const clean = stripMeta(node.text);
    if (clean.startsWith('heading ')) continue;
    const content = extractNodeContent(node.text);
    if (!content || content.length > 300) continue;
    if (QUOTA_PATTERNS.some((re) => re.test(content))) {
      return {
        code: EXIT.QUOTA_EXCEEDED,
        message: `ask-gemini: Gemini usage limit reached for account "${account}"; switch account in the Gemini app (Account and settings) and rerun.`,
      };
    }
  }
  return null;
}

/** @param {ReturnType<typeof parseTree>} nodes @param {string} prompt */
export function isAnswerComplete(nodes, prompt) {
  if (findControl(nodes, 'stop')) return false;
  return extractAnswer(nodes, prompt).length > 0;
}

/**
 * @template T
 * @param {{ lockDir?: string, waitMs?: number, pollMs?: number, staleMs?: number }} opts
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withGeminiLock(opts, fn) {
  const lockDir = opts.lockDir ?? join(tmpdir(), 'luna-ask-gemini-lock');
  const waitMs = opts.waitMs ?? cfg('timeouts.gemini_lock_wait_ms');
  const pollMs = opts.pollMs ?? cfg('timeouts.gemini_poll_ms');
  const staleMs = opts.staleMs ?? cfg('timeouts.lock_stale_ms');
  const until = Date.now() + waitMs;
  while (!takeLock(lockDir, Date.now(), process.pid, staleMs)) {
    if (Date.now() >= until) {
      throw new GeminiError(
        EXIT.LOCK_BUSY,
        `ask-gemini: another ask-gemini session is using the Gemini window (lock held at ${lockPath(lockDir)}).`,
      );
    }
    await sleep(pollMs);
  }
  const owner = readLockOwner(lockDir);
  const timer = setInterval(() => refreshLock(lockDir, owner), Math.max(pollMs, Math.floor(staleMs / 3)));
  timer.unref?.();
  try {
    return await fn();
  } finally {
    clearInterval(timer);
    releaseLock(lockDir, owner);
  }
}

function readLockOwner(lockDir) {
  try {
    return lockToken(lockDir);
  } catch {
    return null;
  }
}

async function defaultOrcaRunner(args) {
  const cmd = process.env.ORCA_CLI_COMMAND || 'orca';
  const timeout = cfg('timeouts.orca_ms');
  let stdout;
  try {
    ({ stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }));
  } catch (err) {
    const raw = String(err?.stdout || err?.stderr || err?.message || '').trim();
    if (raw.startsWith('{')) {
      return JSON.parse(raw);
    }
    throw new GeminiError(EXIT.ERROR, `ask-gemini: orca command failed: ${raw}`);
  }
  return JSON.parse(stdout);
}

function assertOk(res, context) {
  if (res?.ok) return res.result;
  const code = res?.error?.code;
  const msg = res?.error?.message || context;
  if (code === 'app_not_found') {
    throw new GeminiError(EXIT.APP_NOT_RUNNING, 'ask-gemini: Gemini app is not running; open Gemini and sign in first.');
  }
  if (code === 'window_not_found' || code === 'window_stale') {
    throw new GeminiError(EXIT.NO_WINDOW, 'ask-gemini: Gemini app has no open window; open a Gemini window first.');
  }
  throw new GeminiError(EXIT.ERROR, `ask-gemini: ${context} failed: ${msg}`);
}

async function ensureGeminiWindow(run) {
  const appsRes = assertOk(await run(['computer', 'list-apps', '--json']), 'list-apps');
  const apps = appsRes?.apps ?? [];
  if (!apps.some((a) => a.bundleId === BUNDLE_ID || a.name === 'Gemini')) {
    throw new GeminiError(EXIT.APP_NOT_RUNNING, 'ask-gemini: Gemini app is not running; open Gemini and sign in first.');
  }
  const winRes = assertOk(await run(['computer', 'list-windows', '--app', BUNDLE_ID, '--json']), 'list-windows');
  const windows = winRes?.windows ?? [];
  if (windows.length === 0) {
    throw new GeminiError(EXIT.NO_WINDOW, 'ask-gemini: Gemini app has no open window; open a Gemini window first.');
  }
  return windows[0].id;
}

const windowArgs = (windowId) => (windowId != null ? ['--window-id', String(windowId)] : []);

function findPopoverNodes(nodes) {
  const result = [];
  for (let i = 0; i < nodes.length; i++) {
    if (!/^popover\b/.test(stripMeta(nodes[i].text))) continue;
    const baseDepth = nodes[i].depth;
    for (let j = i + 1; j < nodes.length; j++) {
      if (nodes[j].depth <= baseDepth) break;
      result.push(nodes[j]);
    }
  }
  return result;
}

function findModelOption(nodes, wanted, pickerIndex, { requirePopover = false } = {}) {
  const target = wanted.toLowerCase();
  const matchesOption = (n) =>
    n.index !== pickerIndex &&
    /^button\b/.test(n.text) &&
    !/\bChoose model\b/i.test(stripMeta(n.text)) &&
    stripMeta(n.text).toLowerCase().includes(target);

  const popoverMatch = findPopoverNodes(nodes).find(matchesOption);
  if (popoverMatch) return popoverMatch;
  if (requirePopover) return null;
  return nodes.find(matchesOption) ?? null;
}

async function selectModel(run, windowId, modelKey, initialNodes) {
  const wanted = MODEL_LABELS[modelKey];
  let nodes = initialNodes;
  let picker = findControl(nodes, 'modelPicker');
  if (!picker) return nodes;
  if (stripMeta(picker.text).toLowerCase().includes(wanted.toLowerCase())) return nodes;

  let option = findModelOption(nodes, wanted, picker.index, { requirePopover: true });
  if (!option) {
    const openRes = assertOk(
      await run(['computer', 'click', '--app', BUNDLE_ID, ...windowArgs(windowId), '--element-index', String(picker.index), '--no-screenshot', '--json']),
      'open model picker',
    );
    nodes = parseTree(openRes?.snapshot?.treeText);
    option = findModelOption(nodes, wanted, picker.index);
  }
  if (!option) {
    throw new GeminiError(EXIT.MODEL_UNAVAILABLE, `ask-gemini: model "${wanted}" option not found in model picker.`);
  }
  if (option.disabled) {
    throw new GeminiError(
      EXIT.MODEL_UNAVAILABLE,
      `ask-gemini: model "${wanted}" is unavailable or locked on this account (current: "${stripMeta(picker.text)}").`,
    );
  }
  const pickRes = assertOk(
    await run(['computer', 'click', '--app', BUNDLE_ID, ...windowArgs(windowId), '--element-index', String(option.index), '--no-screenshot', '--json']),
    'select model',
  );
  nodes = parseTree(pickRes?.snapshot?.treeText);
  picker = findControl(nodes, 'modelPicker');
  if (!picker) {
    const stateRes = assertOk(
      await run(['computer', 'get-app-state', '--app', BUNDLE_ID, ...windowArgs(windowId), '--no-screenshot', '--json']),
      'verify model',
    );
    nodes = parseTree(stateRes?.snapshot?.treeText);
    picker = findControl(nodes, 'modelPicker');
  }
  const current = picker ? stripMeta(picker.text) : 'unknown';
  if (!current.toLowerCase().includes(wanted.toLowerCase())) {
    throw new GeminiError(
      EXIT.MODEL_UNAVAILABLE,
      `ask-gemini: model "${wanted}" is unavailable or locked on this account (current: "${current}").`,
    );
  }
  return nodes;
}

async function runAskGemini(opts) {
  const run = opts.runner ?? defaultOrcaRunner;
  const timeoutMs = opts.timeoutMs ?? cfg('timeouts.gemini_ms');
  const pollMs = opts.pollMs ?? cfg('timeouts.gemini_poll_ms');
  const stablePolls = opts.stablePolls ?? cfg('timeouts.gemini_stable_polls_count');
  const modelKey = String(opts.model || 'neon').toLowerCase();
  if (!MODEL_LABELS[modelKey]) {
    throw new GeminiError(EXIT.USAGE, `ask-gemini: unsupported model "${opts.model}"; use neon or hydrogen.`);
  }

  const windowId = await ensureGeminiWindow(run);
  const initialRes = assertOk(
    await run(['computer', 'get-app-state', '--app', BUNDLE_ID, ...windowArgs(windowId), '--no-screenshot', '--json']),
    'get-app-state',
  );
  let nodes = parseTree(initialRes?.snapshot?.treeText);
  let accountName = extractAccountName(nodes);
  const initialFail = detectFailureState(nodes, accountName, { checkQuota: false });
  if (initialFail) throw new GeminiError(initialFail.code, initialFail.message);

  const newChat = findControl(nodes, 'newChat');
  if (newChat && !newChat.selected) {
    const chatRes = assertOk(
      await run(['computer', 'click', '--app', BUNDLE_ID, ...windowArgs(windowId), '--element-index', String(newChat.index), '--no-screenshot', '--json']),
      'open new chat',
    );
    nodes = parseTree(chatRes?.snapshot?.treeText);
    accountName = accountName || extractAccountName(nodes);
  }

  nodes = await selectModel(run, windowId, modelKey, nodes);

  const input = findControl(nodes, 'input');
  if (!input) {
    const fail = detectFailureState(nodes, accountName);
    if (fail) throw new GeminiError(fail.code, fail.message);
    throw new GeminiError(EXIT.ERROR, 'ask-gemini: Ask Gemini input field not found in window.');
  }

  const setRes = assertOk(
    await run([
      'computer', 'set-value', '--app', BUNDLE_ID, ...windowArgs(windowId),
      '--element-index', String(input.index), '--value', opts.prompt, '--no-screenshot', '--json',
    ]),
    'set prompt',
  );
  nodes = parseTree(setRes?.snapshot?.treeText);

  const submit = findControl(nodes, 'submit');
  if (!submit) {
    throw new GeminiError(EXIT.ERROR, 'ask-gemini: Submit button did not appear after setting prompt.');
  }
  const submitRes = assertOk(
    await run(['computer', 'click', '--app', BUNDLE_ID, ...windowArgs(windowId), '--element-index', String(submit.index), '--no-screenshot', '--json']),
    'submit prompt',
  );
  nodes = parseTree(submitRes?.snapshot?.treeText);

  const deadline = Date.now() + timeoutMs;
  let lastAnswer = '';
  let stableCount = 0;

  while (true) {
    const fail = detectFailureState(nodes, accountName, { prompt: opts.prompt });
    if (fail) throw new GeminiError(fail.code, fail.message);

    if (isAnswerComplete(nodes, opts.prompt)) {
      const answer = extractAnswer(nodes, opts.prompt);
      if (answer === lastAnswer) {
        stableCount++;
      } else {
        lastAnswer = answer;
        stableCount = 1;
      }
      if (stableCount >= stablePolls) {
        return { exitCode: EXIT.OK, stdout: answer, stderr: '' };
      }
    } else {
      lastAnswer = '';
      stableCount = 0;
    }

    if (Date.now() >= deadline) {
      throw new GeminiError(EXIT.TIMED_OUT, `ask-gemini: timed out after ${timeoutMs}ms waiting for Gemini response.`);
    }
    await sleep(pollMs);

    const pollRes = assertOk(
      await run(['computer', 'get-app-state', '--app', BUNDLE_ID, ...windowArgs(windowId), '--no-screenshot', '--json']),
      'poll response',
    );
    nodes = parseTree(pollRes?.snapshot?.treeText);
  }
}

/** @param {Parameters<typeof runAskGemini>[0] & { noLock?: boolean, lockDir?: string, lockWaitMs?: number }} opts */
export async function askGemini(opts) {
  try {
    const exec = () => runAskGemini(opts);
    return opts.noLock ? await exec() : await withGeminiLock({ lockDir: opts.lockDir, waitMs: opts.lockWaitMs }, exec);
  } catch (err) {
    if (err instanceof GeminiError) {
      return { exitCode: err.exitCode, stdout: '', stderr: err.message };
    }
    return { exitCode: EXIT.ERROR, stdout: '', stderr: `ask-gemini: ${err?.message || String(err)}` };
  }
}

function parseCliArgs(argv) {
  let model = 'neon';
  let timeoutMs;
  let noLock = false;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--no-lock') { noLock = true; continue; }
    if (arg === '--model' && i + 1 < argv.length) { model = argv[++i]; continue; }
    if (arg.startsWith('--model=')) { model = arg.slice('--model='.length); continue; }
    if (arg === '--timeout' && i + 1 < argv.length) { timeoutMs = Number(argv[++i]); continue; }
    if (arg.startsWith('--timeout=')) { timeoutMs = Number(arg.slice('--timeout='.length)); continue; }
    if (arg.startsWith('-')) throw new GeminiError(EXIT.USAGE, `ask-gemini: unknown option ${arg}`);
    positional.push(arg);
  }
  return { help: false, model, timeoutMs, noLock, prompt: positional.join(' ') };
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  let parsed;
  try {
    parsed = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(EXIT.USAGE);
  }
  if (parsed.help) {
    process.stdout.write('Usage: ask-gemini [--model neon|hydrogen] [--timeout <ms>] [<prompt>]\n');
    process.exit(EXIT.OK);
  }
  const prompt = (parsed.prompt || (await readStdin())).trim();
  if (!prompt) {
    process.stderr.write('ask-gemini: missing prompt; pass as argument or stdin.\n');
    process.exit(EXIT.USAGE);
  }
  const res = await askGemini({
    prompt,
    model: parsed.model,
    timeoutMs: Number.isFinite(parsed.timeoutMs) && parsed.timeoutMs > 0 ? parsed.timeoutMs : undefined,
    noLock: parsed.noLock,
  });
  if (res.stdout) process.stdout.write(`${res.stdout}\n`);
  if (res.stderr) process.stderr.write(`${res.stderr}\n`);
  process.exit(res.exitCode);
}

const isEntry = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  await main();
}
