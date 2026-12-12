// opencode session source for the log stub, skill-use and orca-run: ses_ ids, 'opencode session export', export -> normalized records. Used by: bin/feature/session/log-stub.mjs, bin/feature/session/log-sweep.mjs, bin/feature/audit/skill-use.mjs, bin/feature/audit/collect/orca-run.mjs
import { readFileSync, rmSync, openSync, closeSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { cfg } from '../infra/config.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

const toolPartExit = c => {
  const exit = c?.state?.metadata?.exit;
  if (typeof exit === 'number' && Number.isFinite(exit)) return exit;
  if (c?.state?.status === 'error') return 1;
  if (c?.state?.status === 'completed') return 0;
  return null;
};

const toolPartError = c => {
  const err = c?.state?.error;
  return typeof err === 'string' ? err : (/^(permission\.rejected|aborted)$/.test(err?.type) ? err.type : (err?.message || err?.type || c?.state?.output || ''));
};

/** @param {Record<string, any>} c */
const toolPartContentText = c => {
  const raw = c?.state?.content;
  if (typeof raw === 'string') return raw;
  if (!Array.isArray(raw)) return '';
  return raw.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
};

/**
 * The Claude-shaped tool_use calls one opencode tool part stands for: the single tool map for the export, `readDb` and `v2ToolSessions`.
 *
 * @param {Record<string, any>} c
 * @param {boolean} [includeUnknown]
 * @returns {Array<{ name: string, input: Record<string, any> }>}
 */
function toolUses(c, includeUnknown = false) {
  const i = c.state?.input || {}, n = String(c.name || '').toLowerCase();
  const abs = p => (p ? resolve(String(p)) : '');
  if (n === 'shell' || n === 'bash') return [{ name: 'Bash', input: { command: i.command } }];
  if (n === 'write') return [{ name: 'Write', input: { file_path: abs(i.path || i.filePath), content: i.content } }];
  if (n === 'edit') return [{ name: 'Edit', input: { file_path: abs(i.path || i.filePath), ...(i.content !== undefined ? { content: i.content } : {}), ...(i.oldString ?? i.old_string ? { old_string: i.oldString ?? i.old_string } : {}), ...(i.newString ?? i.new_string ? { new_string: i.newString ?? i.new_string } : {}) } }];
  if (n === 'read') return i.path || i.filePath ? [{ name: 'Read', input: { file_path: abs(i.path || i.filePath) } }] : [];
  if (n === 'skill') return i.id || i.name ? [{ name: 'Skill', input: { skill: i.id ?? i.name } }] : [];
  if (n === 'apply_patch' || n === 'patch') return [...String(i.patchText || '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)].map(([, f]) => ({ name: 'Write', input: { file_path: resolve(f.trim()), content: i.patchText } }));
  return includeUnknown ? [{ name: String(c.name || ''), input: i }] : [];
}

function appendToolPart(out, c, fallbackTs, { includeUnknown = false, includeExit = false } = {}) {
  const rec = (type, t, x) => out.push({ type, timestamp: new Date(t || 0).toJSON(), message: { content: [x] } });
  const created = c.time?.created || fallbackTs;
  for (const { name, input } of toolUses(c, includeUnknown)) rec('assistant', created, { type: 'tool_use', id: c.id, name, input });
  const content = includeExit ? (toolPartError(c) || toolPartContentText(c)) : toolPartError(c);
  rec('assistant', c.time?.completed || created, {
    type: 'tool_result',
    tool_use_id: c.id,
    is_error: c.state?.status === 'error',
    ...(includeExit ? { exit: toolPartExit(c) } : {}),
    content,
  });
}

// Export goes to a file: piped, it is cut at ~300-450KB.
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
    if (m.type === 'assistant' && m.text) rec('assistant', m.time?.created, { type: 'text', text: String(m.text) });
    for (const c of Array.isArray(m.content) ? m.content : []) {
      if (m.type === 'assistant' && c?.type === 'text' && typeof c.text === 'string') { rec('assistant', m.time?.created, { type: 'text', text: c.text }); continue; }
      if (c?.type === 'tool') appendToolPart(out, c, m.time?.created);
    }
  }
  return out;
}

/** @type {{ db: string, h: any, timer: NodeJS.Timeout } | null} */
let probe = null;

/**
 * Cheap change marker for one session in `opencode.db`: row counts and newest `time_updated` of its messages and parts; '' when the database or session is unreadable.
 * A shared read handle serves calls made within `serve.opencode_probe_idle_ms` of each other, then closes.
 *
 * @param {string} sid
 * @param {string} [db]
 */
export function sessionVersion(sid, db = opencodeDbPath()) {
  if (!sid || !db || !existsSync(db)) return '';
  try {
    if (probe && probe.db !== db) { clearTimeout(probe.timer); try { probe.h.close(); } catch {} probe = null; }
    if (!probe) probe = { db, h: new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true }), timer: /** @type {any} */ (null) };
    clearTimeout(probe.timer);
    const cur = probe;
    cur.timer = setTimeout(() => { try { cur.h.close(); } catch {} if (probe === cur) probe = null; }, cfg('serve.opencode_probe_idle_ms'));
    cur.timer.unref();
    const m = cur.h.prepare('SELECT count(*) c, max(time_updated) u FROM session_message WHERE session_id = ?').get(sid);
    let p = { c: 0, u: 0 };
    try { p = cur.h.prepare('SELECT count(*) c, max(time_updated) u FROM session_part WHERE session_id = ?').get(sid); } catch {}
    return `${m.c}:${m.u}:${p.c}:${p.u}`;
  } catch {
    if (probe) { clearTimeout(probe.timer); try { probe.h.close(); } catch {} probe = null; }
    return '';
  }
}

/**
 * Read one OpenCode session directly from `opencode.db` (`session_message` + `session_part`).
 *
 * @param {string} sid
 * @param {string} [db]
 * @returns {{ records: Array<Record<string, any>> | null, id8: string, pointer: string, signalEveryRun: boolean }}
 */
export function readDb(sid, db = opencodeDbPath()) {
  const base = { id8: idOf(sid), pointer: db, signalEveryRun: true };
  if (!sid || !db || !existsSync(db)) return { records: null, ...base };
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    let exists = false;
    for (const t of Object.keys(SESSION_TABLES)) {
      try {
        if (h.prepare(`SELECT 1 FROM ${t} WHERE id = ?`).get(sid)) { exists = true; break; }
      } catch {}
    }
    const msgs = h.prepare('SELECT id, seq, type, time_created, data FROM session_message WHERE session_id = ? ORDER BY seq').all(sid);
    if (!exists && !msgs.length) return { records: null, ...base };
    /** @type {Map<string, Array<Record<string, any>>>} */
    const partsByMsg = new Map();
    try {
      for (const p of h.prepare('SELECT message_id, data FROM session_part WHERE session_id = ? ORDER BY time_created, ordinal').all(sid)) {
        let parsed;
        try { parsed = JSON.parse(/** @type {string} */ (p.data)); } catch { continue; }
        const list = partsByMsg.get(/** @type {string} */ (p.message_id)) ?? [];
        list.push(parsed);
        partsByMsg.set(/** @type {string} */ (p.message_id), list);
      }
    } catch {}
    /** @type {Array<Record<string, any>>} */
    const out = [];
    const rec = (type, t, x) => out.push({ type, timestamp: new Date(t || 0).toJSON(), message: { content: [x] } });
    for (const m of msgs) {
      let d;
      try { d = JSON.parse(/** @type {string} */ (m.data)); } catch { continue; }
      const ts = Number.isFinite(m.time_created) ? m.time_created : d?.time?.created;
      if (m.type === 'user' && d?.text) rec('user', ts, { type: 'text', text: String(d.text) });
      if (m.type === 'assistant') {
        if (d?.text) rec('assistant', ts, { type: 'text', text: String(d.text) });
        const parts = partsByMsg.get(/** @type {string} */ (m.id)) ?? (Array.isArray(d?.content) ? d.content : []);
        for (const c of parts) {
          if (c?.type === 'text' && typeof c.text === 'string') rec('assistant', ts, { type: 'text', text: c.text });
          else if (c?.type === 'tool') appendToolPart(out, c, ts, { includeUnknown: true, includeExit: true });
        }
      }
    }
    return { records: out.map((o, i) => ({ ...o, _l: i + 1 })), ...base };
  } catch {
    return { records: null, ...base };
  } finally {
    try { h?.close(); } catch {}
  }
}

export function applies(h, sid) { return !h.transcript_path && String(sid).startsWith('ses_'); }

export function read(h, sid) {
  return { records: opencodeRecords(sid)?.map((o, i) => ({ ...o, _l: i + 1 })) ?? null, id8: sid.slice(-8), pointer: `opencode session export ${sid}`, signalEveryRun: true };
}

export const SWEEP_EVENT = 'opencode sweep';
export const idOf = sid => String(sid).slice(-8);

// opencode 2.2.6 writes sessions to `session_v2`; older versions wrote `session` (rows copied into session_v2 on upgrade). Either table may be absent.
// lastRecordTs: newest user/assistant session_message time_created (a lower bound on the export's last record timestamp, which the stub's closed: holds);
// time_updated trails it by seconds to hours (idle, system and compaction rows), which would rewrite a closed stub. Legacy `session` (or no messages): time_updated.

const SESSION_TABLES = { session_v2: "(SELECT max(time_created) FROM session_message m WHERE m.session_id = s.id AND m.type IN ('user', 'assistant'))", session: 'NULL' };

export function recentSessions(sinceMs, db = opencodeDbPath()) {
  const byId = new Map();
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    for (const [t, last] of Object.entries(SESSION_TABLES)) {
      let rows = [];
      for (const lr of [last, 'NULL']) {
        try { rows = h.prepare(`SELECT id, directory, time_updated, ${lr} AS last FROM ${t} s WHERE parent_id IS NULL AND time_updated >= ?`).all(sinceMs); break; } catch {}
      }
      for (const r of rows) if (!(byId.get(r.id)?.time_updated >= r.time_updated)) byId.set(r.id, r);
    }
  } catch {} finally { try { h?.close(); } catch {} }
  return [...byId.values()].sort((a, b) => b.time_updated - a.time_updated)
    .map(r => ({ session_id: r.id, cwd: r.directory, mtimeMs: r.time_updated, lastRecordTs: r.last ?? r.time_updated }));
}

/**
 * Tool calls per top-level session, children folded in as `subCalls`; read from `session_part` (since 2026-11-27) and from the message content of messages that have no parts.
 *
 * @param {number} sinceMs
 * @param {string} [db]
 */
export function v2ToolSessions(sinceMs, db = opencodeDbPath()) {
  const parent = new Map(), dir = new Map(), calls = new Map();
  if (!existsSync(db)) return [];
  const h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
  try {
    const tables = new Set(h.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name));
    if (!tables.has('session_v2') || !tables.has('session_message')) return [];
    for (const r of h.prepare('SELECT id, parent_id, directory FROM session_v2').iterate()) { parent.set(r.id, r.parent_id); dir.set(r.id, r.directory); }
    const recent = 'session_id IN (SELECT id FROM session_v2 WHERE time_updated >= ?)';
    const add = (sid, seq, created, c) => {
      for (const { name, input } of toolUses(c)) {
        if (!calls.has(sid)) calls.set(sid, []);
        calls.get(sid).push({ name, input, ts: new Date(c.time?.created || created).toISOString(), line: seq });
      }
    };
    const parse = data => { try { return JSON.parse(/** @type {string} */ (data)); } catch { return null; } };
    if (tables.has('session_part')) {
      for (const p of h.prepare(`SELECT p.session_id, m.seq, p.time_created, p.data FROM session_part p JOIN session_message m ON m.id = p.message_id
        WHERE p.type = 'tool' AND m.type = 'assistant' AND p.${recent} ORDER BY p.session_id, m.seq, p.ordinal`).iterate(sinceMs)) {
        const c = parse(p.data);
        if (c?.type === 'tool') add(p.session_id, p.seq, p.time_created, c);
      }
    }
    const noParts = tables.has('session_part') ? 'AND NOT EXISTS (SELECT 1 FROM session_part p WHERE p.message_id = session_message.id)' : '';
    for (const m of h.prepare(`SELECT session_id, seq, time_created, data FROM session_message WHERE type = 'assistant' AND data LIKE '%"type":"tool"%' ${noParts}
      AND ${recent} ORDER BY session_id, seq`).iterate(sinceMs)) {
      const d = parse(m.data);
      for (const c of Array.isArray(d?.content) ? d.content : []) if (c?.type === 'tool') add(m.session_id, m.seq, m.time_created, c);
    }
  } finally { h.close(); }
  const root = id => { const seen = new Set(); while (parent.get(id) && !seen.has(id)) { seen.add(id); id = parent.get(id); } return id; };
  const out = new Map();
  for (const [id, cs] of calls) {
    cs.sort((a, b) => a.line - b.line);
    const top = root(id);
    if (!out.has(top)) out.set(top, { session: top, cwd: dir.get(top) ?? '', calls: [], subCalls: [] });
    out.get(top)[top === id ? 'calls' : 'subCalls'].push(...cs);
  }
  return [...out.values()].map(s => ({ ...s, start: [...s.calls, ...s.subCalls].map(c => c.ts).sort()[0] }));
}

export function userMessagesBySession(sessionIds, db = opencodeDbPath()) {
  const out = new Map();
  const ids = [...new Set(sessionIds)].filter(id => typeof id === 'string' && id.startsWith('ses_'));
  if (!ids.length || !db || !existsSync(db)) return out;
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    const ph = ids.map(() => '?').join(', ');
    try {
      for (const r of h.prepare(`SELECT id FROM session_v2 WHERE id IN (${ph})`).all(...ids)) out.set(r.id, []);
    } catch {}
    for (const m of h.prepare(`SELECT session_id, time_created, data FROM session_message WHERE type = 'user' AND session_id IN (${ph}) ORDER BY session_id, seq`).all(...ids)) {
      let d = null;
      try { d = JSON.parse(m.data); } catch {}
      const ms = Number.isFinite(m.time_created) ? m.time_created : Date.parse(d?.time?.created);
      if (!Number.isFinite(ms)) continue;
      if (!out.has(m.session_id)) out.set(m.session_id, []);
      out.get(m.session_id).push({ ms, text: String(d?.text ?? '') });
    }
  } catch {} finally { try { h?.close(); } catch {} }
  return out;
}

/** @param {string} [db] */
export function opencodeSessionIndex(db = opencodeDbPath()) {
  const ids = new Set();
  const titled = new Map();
  if (!db || !existsSync(db)) return { dbPath: db, ids, titled: [] };
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    for (const t of Object.keys(SESSION_TABLES)) {
      let rows = [];
      try { rows = h.prepare(`SELECT id, title FROM ${t} WHERE parent_id IS NULL`).all(); } catch { continue; }
      for (const r of rows) {
        if (typeof r.id !== 'string' || !r.id) continue;
        ids.add(r.id);
        if (typeof r.title === 'string' && r.title) titled.set(r.id, r.title);
      }
    }
  } catch {} finally { try { h?.close(); } catch {} }
  return {
    dbPath: db,
    ids,
    titled: [...titled.entries()].map(([sessionId, title]) => ({ sessionId, title })),
  };
}
