// Normalize mapped role transcripts from claude, opencode and agy into one session shape; `normalizeSessionCached` reuses a result until its transcript file changes. Used by: bin/feature/audit/role-invariants.mjs, bin/feature/live/live-rules.mjs, bin/feature/live/live-graphify-use.mjs.
import { existsSync } from 'node:fs';
import { read as readAgy } from '../../source/agy.mjs';
import { read as readClaude, toolExit as claudeToolExit } from '../../source/claude.mjs';
import { readDb as readOpencodeDb, sessionVersion as opencodeSessionVersion } from '../../source/opencode.mjs';
import { splitCommandSegments } from '../../infra/shell-parse.mjs';
import { memoByStat } from '../../infra/fs.mjs';

const SHELL_CLAUSE_PREFIXES = new Set(['do', 'then', 'else', 'elif', '{', '(']);
const ASSIGN_RE = /(?:^|[;\n|&]|&&|\|\|)\s*([A-Za-z_][A-Za-z0-9_]*)=("(?:\\.|[^"\\])*"|'[^']*'|[^\s;&|\n]+)/g;
const VAR_REF_RE = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g;

/** @typedef {{ argv: string[], heredoc: string | null, op: string }} BashSegment */
/** @typedef {{ name: string, args: Record<string, any>, exit: number | null, at: string | null, cwd?: string | null, output?: string, afterTurn?: number }} NormalizedToolCall */
/** @typedef {{ text: string, at: string | null, assistantPrompt?: string }} NormalizedOwnerTurn */
/** @typedef {{ text: string, at: string | null, afterCall: number, afterTurn: number }} NormalizedReply */
/** @typedef {{ cli: string, role: string | null, sessionId: string, transcriptPath: string | null, toolCalls: NormalizedToolCall[], ownerTurns: NormalizedOwnerTurn[], replies?: NormalizedReply[] }} NormalizedSession */

/** @param {string} raw */
function unquoteValue(raw) {
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1);
  }
  return raw;
}

/** @param {string} cmd */
function collectVars(cmd) {
  /** @type {Map<string, string>} */
  const vars = new Map();
  for (const m of cmd.matchAll(ASSIGN_RE)) vars.set(m[1], unquoteValue(m[2]));
  return vars;
}

/** @param {string} token @param {Map<string, string>} vars */
function expandVars(token, vars) {
  if (!vars.size || !token.includes('$')) return token;
  return token.replace(VAR_REF_RE, (full, braced, bare) => {
    const key = braced ?? bare;
    return vars.has(key) ? /** @type {string} */ (vars.get(key)) : full;
  });
}

/**
 * Parse a Bash tool command string into shell-tokenized segments and flattened argv.
 *
 * @param {string} command
 * @returns {{ segments: BashSegment[], argv: string[] }}
 */
export function parseBashArgv(command) {
  const raw = String(command ?? '');
  const vars = collectVars(raw);
  const { segments, heredocs } = splitCommandSegments(raw);
  /** @type {BashSegment[]} */
  const parsed = [];
  for (const seg of segments) {
    let start = 0;
    while (start < seg.tokens.length && SHELL_CLAUSE_PREFIXES.has(seg.tokens[start])) start++;
    const argv = seg.tokens.slice(start).map(t => expandVars(t, vars));
    if (!argv.length) continue;
    parsed.push({
      argv,
      heredoc: seg.heredocIdx >= 0 ? (heredocs[seg.heredocIdx] ?? null) : null,
      op: seg.op,
    });
  }
  return {
    segments: parsed,
    argv: parsed.length === 1 ? parsed[0].argv : parsed.flatMap(s => s.argv),
  };
}

/** @param {unknown} content */
function extractText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
}

/** @param {unknown} content */
function hasToolResult(content) {
  return Array.isArray(content) && content.some(b => b?.type === 'tool_result');
}

/** @param {Record<string, any>} block @param {Record<string, any>} record @param {string} cli @param {string} toolName */
function exitFromResult(block, record, cli, toolName) {
  if (cli === 'claude') return toolName === 'Bash' ? claudeToolExit(block, record) : (block?.is_error ? 1 : 0);
  if (typeof block?.exit === 'number' && Number.isFinite(block.exit)) return block.exit;
  return block?.is_error ? 1 : 0;
}

/**
 * Convert source-reader `records` into the unified normalized session shape.
 *
 * @param {{ cli: string, role?: string | null, sessionId: string, transcriptPath?: string | null }} entry
 * @param {Array<Record<string, any>>} records
 * @returns {NormalizedSession}
 */
export function normalizeRecords(entry, records) {
  /** @type {NormalizedToolCall[]} */
  const toolCalls = [];
  /** @type {NormalizedOwnerTurn[]} */
  const ownerTurns = [];
  /** @type {Map<string, number>} */
  const byToolId = new Map();
  /** @type {NormalizedReply[]} */
  const replies = [];
  let pendingAssistant = '';

  for (const o of records) {
    if (!o || o._sub) continue;
    const at = typeof o.timestamp === 'string' && o.timestamp ? o.timestamp : null;
    const cwd = typeof o.cwd === 'string' && o.cwd ? o.cwd : null;
    const content = o.message?.content;
    const blocks = Array.isArray(content) ? content : [];
    const callsBefore = toolCalls.length;

    for (const b of blocks) {
      if (b?.type === 'tool_use') {
        const input = b.input && typeof b.input === 'object' ? b.input : {};
        const name = String(b.name || '');
        const args = name === 'Bash' ? { ...input, ...parseBashArgv(String(input.command ?? '')) } : { ...input };
        const idx = toolCalls.length;
        toolCalls.push({ name, args, exit: null, at, cwd, output: '', afterTurn: ownerTurns.length });
        if (typeof b.id === 'string' && b.id) byToolId.set(b.id, idx);
      } else if (b?.type === 'tool_result' && typeof b.tool_use_id === 'string' && byToolId.has(b.tool_use_id)) {
        const idx = /** @type {number} */ (byToolId.get(b.tool_use_id));
        toolCalls[idx].exit = exitFromResult(b, o, entry.cli, toolCalls[idx].name);
        const out = extractText(b.content);
        if (out) toolCalls[idx].output = toolCalls[idx].output ? `${toolCalls[idx].output}\n${out}` : out;
      }
    }

    if (o.type === 'assistant' && !o.isMeta && !o._noise) {
      const aText = extractText(content);
      if (aText.trim()) {
        pendingAssistant = pendingAssistant ? `${pendingAssistant}\n${aText}` : aText;
        replies.push({ text: aText, at, afterCall: callsBefore, afterTurn: ownerTurns.length });
      }
    } else if (o.type === 'user' && !o.isMeta && !o._noise && !hasToolResult(content)) {
      const text = extractText(content);
      if (text.trim()) {
        ownerTurns.push(pendingAssistant ? { text, at, assistantPrompt: pendingAssistant } : { text, at });
        pendingAssistant = '';
      }
    }
  }

  return {
    cli: entry.cli,
    role: entry.role ?? null,
    sessionId: entry.sessionId,
    transcriptPath: entry.transcriptPath ?? null,
    toolCalls,
    ownerTurns,
    replies,
  };
}

/**
 * Load and normalize one mapped role session from its CLI transcript owner.
 *
 * @param {{ cli: string, role?: string | null, sessionId: string, transcriptPath?: string | null }} entry
 * @returns {NormalizedSession | null}
 */
export function normalizeSession(entry) {
  if (!entry?.sessionId || !entry?.cli || !entry?.transcriptPath) return null;
  if (entry.cli === 'claude') {
    if (!existsSync(entry.transcriptPath)) return null;
    const { records } = readClaude({ transcript_path: entry.transcriptPath }, entry.sessionId);
    return normalizeRecords(entry, records);
  }
  if (entry.cli === 'agy') {
    if (!existsSync(entry.transcriptPath)) return null;
    const { records } = readAgy({ transcriptPath: entry.transcriptPath }, entry.sessionId);
    return normalizeRecords(entry, records);
  }
  if (entry.cli === 'opencode') {
    const { records } = readOpencodeDb(entry.sessionId, entry.transcriptPath);
    if (records === null) return null;
    return normalizeRecords(entry, records);
  }
  return null;
}

/** @type {Map<string, { key: string, value: NormalizedSession | null }>} */
const normalizedCache = new Map();

/**
 * `normalizeSession` reused until the transcript file changes; an opencode session, whose database changes with every session's writes, is reused until its own message or part rows change. When the opencode version probe cannot read the database ('') the result is returned uncached, so a later call never serves a value pinned under the empty key.
 *
 * @param {{ cli: string, role?: string | null, sessionId: string, transcriptPath?: string | null }} entry
 * @returns {NormalizedSession | null}
 */
export function normalizeSessionCached(entry) {
  const path = entry?.transcriptPath;
  if (!entry?.sessionId || !entry?.cli || !path) return null;
  const id = `${entry.cli}\0${entry.role ?? ''}\0${entry.sessionId}\0${path}`;
  if (entry.cli === 'opencode') {
    const version = opencodeSessionVersion(entry.sessionId, path);
    if (version === '') return normalizeSession(entry);
    return memoByStat(normalizedCache, id, [], () => normalizeSession(entry), { extraKey: () => version });
  }
  return memoByStat(normalizedCache, id, [path], () => normalizeSession(entry));
}
