// agy session source for the log stub and log-sweep: conversation_summaries.db and brain transcript JSONL -> normalized records. Used by: bin/feature/session/log-stub.mjs, bin/feature/session/log-sweep.mjs
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cfg } from '../infra/config.mjs';
import { memoByStat } from '../infra/fs.mjs';

export const AGY_SESSION_ID_RE =/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const CHUNK = 64 * 1024;
export const agyDir = () => cfg('paths.agy_dir') || join(homedir(), '.gemini', 'antigravity-cli');

export const SWEEP_EVENT = 'agy sweep';
export const idOf = sid => String(sid).slice(0, 8);

export function applies(h) {
  if (h?.cli === 'agy' || h?.hook_event_name === SWEEP_EVENT) return true;
  if (h?.transcriptPath || h?.artifactDirectoryPath || h?.artifact_dir) return true;
  return typeof h?.transcript_path === 'string' && h.transcript_path.includes('/.system_generated/logs/transcript');
}

export function logsTranscript(logsDir) {
  const short = join(logsDir, 'transcript.jsonl');
  if (existsSync(short)) return short;
  const full = join(logsDir, 'transcript_full.jsonl');
  return existsSync(full) ? full : '';
}

function resolveTranscript(h, sid, dir) {
  for (const p of [h?.transcriptPath, h?.transcript_path]) {
    if (typeof p === 'string' && p && existsSync(p)) return { file: p, exists: true };
  }
  for (const ad of [h?.artifactDirectoryPath, h?.artifact_dir]) {
    if (typeof ad === 'string' && ad) {
      const f = logsTranscript(join(ad, '.system_generated', 'logs'));
      if (f) return { file: f, exists: true };
    }
  }
  if (typeof sid === 'string' && AGY_SESSION_ID_RE.test(sid)) {
    const logsDir = join(dir, 'brain', sid, '.system_generated', 'logs');
    const f = logsTranscript(logsDir);
    if (f) return { file: f, exists: true };
    const fallback = h?.transcriptPath || h?.transcript_path || join(logsDir, 'transcript.jsonl');
    return { file: fallback, exists: false };
  }
  return { file: h?.transcriptPath || h?.transcript_path || '', exists: false };
}

function decodeArg(v) {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return v; }
}

function decodeArgs(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) out[k] = decodeArg(v);
  return out;
}

const optStr = v => (v === undefined || v === null ? undefined : String(v));

function mapToolCall(tc, stepIdx, line, idx, pendingIds) {
  const args = decodeArgs(tc?.args);
  const id = `agy_${stepIdx ?? line}_${idx}`;
  pendingIds.push(id);
  const rawName = String(tc?.name || '');
  let name = rawName, input = args;
  if (rawName === 'run_command') {
    name = 'Bash';
    const command = optStr(args.CommandLine ?? args.command);
    input = command === undefined ? {} : { command };
  } else if (rawName === 'read_file') {
    name = 'Read';
    const file_path = optStr(args.Path ?? args.path);
    input = file_path === undefined ? {} : { file_path };
  } else if (rawName === 'write_file') {
    name = 'Write';
    const file_path = optStr(args.Path ?? args.path), content = optStr(args.Content ?? args.content);
    input = { ...(file_path !== undefined ? { file_path } : {}), ...(content !== undefined ? { content } : {}) };
  } else if (rawName === 'edit_file') {
    name = 'Edit';
    const file_path = optStr(args.Path ?? args.path), old_string = optStr(args.Target ?? args.target), new_string = optStr(args.Replacement ?? args.replacement);
    input = { ...(file_path !== undefined ? { file_path } : {}), ...(old_string !== undefined ? { old_string } : {}), ...(new_string !== undefined ? { new_string } : {}) };
  } else if (rawName === 'invoke_subagent') {
    name = 'Agent';
    const prompt = optStr(args.Prompt ?? args.prompt);
    input = prompt === undefined ? {} : { prompt };
  }
  return { type: 'tool_use', id, name, input };
}

function extractUserText(content) {
  const s = String(content ?? '');
  const m = s.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  return m ? m[1] : s;
}

function normalizeTranscript(raw) {
  const records = [], pendingIds = [];
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    const _l = i + 1, timestamp = typeof step.created_at === 'string' ? step.created_at : '';
    if (step.type === 'USER_INPUT') {
      records.push({ type: 'user', timestamp, _l, message: { content: [{ type: 'text', text: extractUserText(step.content) }] } });
    } else if (step.type === 'PLANNER_RESPONSE') {
      if (Array.isArray(step.tool_calls) && step.tool_calls.length) {
        records.push({ type: 'assistant', timestamp, _l, message: { content: step.tool_calls.map((tc, idx) => mapToolCall(tc, step.step_index, _l, idx, pendingIds)) } });
      } else if (step.content) {
        records.push({ type: 'assistant', timestamp, _l, message: { content: [{ type: 'text', text: String(step.content) }] } });
      } else if (timestamp) {
        records.push({ type: 'assistant', timestamp, _l, message: { content: [] } });
      }
    } else if (step.type === 'GENERIC') {
      const callId = pendingIds.shift();
      const isError = step.status === 'ERROR' || Boolean(step.error);
      const content = step.error ? String(step.error) : String(step.content ?? '');
      const exitMatch = /\bCommand exited with code (\d+)\b/.exec(content);
      const exit = exitMatch ? Number(exitMatch[1]) : (isError ? 1 : step.status === 'DONE' ? 0 : null);
      if (callId || isError) {
        records.push({ type: 'assistant', timestamp, _l, message: { content: [{ type: 'tool_result', ...(callId ? { tool_use_id: callId } : {}), is_error: isError, exit, content }] } });
      } else if (timestamp) {
        records.push({ type: 'system', timestamp, _l });
      }
    } else if (timestamp) {
      records.push({ type: 'system', timestamp, _l });
    }
  }
  return records;
}

export function read(h, sid, dir = agyDir()) {
  const { file, exists } = resolveTranscript(h, sid, dir);
  let records = [];
  if (exists) {
    try { records = normalizeTranscript(readFileSync(file, 'utf8')); } catch { records = []; }
  }
  return { records, id8: idOf(sid), pointer: file, signalEveryRun: true, gitBranch: '' };
}

function parseDirectory(urisJson) {
  try {
    const uris = JSON.parse(urisJson);
    const first = Array.isArray(uris) ? uris[0] : null;
    if (typeof first !== 'string' || !first) return '';
    return first.startsWith('file://') ? fileURLToPath(first) : first;
  } catch { return ''; }
}

function lastCreatedAt(file, size) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const start = Math.max(0, size - CHUNK), buf = Buffer.alloc(Math.min(CHUNK, size - start));
    const n = readSync(fd, buf, 0, buf.length, start);
    let lastTs = 0;
    for (const l of buf.toString('utf8', 0, n).split('\n')) {
      if (!l) continue;
      try {
        const o = JSON.parse(l);
        const ms = typeof o?.created_at === 'string' ? Date.parse(o.created_at) : NaN;
        if (Number.isFinite(ms)) lastTs = ms;
      } catch {}
    }
    return lastTs;
  } catch { return 0; } finally { if (fd !== undefined) try { closeSync(fd); } catch {} }
}

function readSummariesSync(dbPath) {
  const copyDir = mkdtempSync(join(tmpdir(), 'agy-sweep-'));
  const copyDb = join(copyDir, 'conversation_summaries.db');
  let h;
  try {
    copyFileSync(dbPath, copyDb);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, copyDb + suffix);
    }
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(copyDb, { readOnly: true });
    return h.prepare('SELECT conversation_id, workspace_uris, parent_conversation_id FROM conversation_summaries').all();
  } catch { return []; } finally {
    try { h?.close(); } catch {}
    try { rmSync(copyDir, { recursive: true, force: true }); } catch {}
  }
}

export function recentSessions(sinceMs, dir = agyDir()) {
  const dbPath = join(dir, 'conversation_summaries.db');
  if (!dir || !existsSync(dir) || !existsSync(dbPath)) return [];
  const out = [];
  for (const r of readSummariesSync(dbPath)) {
    if (r.parent_conversation_id || typeof r.conversation_id !== 'string' || !AGY_SESSION_ID_RE.test(r.conversation_id)) continue;
    const cwd = parseDirectory(r.workspace_uris);
    if (!cwd) continue;
    const file = logsTranscript(join(dir, 'brain', r.conversation_id, '.system_generated', 'logs'));
    if (!file) continue;
    try {
      const st = statSync(file);
      if (!st.isFile() || st.mtimeMs < sinceMs) continue;
      out.push({ session_id: r.conversation_id, transcript_path: file, cwd, mtimeMs: st.mtimeMs, lastRecordTs: lastCreatedAt(file, st.size) });
    } catch {}
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function logsTranscriptFull(logsDir) {
  const full = join(logsDir, 'transcript_full.jsonl');
  if (existsSync(full)) return full;
  const short = join(logsDir, 'transcript.jsonl');
  return existsSync(short) ? short : '';
}

/** @type {Map<string, { key: string, value: any[] }>} */
const summaryMetaCache = new Map();

function readSummaryMetaSync(dbPath) {
  return memoByStat(summaryMetaCache, dbPath, [dbPath, `${dbPath}-wal`, `${dbPath}-shm`], () => copyAndReadSummaryMeta(dbPath), { max: cfg('serve.stat_memo_small_max_count') });
}

function copyAndReadSummaryMeta(dbPath) {
  const copyDir = mkdtempSync(join(tmpdir(), 'agy-meta-'));
  const copyDb = join(copyDir, 'conversation_summaries.db');
  let h;
  try {
    copyFileSync(dbPath, copyDb);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, copyDb + suffix);
    }
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(copyDb, { readOnly: true });
    try {
      return h.prepare('SELECT conversation_id, parent_conversation_id, title, agent_name FROM conversation_summaries').all();
    } catch {
      return h.prepare('SELECT conversation_id, parent_conversation_id FROM conversation_summaries').all();
    }
  } catch { return []; } finally {
    try { h?.close(); } catch {}
    try { rmSync(copyDir, { recursive: true, force: true }); } catch {}
  }
}

/** @param {string} [dir] */
export function agySessionIndex(dir = agyDir()) {
  const transcripts = new Map();
  const titled = [];
  if (!dir || !existsSync(dir)) return { transcripts, titled };
  const brainDir = join(dir, 'brain');
  try {
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !AGY_SESSION_ID_RE.test(entry.name)) continue;
      const f = logsTranscriptFull(join(brainDir, entry.name, '.system_generated', 'logs'));
      if (f) transcripts.set(entry.name, f);
    }
  } catch {}
  const dbPath = join(dir, 'conversation_summaries.db');
  if (existsSync(dbPath)) {
    for (const r of readSummaryMetaSync(dbPath)) {
      if (r.parent_conversation_id || typeof r.conversation_id !== 'string' || !AGY_SESSION_ID_RE.test(r.conversation_id)) continue;
      const title = typeof r.title === 'string' ? r.title : '';
      const agentName = typeof r.agent_name === 'string' ? r.agent_name : '';
      if (title || agentName) titled.push({ sessionId: r.conversation_id, title, agentName });
    }
  }
  return { transcripts, titled };
}
