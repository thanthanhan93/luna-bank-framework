// opencode session source for the log stub and skill-use: ses_ ids, 'opencode session export', export -> normalized records. Used by: bin/feature/log-stub.mjs, bin/feature/log-sweep.mjs, bin/feature/skill-use.mjs
import { readFileSync, rmSync, openSync, closeSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { cfg } from '../infra/config.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

// opencode export → Claude JSONL records for logStub (shell→Bash; read→Read, skill→Skill, write/edit/apply_patch→Write/Edit, path resolved from cwd; permission.rejected→denial, aborted→interrupt).
// Export goes to a file: piped, it is cut at ~300-450KB. null when opencode is missing or the export fails.
// ponytail: whole export in memory; stream it if one session nears ~100MB.
function opencodeRecords(sid) {
  const tmp = join(tmpdir(), `bank-export-${process.pid}-${sid}.json`), out = [];
  let j; try {
    const fd = openSync(tmp, 'w');
    try { execFileSync('opencode', ['session', 'export', sid], { stdio: ['ignore', fd, 'ignore'], timeout: cfg('timeouts.opencode_ms') }); } finally { closeSync(fd); }
    j = JSON.parse(readFileSync(tmp, 'utf8'));
  } catch { return null; } finally { rmSync(tmp, { force: true }); }
  const rec = (type, t, x) => out.push({ type, timestamp: new Date(t || 0).toJSON(), message: { content: [x] } });
  for (const m of Array.isArray(j?.messages) ? j.messages : []) {
    if (m.type === 'user' && m.text) rec('user', m.time?.created, { type: 'text', text: String(m.text) });
    if (m.type === 'assistant' && m.text) rec('assistant', m.time?.created, { type: 'text', text: String(m.text) }); // final-message excerpt (absent in exports that carry text only on user messages)
    for (const c of Array.isArray(m.content) ? m.content : []) {
      if (c?.type !== 'tool') continue;
      const i = c.state?.input || {}, n = String(c.name).toLowerCase(), use = (name, input) => rec('assistant', c.time?.created, { type: 'tool_use', id: c.id, name, input });
      if (n === 'shell' || n === 'bash') use('Bash', { command: i.command });
      else if (n === 'write' || n === 'edit') use(n === 'write' ? 'Write' : 'Edit', { file_path: resolve(String(i.path || i.filePath || '')), content: i.content });
      else if (n === 'read') { if (i.path || i.filePath) use('Read', { file_path: resolve(String(i.path || i.filePath)) }); }
      else if (n === 'skill') { if (i.id || i.name) use('Skill', { skill: i.id ?? i.name }); }
      else if (n === 'apply_patch' || n === 'patch') for (const [, f] of String(i.patchText || '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) use('Write', { file_path: resolve(f.trim()), content: i.patchText });
      const err = c.state?.error, errText = typeof err === 'string' ? err : (/^(permission\.rejected|aborted)$/.test(err?.type) ? err.type : (err?.message || err?.type || c.state?.output || ''));
      rec('assistant', c.time?.completed, { type: 'tool_result', tool_use_id: c.id, is_error: c.state?.status === 'error', content: errText });
    }
  }
  return out;
}

export function applies(h, sid) { return !h.transcript_path && String(sid).startsWith('ses_'); }

export function read(h, sid) {
  return { records: opencodeRecords(sid)?.map((o, i) => ({ ...o, _l: i + 1 })) ?? null, id8: sid.slice(-8), pointer: `opencode session export ${sid}`, signalEveryRun: true };
}

export const SWEEP_EVENT = 'opencode sweep'; // hook_event_name the sweep replays through the log stub writer (no transcript_path + ses_ id, so applies() matches)
export const idOf = sid => String(sid).slice(-8); // stub filename id of a session

// opencode 2.2.6 writes sessions to `session_v2`; older versions wrote `session` (rows copied into session_v2 on upgrade). Either table may be absent.
// lastRecordTs: newest user/assistant session_message time_created (a lower bound on the export's last record timestamp, which the stub's closed: holds);
// time_updated trails it by seconds to hours (idle, system and compaction rows), which would rewrite a closed stub. Legacy `session` (or no messages): time_updated.
// opencode's SQLite store: `paths.opencode_db`, else $XDG_DATA_HOME (default ~/.local/share)/opencode/opencode.db.

const SESSION_TABLES = { session_v2: "(SELECT max(time_created) FROM session_message m WHERE m.session_id = s.id AND m.type IN ('user', 'assistant'))", session: 'NULL' };

// Top-level opencode sessions updated since sinceMs, newest first, read from opencode's own SQLite store (`opencode session list` covers the cwd project only).
// node:sqlite is loaded here, not at import: log-stub imports this module on the adapter's spawn path. Never throws; a missing or unreadable store or table -> no rows from it.
export function list(sinceMs, db = opencodeDbPath()) {
  const byId = new Map();
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    for (const [t, last] of Object.entries(SESSION_TABLES)) {
      let rows = [];
      for (const lr of [last, 'NULL']) { // session_message absent: retry without it
        try { rows = h.prepare(`SELECT id, directory, time_updated, ${lr} AS last FROM ${t} s WHERE parent_id IS NULL AND time_updated >= ?`).all(sinceMs); break; } catch { /* table absent in this version */ }
      }
      for (const r of rows) if (!(byId.get(r.id)?.time_updated >= r.time_updated)) byId.set(r.id, r);
    }
  } catch { /* missing or unreadable store */ } finally { try { h?.close(); } catch { /* ignore */ } }
  return [...byId.values()].sort((a, b) => b.time_updated - a.time_updated)
    .map(r => ({ session_id: r.id, cwd: r.directory, mtimeMs: r.time_updated, lastRecordTs: r.last ?? r.time_updated }));
}

// opencode v2 tool name -> the Claude tool shape skill-use reads; other tools are not mapped.
const V2_TOOLS = {
  shell: i => ['Bash', { command: i.command }],
  bash: i => ['Bash', { command: i.command }],
  read: i => ['Read', { file_path: i.path ?? i.filePath }],
  skill: i => ['Skill', { skill: i.id ?? i.name }],
};

// Top-level opencode v2 sessions updated since sinceMs with their tool calls, from `session_v2` + `session_message` (read-only; v2 stopped
// writing the legacy `session`/`part` tables on 2026-10-01). One { session, cwd, start, calls, subCalls } per top-level session with a tool call:
// calls = its own Bash/Read/Skill calls { name, input, ts, line }, subCalls = those of its child sessions at any depth (`parent_id`), line = message seq.
// start = ISO time of its first call. A missing store or v2 table -> []; any other read error throws, so the audit snapshot is marked partial.
export function toolSessions(sinceMs, db = opencodeDbPath()) {
  const parent = new Map(), dir = new Map(), calls = new Map();
  if (!existsSync(db)) return [];
  const h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
  try {
    if (h.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('session_v2', 'session_message')").get().n < 2) return [];
    for (const r of h.prepare('SELECT id, parent_id, directory FROM session_v2').iterate()) { parent.set(r.id, r.parent_id); dir.set(r.id, r.directory); }
    const msgs = h.prepare(`SELECT session_id, seq, time_created, data FROM session_message WHERE type = 'assistant' AND data LIKE '%"type":"tool"%'
      AND session_id IN (SELECT id FROM session_v2 WHERE time_updated >= ?) ORDER BY session_id, seq`);
    for (const m of msgs.iterate(sinceMs)) {
      let d; try { d = JSON.parse(m.data); } catch { continue; }
      for (const c of Array.isArray(d?.content) ? d.content : []) {
        const map = c?.type === 'tool' && V2_TOOLS[String(c.name).toLowerCase()];
        if (!map) continue;
        const [name, input] = map(c.state?.input || {});
        if (!calls.has(m.session_id)) calls.set(m.session_id, []);
        calls.get(m.session_id).push({ name, input, ts: new Date(c.time?.created || m.time_created).toISOString(), line: m.seq });
      }
    }
  } finally { h.close(); }
  const root = id => { const seen = new Set(); while (parent.get(id) && !seen.has(id)) { seen.add(id); id = parent.get(id); } return id; };
  const out = new Map();
  for (const [id, cs] of calls) {
    const top = root(id);
    if (!out.has(top)) out.set(top, { session: top, cwd: dir.get(top) ?? '', calls: [], subCalls: [] });
    out.get(top)[top === id ? 'calls' : 'subCalls'].push(...cs);
  }
  return [...out.values()].map(s => ({ ...s, start: [...s.calls, ...s.subCalls].map(c => c.ts).sort()[0] }));
}
