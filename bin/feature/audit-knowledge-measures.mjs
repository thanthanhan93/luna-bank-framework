// Knowledge measures of the audit snapshot (docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Topic 2): note growth and summary defects from the bank,
// `bank search` and note Reads from Claude Code transcripts and the opencode DB. Used by: bin/feature/audit-measures.mjs.
// Window: the last `audit.snapshot_days` days for the weekly measures, `windows.unread_days` for unread notes; an event belongs to its session's start.
import { readdirSync, readFileSync, statSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { load, underTmp } from '../infra/fs.mjs';
import { today } from '../infra/time.mjs';
import { knowledgeFiles, notesRoot, isInvalid } from '../entity/note.mjs';
import { commandText } from '../entity/skill.mjs';
import { list } from '../source/claude.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

const SUMMARY_MAX = 80;
const SEARCH_RE = /(\bbank\.mjs|(?:^|[;&|(]\s*)bank)\s+search\b/;
const NO_HITS = '# no matches';
const share = (k, n) => (n ? k / n : null);
const datePart = v => (typeof v === 'string' ? v.slice(0, 10) : '');

// Live and all notes of the bank as { rel, scope, fm }.
function notes(bank) {
  const out = [];
  for (const f of knowledgeFiles(bank)) {
    const p = load(join(notesRoot(bank), f));
    out.push({ rel: `knowledge/${f}`, scope: f.includes('/') ? f.split('/')[0] : 'root', fm: p?.fm ?? {} });
  }
  return out;
}

function perScope(items, fn, unit) {
  const by = new Map();
  for (const n of items) by.set(n.scope, [...(by.get(n.scope) ?? []), n]);
  return [...by].sort().map(([scope, ns]) => ({ suffix: scope, ...fn(ns), unit }));
}

const windowStart = now => today(new Date(now - cfg('audit.snapshot_days') * DAY_MS));
const countIn = (ns, key, from) => ns.filter(n => datePart(n.fm[key]) >= from && datePart(n.fm[key]) !== '').length;

export const createdPerWeek = ({ bank, now }) => { const from = windowStart(now); return perScope(notes(bank), ns => ({ value: countIn(ns, 'created', from), n: ns.length }), 'notes'); };
export const invalidatedPerWeek = ({ bank, now }) => { const from = windowStart(now); return perScope(notes(bank), ns => ({ value: countIn(ns, 'invalid_at', from), n: ns.length }), 'notes'); };
export const summaryDefects = ({ bank }) => perScope(notes(bank).filter(n => !isInvalid(n.fm)), ns => ({ value: share(ns.filter(n => typeof n.fm.summary !== 'string' || !n.fm.summary.trim() || n.fm.summary.length > SUMMARY_MAX).length, ns.length), n: ns.length }), 'share');

// ---- transcript scan: { platform, sessions: [{ start, searches: [{ zero }], reads: [path] }], oldest } ----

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

function claudeScan({ bank, sinceMs, root }) {
  const files = list(0, ...(root ? [root] : []));
  const sessions = [];
  for (const f of files) {
    if (f.mtimeMs < sinceMs) continue;
    if (underTmp(f.cwd) && !underTmp(bank)) continue;
    const s = claudeSession(f.transcript_path);
    if (s.start && Date.parse(s.start) >= sinceMs) sessions.push(s);
  }
  return { sessions, oldest: files.length ? Math.min(...files.map(f => f.mtimeMs)) : null };
}

// opencode child sessions (parent_id set) fold into their parent session, as Claude Code subagents do.
// opencode DB: assistant messages of `session_message` hold `content[]` tool items ({ name: 'shell'|'read', state: { input, content: [{ text }] } }); schema read with `sqlite3 -readonly` on opencode.db 2026-11-16.
// null when the DB or table is absent.
function opencodeScan({ bank, sinceMs, db }) {
  let h;
  try {
    h = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(db, { readOnly: true });
    const rows = h.prepare("SELECT m.session_id AS sid, m.time_created AS t, s.directory AS dir, s.parent_id AS parent, m.data AS data FROM session_message m JOIN session_v2 s ON s.id = m.session_id WHERE m.type = 'assistant' AND m.time_created >= ? ORDER BY m.time_created").all(sinceMs);
    const by = new Map();
    for (const r of rows) {
      if (underTmp(r.dir) && !underTmp(bank)) continue;
      const s = by.get(r.parent ?? r.sid) ?? { start: new Date(r.t).toISOString(), searches: [], reads: [] };
      by.set(r.parent ?? r.sid, s);
      if (!r.data.includes('bank.mjs') && !r.data.includes('knowledge/') && !r.data.includes('bank search')) continue;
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

const scans = new WeakMap();
// One scan of the unread window per ctx, shared by the four transcript measures; `ctx.knowledge` overrides roots and DB path (tests).
function scan(ctx) {
  if (scans.has(ctx)) return scans.get(ctx);
  const sinceMs = ctx.now - cfg('windows.unread_days') * DAY_MS, o = ctx.knowledge ?? {};
  const res = { 'claude-code': claudeScan({ bank: ctx.bank, sinceMs, root: o.claudeRoot }), opencode: opencodeScan({ bank: ctx.bank, sinceMs, db: o.opencodeDb ?? opencodeDbPath() }) };
  scans.set(ctx, res);
  return res;
}

const PLATFORMS = ['claude-code', 'opencode'];
const weekMs = ctx => ctx.now - cfg('audit.snapshot_days') * DAY_MS;
const shortHistory = (src, ctx) => src.oldest !== null && src.oldest > ctx.now - (cfg('windows.unread_days') - 1) * DAY_MS;

// One result per platform (null value and `missing: ['source']` when its source is absent) plus the `pi` placeholder.
function perPlatform(ctx, fn, unit, extraMissing = () => []) {
  const out = PLATFORMS.map(p => {
    const src = scan(ctx)[p];
    if (!src || (!src.sessions.length && src.oldest === null)) return { suffix: p, value: null, n: 0, unit, missing: ['source'] };
    return { suffix: p, ...fn(src), unit, missing: extraMissing(src) };
  });
  out.push({ suffix: 'pi', value: null, n: 0, unit, missing: ['pi'] });
  return out;
}
const recent = (src, ctx) => src.sessions.filter(s => Date.parse(s.start) >= weekMs(ctx));

export const searchCallsPerSession = ctx => perPlatform(ctx, src => { const ss = recent(src, ctx); return { value: share(ss.reduce((a, s) => a + s.searches.length, 0), ss.length), n: ss.length }; }, 'calls/session');
export const searchZeroHitShare = ctx => perPlatform(ctx, src => { const all = recent(src, ctx).flatMap(s => s.searches).filter(x => x.zero !== null); return { value: share(all.filter(x => x.zero).length, all.length), n: all.length }; }, 'share');

// Bank-relative path of a Read target when it lies under <bank>/knowledge/, else null.
function noteRel(bank, p) {
  if (!isAbsolute(p)) return null;
  for (const b of new Set([bank, (() => { try { return realpathSync(bank); } catch { return bank; } })()])) {
    const r = relative(b, p);
    if (!r.startsWith('..') && r.startsWith('knowledge/') && r.endsWith('.md')) return r;
  }
  return null;
}
const readRels = (bank, ss) => ss.flatMap(s => s.reads).map(p => noteRel(bank, p)).filter(Boolean);

export const readCount = ctx => perPlatform(ctx, src => { const r = readRels(ctx.bank, recent(src, ctx)); return { value: r.length, n: recent(src, ctx).length }; }, 'reads');
export const unreadNotes = ctx => {
  const live = notes(ctx.bank).filter(n => !isInvalid(n.fm));
  return perPlatform(ctx, src => { const read = new Set(readRels(ctx.bank, src.sessions)); return { value: live.filter(n => !read.has(n.rel)).length, n: live.length }; }, 'notes', src => shortHistory(src, ctx) ? ['history-90d'] : []);
};
