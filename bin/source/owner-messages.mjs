// Owner messages source: owner words read from Claude, OpenCode and agy session transcripts. Used by: bin/feature/setup/group-learn.mjs.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { claudeProjectsDir, agyDir, HOME } from '../infra/roots.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

const NOT_OWNER = /^\s*(<|Caveat|This session is being|Base directory|\[(Request|Orca|Your )|You are |You have \d+ orchestration|Generate a short|─+ ?From:|Read [~/]|# |\/|=== )|From: ORCA_|TASK_ID|Dispatch ID|worker_done|spawned by another session/;

/** @param {unknown} text */
export function ownWords(text) {
  let s = String(text ?? '');
  const m = s.match(/Original human instruction[^\n]*:\n([\s\S]*)$/);
  if (m) s = m[1];
  s = s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '');
  s = s.replace(/<quoted_room_history>[\s\S]*?<\/quoted_room_history>/g, '');
  s = s.replace(/\[Orca:[^\]]*\]/g, '');
  return s.trim();
}

/** @param {unknown} text */
export function isOwnerMessage(text) {
  const w = ownWords(text);
  return w !== '' && !NOT_OWNER.test(w);
}

/** @param {unknown} rows */
export function filterOwnerMessages(rows) {
  const list = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r.msg !== 'string') continue;
    const msg = ownWords(r.msg);
    if (!msg || !isOwnerMessage(msg)) continue;
    list.push({ ...r, msg });
  }
  const openings = new Map();
  for (const r of list) {
    if (r.msg.length < 80) continue;
    const key = r.msg.slice(0, 80);
    const sids = openings.get(key) || new Set();
    sids.add(r.sid);
    openings.set(key, sids);
  }
  const templated = new Set();
  for (const [key, sids] of openings) if (sids.size >= 3) templated.add(key);
  const seen = new Set();
  const kept = [];
  for (const r of list) {
    if (r.msg.length >= 80 && templated.has(r.msg.slice(0, 80))) continue;
    const ms = Number(r.ms) || 0;
    const key = r.msg.slice(0, 200) + Math.floor(ms / 60000);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ ...r, ms });
  }
  kept.sort((a, b) => a.ms - b.ms);
  return kept.map((r, i) => ({
    n: i + 1,
    ms: r.ms,
    d: new Date(r.ms).toISOString().slice(0, 16),
    cli: r.cli,
    cwd: r.cwd,
    before: String(r.before || '').slice(-2500),
    msg: r.msg.slice(0, 900),
    sid: r.sid,
  }));
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(c => c && c.type === 'text' && typeof c.text === 'string').map(c => c.text).join('\n');
}

function readJsonl(file) {
  let raw;
  try { raw = readFileSync(file, 'utf8'); }
  catch (e) { console.error(`bank: owner messages: ${file}: ${/** @type {Error} */ (e).message}`); return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o && typeof o === 'object') out.push(o);
    } catch (e) { console.error(`bank: owner messages: ${file}: ${/** @type {Error} */ (e).message}`); }
  }
  return out;
}

function orcaProjectsDirs(home) {
  const base = join(home, 'Library', 'Application Support', 'orca', 'claude-profiles');
  let names;
  try { names = readdirSync(base); }
  catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') console.error(`bank: owner messages: ${base}: ${/** @type {Error} */ (e).message}`);
    return [];
  }
  const out = [];
  for (const n of names) {
    const d = join(base, n, 'home', 'projects');
    if (existsSync(d)) out.push(d);
  }
  return out;
}

function readClaudeFile(file, inGroup, sinceMs) {
  let st;
  try { st = statSync(file); }
  catch (e) { console.error(`bank: owner messages: ${file}: ${/** @type {Error} */ (e).message}`); return []; }
  if (!st.isFile() || st.mtimeMs < sinceMs) return [];
  const recs = readJsonl(file);
  const cwd = (recs.find(r => typeof r.cwd === 'string') || {}).cwd || '';
  if (!cwd || !inGroup(cwd)) return [];
  const out = [];
  let before = '';
  for (const r of recs) {
    if (r.isSidechain === true || r.isMeta === true) continue;
    const text = textOf(r.message?.content);
    if (!text) continue;
    if (r.type === 'assistant') { before = text; continue; }
    if (r.type !== 'user') continue;
    out.push({ ms: Date.parse(r.timestamp), cli: 'claude', sid: file, cwd, before, msg: text });
  }
  return out;
}

function readClaudeRows(roots, inGroup, sinceMs) {
  const out = [];
  for (const root of roots || []) {
    let entries;
    try { entries = readdirSync(root); }
    catch (e) {
      const code = /** @type {NodeJS.ErrnoException} */ (e)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') console.error(`bank: owner messages: ${root}: ${/** @type {Error} */ (e).message}`);
      continue;
    }
    for (const d of entries) {
      const dir = join(root, d);
      let files;
      try { files = readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort(); }
      catch (e) { console.error(`bank: owner messages: ${dir}: ${/** @type {Error} */ (e).message}`); continue; }
      for (const f of files) out.push(...readClaudeFile(join(dir, f), inGroup, sinceMs));
    }
  }
  return out;
}

function readOpencodeRows(dbPath, inGroup, sinceMs) {
  if (!dbPath || !existsSync(dbPath)) return [];
  let db;
  const out = [];
  try {
    db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(dbPath, { readOnly: true });
    const sessions = db.prepare('select id, directory from session_v2 where parent_id is null and time_updated >= ?').all(sinceMs);
    for (const s of sessions) {
      if (!s.directory || !inGroup(s.directory)) continue;
      const msgs = db.prepare("select type, time_created as ms, data from session_message where session_id = ? and type in ('user','assistant') order by time_created, id").all(s.id);
      let before = '';
      for (const m of msgs) {
        let j;
        try { j = JSON.parse(m.data); }
        catch (e) { console.error(`bank: owner messages: opencode ${s.id}: ${/** @type {Error} */ (e).message}`); continue; }
        const text = j?.text ?? textOf(j?.content);
        if (!text) continue;
        if (m.type === 'assistant') { before = String(text); continue; }
        out.push({ ms: Number(m.ms), cli: 'opencode', sid: s.id, cwd: s.directory, before, msg: String(text) });
      }
    }
  } catch (e) {
    console.error(`bank: owner messages: ${dbPath}: ${/** @type {Error} */ (e).message}`);
  } finally {
    try { db?.close(); }
    catch (e) { console.error(`bank: owner messages: ${dbPath}: ${/** @type {Error} */ (e).message}`); }
  }
  return out;
}

function parseAgyCwd(workspaceUris) {
  const raw = String(workspaceUris ?? '');
  let uris = null;
  try { uris = JSON.parse(raw); }
  catch (e) { console.error(`bank: owner messages: agy workspace_uris: ${/** @type {Error} */ (e).message}`); }
  if (Array.isArray(uris)) {
    for (const u of uris) {
      if (typeof u !== 'string' || !u) continue;
      if (u.startsWith('file://')) {
        try { return decodeURI(u.slice('file://'.length)); }
        catch (e) { console.error(`bank: owner messages: agy uri ${u}: ${/** @type {Error} */ (e).message}`); return ''; }
      }
      return u;
    }
    return '';
  }
  const m = raw.match(/file:\/\/([^"\],]+)/);
  if (!m) return '';
  try { return decodeURI(m[1]); }
  catch (e) { console.error(`bank: owner messages: agy uri ${raw}: ${/** @type {Error} */ (e).message}`); return ''; }
}

function agyTranscriptFile(agyPath, id) {
  const logs = join(agyPath, 'brain', id, '.system_generated', 'logs');
  const full = join(logs, 'transcript_full.jsonl');
  if (existsSync(full)) return full;
  const short = join(logs, 'transcript.jsonl');
  return existsSync(short) ? short : '';
}

function readAgyRows(agyPath, inGroup, sinceMs) {
  if (!agyPath) return [];
  const dbPath = join(agyPath, 'conversation_summaries.db');
  if (!existsSync(dbPath)) return [];
  let db;
  const out = [];
  try {
    db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(dbPath, { readOnly: true });
    const convs = db.prepare("select conversation_id, workspace_uris from conversation_summaries where coalesce(parent_conversation_id,'')=''").all();
    for (const c of convs) {
      const cwd = parseAgyCwd(c.workspace_uris);
      if (!cwd || !inGroup(cwd)) continue;
      const file = agyTranscriptFile(agyPath, c.conversation_id);
      if (!file) continue;
      let st;
      try { st = statSync(file); }
      catch (e) { console.error(`bank: owner messages: ${file}: ${/** @type {Error} */ (e).message}`); continue; }
      if (st.mtimeMs < sinceMs) continue;
      let before = '';
      for (const rec of readJsonl(file)) {
        const text = textOf(rec.content);
        if (rec.type === 'PLANNER_RESPONSE') { if (text) before = text; continue; }
        if (rec.type !== 'USER_INPUT' || !text) continue;
        const m = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
        out.push({ ms: Date.parse(rec.created_at), cli: 'agy', sid: c.conversation_id, cwd, before, msg: m ? m[1] : text });
      }
    }
  } catch (e) {
    console.error(`bank: owner messages: ${dbPath}: ${/** @type {Error} */ (e).message}`);
  } finally {
    try { db?.close(); }
    catch (e) { console.error(`bank: owner messages: ${dbPath}: ${/** @type {Error} */ (e).message}`); }
  }
  return out;
}

/** @param {{ inGroup: (cwd: string) => boolean, sinceMs?: number, untilMs?: number, claudeRoots?: string[], opencodeDb?: string, agyDirPath?: string, home?: string }} opts */
export function readOwnerMessages({ inGroup, sinceMs = 0, untilMs = Date.now() + 1, claudeRoots, opencodeDb, agyDirPath, home = HOME } = /** @type {any} */ ({})) {
  const roots = claudeRoots ?? [claudeProjectsDir(), ...orcaProjectsDirs(home)];
  const db = opencodeDb ?? opencodeDbPath();
  const agy = agyDirPath ?? agyDir();
  const rows = [
    ...readClaudeRows(roots, inGroup, sinceMs),
    ...readOpencodeRows(db, inGroup, sinceMs),
    ...readAgyRows(agy, inGroup, sinceMs),
  ];
  const inWindow = rows.filter(r => Number.isFinite(r.ms) && r.ms >= sinceMs && r.ms <= untilMs);
  return filterOwnerMessages(inWindow);
}
