// Tool event feature: parses hook PostToolUse / PreToolUse --scan-transcript payloads and appends tool-event records fail-open. Used by: bin/cmd/tool-event.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { project } from '../../infra/git.mjs';
import { read as readClaude, toolExit } from '../../source/claude.mjs';
import { initCacheDir, toolEventsStateDir } from '../../entity/cache.mjs';
import { sidSafe } from '../../entity/guard-signal.mjs';
import { appendToolEvent, TOOL_EVENT_CLIS } from '../../entity/tool-event.mjs';

/** @param {string[]} args */
function parseArgs(args) {
  let cli = 'claude';
  let scanTranscript = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--scan-transcript') scanTranscript = true;
    else if (a === '--cli' && args[i + 1]) cli = args[++i];
    else if (a.startsWith('--cli=')) cli = a.slice(6);
  }
  return { cli: TOOL_EVENT_CLIS.includes(cli) ? cli : 'claude', scanTranscript };
}

/** @param {unknown} content */
function blockText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : '')).filter(Boolean).join('\n');
  return '';
}

/** @param {string} cli @param {unknown} tr */
function extractOutcome(cli, tr) {
  const obj = tr && typeof tr === 'object' && !Array.isArray(tr) ? /** @type {Record<string, unknown>} */ (tr) : null;
  if (cli === 'opencode') {
    const exit = obj && typeof obj.exit === 'number' && Number.isFinite(obj.exit) ? obj.exit : null;
    const isErr = Boolean(obj && (obj.is_error === true || (exit !== null && exit !== 0) || obj.status === 'error'));
    return {
      ok: !isErr,
      exit,
      error: isErr ? (typeof obj?.error === 'string' && obj.error ? obj.error : typeof obj?.text === 'string' && obj.text ? obj.text : (exit !== null ? `Exit code ${exit}` : 'tool error')) : undefined,
    };
  }
  if (cli === 'agy') {
    const exit = obj && typeof obj.exit === 'number' && Number.isFinite(obj.exit) ? obj.exit : null;
    const errStr = obj && typeof obj.error === 'string' ? obj.error : '';
    const isErr = Boolean(obj && (obj.is_error === true || errStr.length > 0));
    return { ok: !isErr, exit, error: isErr ? errStr : undefined };
  }
  const isErr = Boolean(obj && obj.is_error === true);
  const exit = isErr ? (obj && typeof obj.exit === 'number' && Number.isFinite(obj.exit) ? obj.exit : null) : 0;
  return { ok: !isErr, exit, error: isErr ? (typeof obj?.error === 'string' ? obj.error : blockText(obj?.content)) : undefined };
}

/** @param {Record<string, unknown>} ev @param {string} bank @param {string} proj */
function scanClaudeTranscript(ev, bank, proj) {
  const sid = typeof ev.session_id === 'string' ? ev.session_id : '';
  const transcriptPath = typeof ev.transcript_path === 'string' ? ev.transcript_path : '';
  if (!sid || !transcriptPath) return;

  const stateDir = toolEventsStateDir(bank);
  const stateFile = join(stateDir, `${sidSafe(sid) || 'nosid'}.json`);
  let lastTs = '';
  if (existsSync(stateFile)) {
    try {
      const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
      if (typeof parsed?.lastTs === 'string') lastTs = parsed.lastTs;
    } catch (e) { console.error(`bank: tool-event: ${e instanceof Error ? e.message : String(e)}`); }
  }

  const { records } = readClaude({ transcript_path: transcriptPath }, sid);
  const toolNameById = new Map();
  for (const r of records) {
    if (r?._sub || r?.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    for (const b of r.message.content) {
      if (b?.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string') toolNameById.set(b.id, b.name);
    }
  }

  let maxTs = lastTs;
  for (const r of records) {
    if (r?._sub || r?.type !== 'user' || !Array.isArray(r.message?.content)) continue;
    const ts = typeof r.timestamp === 'string' ? r.timestamp : '';
    if (!ts || !Number.isFinite(Date.parse(ts))) continue;
    if (lastTs && ts <= lastTs) continue;
    for (const b of r.message.content) {
      if (b?.type !== 'tool_result' || b.is_error !== true) continue;
      const tool = toolNameById.get(b.tool_use_id) || 'unknown';
      const exit = toolExit(b, r);
      const error = blockText(b.content);
      if (appendToolEvent({ ts, sid, cli: 'claude', tool, ok: false, exit, error }, { bank, project: proj, sid, now: new Date(ts) }) && ts > maxTs) {
        maxTs = ts;
      }
    }
  }

  if (maxTs > lastTs) {
    try {
      initCacheDir(bank, { ignoreGitignoreError: true });
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(stateFile, JSON.stringify({ lastTs: maxTs }) + '\n');
    } catch (e) { console.error(`bank: tool-event: ${e instanceof Error ? e.message : String(e)}`); }
  }
}

/** @param {string[]} args @param {string} rawStdin @param {{ bank?: string, now?: Date }} [opts] */
export function toolEventHook(args, rawStdin, { bank = BANK, now = new Date() } = {}) {
  let ev;
  try { ev = JSON.parse(rawStdin); } catch (e) { console.error(`bank: tool-event: ${e instanceof Error ? e.message : String(e)}`); return; }
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return;
  const { cli, scanTranscript } = parseArgs(args);
  const cwd = typeof ev.cwd === 'string' ? ev.cwd : '';
  const proj = cwd ? (project(cwd) || '') : '';
  if (scanTranscript) {
    scanClaudeTranscript(ev, bank, proj);
    return;
  }
  const sid = typeof ev.session_id === 'string' ? ev.session_id : '';
  const tool = typeof ev.tool_name === 'string' ? ev.tool_name : '';
  if (!sid || !tool) return;
  const { ok, exit, error } = extractOutcome(cli, ev.tool_response);
  appendToolEvent({ ts: now.toISOString(), sid, cli, tool, ok, exit, ...(ok ? {} : { error }) }, { bank, project: proj, sid, now });
}
