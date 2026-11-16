// Reads Claude Code transcripts and the opencode DB for `bank search` calls and note Reads, one record per session { id, cwd, start, searches: [{ zero }], reads: [path] }.
// Used by: bin/feature/audit/collect/bank-use.mjs, bin/feature/audit-knowledge-measures.mjs (unread notes).
import { readdirSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, basename } from 'node:path';
import { underTmp } from '../infra/fs.mjs';
import { commandText } from '../entity/skill.mjs';
import { list } from '../source/claude.mjs';
import { project, resolveDir } from '../infra/git.mjs';

const SEARCH_RE = /(\bbank\.mjs|(?:^|[;&|(]\s*)bank)\s+search\b/;
const NO_HITS = '# no matches';

const resultText = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x?.text ?? '').join('\n') : '';
const isZeroHit = out => out.includes(NO_HITS) || !out.trim();
const bashSearch = cmd => typeof cmd === 'string' && SEARCH_RE.test(commandText(cmd));

// Claude Code transcripts (main + subagents) of one session as { start, searches, reads }; a tool_result line is parsed only when it answers a pending search.
function claudeSession(path) {
  const files = [path];
  const sub = join(path.replace(/\.jsonl$/, ''), 'subagents');
  if (existsSync(sub)) for (const f of readdirSync(sub)) if (f.endsWith('.jsonl')) files.push(join(sub, f));
  const s = { start: '', searches: [], reads: [] }, pending = new Map();
  for (const f of files) {
    let text; try { text = readFileSync(f, 'utf8'); } catch { continue; }
    if (f === path) s.start = /"timestamp":"([^"]+)"/.exec(text)?.[1] ?? '';
    for (const l of text.split('\n')) {
      const use = l.includes('"tool_use"') && (l.includes('knowledge/') || l.includes('search')), res = pending.size > 0 && l.includes('"tool_result"');
      if (!use && !res) continue;
      let o; try { o = JSON.parse(l); } catch { continue; }
      const c = o?.message?.content;
      if (!Array.isArray(c)) continue;
      for (const x of c) {
        if (x?.type === 'tool_use' && x.name === 'Bash' && bashSearch(x.input?.command)) { const e = { zero: null }; s.searches.push(e); pending.set(x.id, e); }
        else if (x?.type === 'tool_use' && x.name === 'Read' && typeof x.input?.file_path === 'string') s.reads.push(x.input.file_path);
        else if (x?.type === 'tool_result' && pending.has(x.tool_use_id)) pending.get(x.tool_use_id).zero = isZeroHit(resultText(x.content));
      }
    }
  }
  return s;
}

export function claudeScan({ bank, sinceMs, root, skip = () => false }) {
  const files = list(0, ...(root ? [root] : []));
  const sessions = [];
  for (const f of files) {
    if (f.mtimeMs < sinceMs || skip(f)) continue;
    if (underTmp(f.cwd) && !underTmp(bank)) continue;
    const s = claudeSession(f.transcript_path);
    if (s.start && Date.parse(s.start) >= sinceMs) sessions.push({ ...s, id: basename(f.transcript_path, '.jsonl'), cwd: f.cwd, last: f.lastRecordTs || f.mtimeMs });
  }
  return { sessions, oldest: files.length ? Math.min(...files.map(f => f.mtimeMs)) : null };
}

// opencode child sessions (parent_id set) fold into their parent session, as Claude Code subagents do.
// opencode DB: assistant messages of `session_message` hold `content[]` tool items ({ name: 'shell'|'read', state: { input, content: [{ text }] } }); schema read with `sqlite3 -readonly` on opencode.db 2026-11-16.
// One query gives each session's span and directory, a second reads the data of messages that mention a search or a note only. null when the DB or table is absent.
export function opencodeScan({ bank, sinceMs, db, skip = () => false }) {
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    const by = new Map();
    const keep = dir => !(underTmp(dir) && !underTmp(bank));
    for (const r of h.prepare("SELECT coalesce(s.parent_id, s.id) AS sid, s.directory AS dir, min(m.time_created) AS first, max(m.time_created) AS last FROM session_message m JOIN session_v2 s ON s.id = m.session_id WHERE m.type = 'assistant' AND m.time_created >= ? GROUP BY coalesce(s.parent_id, s.id), s.directory ORDER BY first").all(sinceMs)) {
      if (!keep(r.dir)) continue;
      const e = by.get(r.sid);
      if (e) { e.last = Math.max(e.last, r.last); continue; }
      by.set(r.sid, { id: r.sid, cwd: r.dir || '', start: new Date(r.first).toISOString(), last: r.last, searches: [], reads: [] });
    }
    for (const [sid, e] of by) if (skip({ sid, last: e.last })) by.delete(sid);
    const rows = h.prepare("SELECT coalesce(s.parent_id, s.id) AS sid, s.directory AS dir, m.data AS data FROM session_message m JOIN session_v2 s ON s.id = m.session_id WHERE m.type = 'assistant' AND m.time_created >= ? AND (m.data LIKE '%bank.mjs%' OR m.data LIKE '%knowledge/%' OR m.data LIKE '%bank search%') ORDER BY m.time_created").all(sinceMs);
    for (const r of rows) {
      const s = by.get(r.sid);
      if (!s || !keep(r.dir)) continue;
      let d; try { d = JSON.parse(r.data); } catch { continue; }
      for (const c of Array.isArray(d.content) ? d.content : []) {
        if (c?.type !== 'tool') continue;
        const i = c.state?.input ?? {}, name = String(c.name).toLowerCase();
        if ((name === 'shell' || name === 'bash') && bashSearch(i.command)) s.searches.push({ zero: c.state?.status === 'completed' ? isZeroHit(resultText(c.state?.content)) : null });
        else if (name === 'read' && (i.path || i.filePath)) s.reads.push(resolve(r.dir || '/', String(i.path || i.filePath)));
      }
    }
    const oldest = h.prepare('SELECT min(time_created) AS t FROM session_message').get()?.t ?? null;
    return { sessions: [...by.values()], oldest };
  } catch { return null; } finally { try { h?.close(); } catch { /* ignore */ } }
}

// Bank-relative path of a Read target when it lies under <bank>/knowledge/, else null.
export function noteRel(bank, p) {
  if (!isAbsolute(p)) return null;
  for (const b of new Set([bank, (() => { try { return realpathSync(bank); } catch { return bank; } })()])) {
    const r = relative(b, p);
    if (!r.startsWith('..') && r.startsWith('knowledge/') && r.endsWith('.md')) return r;
  }
  return null;
}

const projects = new Map();
export const projectOf = cwd => { if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); } return projects.get(cwd); };
