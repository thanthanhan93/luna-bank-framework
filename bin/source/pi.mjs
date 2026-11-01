// pi session source for the log stub: pi events, reads h.transcript_path (pi session JSONL) directly, no export step. Used by: bin/feature/log-stub.mjs, bin/feature/log-sweep.mjs
// pi JSONL (pi-docs/session-format.md, pi-docs/message-types.md): line 1 a SessionHeader {"type":"session","version":3,"id",...,"cwd"},
// then typed entries {type,id,parentId,timestamp(ISO),...}. Message entries carry message:{role:'user'|'assistant'|'toolResult'|'system'|...,
// content,timestamp(unix ms)}: user content string|(Text|Image)[]; assistant content (Text|Thinking|ToolCall)[] with ToolCall
// {type:'toolCall',id,name,arguments} plus model/usage/stopReason; toolResult {toolCallId,toolName,content:(Text|Image)[],isError}.
// Mapping to the normalized contract (the normalized-record contract in bin/feature/log-stub.mjs): user -> user (string content kept, Text/Image items as-is); assistant text/thinking
// kept, toolCall -> {type:'tool_use',id,name,input:arguments} with bash->Bash, write/edit->Write/Edit (path resolved against the header cwd),
// read->Read, others unchanged; toolResult -> assistant record with {type:'tool_result',tool_use_id,is_error,content:text-joined}; other roles
// (system, bashExecution, custom, ...) and non-message entries skipped. Garbage lines skipped; unreadable file -> null (pointer-only stub).
import { readFileSync, readdirSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';

const NAMES = { bash: 'Bash', write: 'Write', edit: 'Edit', read: 'Read' };

function piRecords(file) {
  let text; try { text = readFileSync(file, 'utf8'); } catch { return null; }
  const out = []; let cwd = '';
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    let e; try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e?.type === 'session') { if (typeof e.cwd === 'string') cwd = e.cwd; continue; }
    if (e?.type !== 'message' || !e.message) continue;
    const m = e.message, ts = e.timestamp || new Date(m.timestamp || 0).toJSON();
    if (m.role === 'user') out.push({ type: 'user', timestamp: ts, message: { content: m.content }, _l: i + 1 });
    else if (m.role === 'assistant' && Array.isArray(m.content)) {
      const content = m.content.flatMap(x => {
        if (x?.type !== 'toolCall') return [x];
        const a = x.arguments || {}, n = String(x.name).toLowerCase();
        const filePath = () => resolve(cwd || '.', String(a.path || a.filePath || a.file_path || ''));
        const input = n === 'write' || n === 'edit' ? { file_path: filePath(), content: a.content }
          : n === 'read' ? { file_path: filePath() }
          : n === 'bash' ? { command: a.command } : a;
        return [{ type: 'tool_use', id: x.id, name: NAMES[n] || x.name, input }];
      });
      out.push({ type: 'assistant', timestamp: ts, message: { content }, _l: i + 1 });
    } else if (m.role === 'toolResult') {
      const content = Array.isArray(m.content) ? m.content.map(b => b?.text || '').join('\n') : String(m.content ?? '');
      out.push({ type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: m.toolCallId, is_error: !!m.isError, content }] }, _l: i + 1 });
    }
  }
  return out;
}

export function applies(h, sid) { return typeof h.hook_event_name === 'string' && h.hook_event_name.startsWith('pi'); }

export function read(h, sid) {
  return { records: piRecords(h.transcript_path), id8: idOf(sid), pointer: h.transcript_path, signalEveryRun: false };
}

export const SWEEP_EVENT = 'pi sweep'; // hook_event_name the sweep replays through the log stub writer (starts with 'pi', so applies() matches)
export const idOf = sid => String(sid).slice(-8); // stub filename id of a session

const HEAD = 8 * 1024, TAIL = 64 * 1024;
// Bytes [from, from+len) of f as utf8 (len clamped to the file size). Never throws; unreadable -> ''.
function chunk(f, from, len, size) {
  let fd;
  try {
    fd = openSync(f, 'r');
    const start = Math.max(0, from), buf = Buffer.alloc(Math.min(len, size - start));
    const n = readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8', 0, n);
  } catch { return ''; } finally { if (fd !== undefined) try { closeSync(fd); } catch { /* ignore */ } }
}

// Recent pi sessions under root (<root>/<dir>/*.jsonl), newest first; id and cwd from the header line, files without a session header skipped.
// Reads only the first 8 KB and last 64 KB of each file; lastRecordTs = ms of the last line with an ISO entry `timestamp` or a numeric `message.timestamp`. Never throws.
export function list(sinceMs, root = join(homedir(), '.pi', 'agent', 'sessions')) {
  const out = [];
  try {
    for (const dir of readdirSync(root)) {
      let files;
      try { files = readdirSync(join(root, dir)).filter(f => f.endsWith('.jsonl')); } catch { continue; }
      for (const f of files) {
        try {
          const p = join(root, dir, f), st = statSync(p);
          if (!st.isFile() || st.mtimeMs < sinceMs) continue;
          let h; try { h = JSON.parse(chunk(p, 0, HEAD, st.size).split('\n')[0]); } catch { continue; }
          if (h?.type !== 'session' || typeof h.id !== 'string') continue;
          let lastRecordTs = 0;
          const lines = chunk(p, st.size - TAIL, TAIL, st.size).split('\n');
          for (let i = lines.length - 1; i >= 0 && !lastRecordTs; i--) {
            let e; try { e = JSON.parse(lines[i]); } catch { continue; }
            if (!e || typeof e !== 'object' || e.type === 'session') continue;
            const t = typeof e.timestamp === 'string' ? Date.parse(e.timestamp) : typeof e.message?.timestamp === 'number' ? e.message.timestamp : 0;
            if (t) lastRecordTs = t;
          }
          out.push({ session_id: h.id, transcript_path: p, cwd: typeof h.cwd === 'string' ? h.cwd : '', mtimeMs: st.mtimeMs, lastRecordTs });
        } catch { /* skip unreadable file */ }
      }
    }
  } catch { return []; }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
