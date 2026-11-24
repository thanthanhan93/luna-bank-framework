// Backlog entity: the one owner of the backlog file layout (ADR 0034), item ids, claim keys and item parsing. Used by: bin/feature/backlog.mjs, bin/feature/context.mjs, bin/feature/curate/commit.mjs, bin/feature/git-guard.mjs, bin/feature/serve.mjs, bin/entity/ledger.mjs. Imports entity/cache.mjs (sync cache) and infra/git.mjs (worktrees).
import { existsSync, readdirSync, mkdirSync, writeFileSync, renameSync, rmSync, linkSync, unlinkSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BANK } from '../infra/roots.mjs';
import { branch, worktrees } from '../infra/git.mjs';
import { cacheRoot, ensureCache, readSyncCache, syncKey } from './cache.mjs';
import { isDir, load2, load, clip } from '../infra/fs.mjs';
import { FM_RE, parse, setFm } from '../infra/frontmatter.mjs';
import { withLock } from '../infra/lock.mjs';
import { ageText, today, clock } from '../infra/time.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';


export const claimKey = () => branch() || null; // null on detached HEAD / no git: such a session cannot claim and owns nothing

// Backlog (ADR 0034): work/<p>/backlog/<id>.md = item, <id>.claim = taken, done/<id>-<date>.md = closed.
// ponytail: single machine (hard link on one fs); claim binds only callers of `backlog claim`; ids = title slugs.
export const bdir = proj => join(BANK, 'work', proj, 'backlog');
export const itemPath = (proj, id) => join(bdir(proj), id + '.md');
export const claimPath = (proj, id) => join(bdir(proj), id + '.claim');
export const donePath = (proj, id, date) => join(bdir(proj), 'done', `${id}-${date}.md`); // writes the done file name; DONE_NAME reads it
export const itemRel = (proj, id) => `work/${proj}/backlog/${id}.md`; // bank-relative, '/' separators
export const bdirRel = proj => `work/${proj}/backlog/`;
export const isOpen = (proj, id) => existsSync(itemPath(proj, id));
const DONE_NAME = /^(.+)-(\d{4})-(\d{2})-(\d{2})\.md$/; // done/<id>-<YYYY-MM-DD>.md: the one owner of the done file name pattern (donePath writes the name, this reads it); doneChecker, itemIntent, doneItems and doneParents all match through it
const OPEN_TODO = /^\s*-\s*\[ \]\s*(.*)$/; // the one owner of the open-Todo line pattern
const DONE_TODO = /^\s*-\s*\[[xX]\]\s*(.*)$/;
export const STATUSES = ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done']; // the one owner of valid explicit item statuses
export const DISPATCHER_LANES = new Set(['running', 'review', 'blocked', 'done']);
export const SHOW_COMMENTS_MAX = 30;
export const SHOW_COMMENT_BYTES = 2048;
export const SHOW_NOTES_BYTES = 8192;
const FM_SHOW_ORDER = ['created', 'kind', 'status', 'assignee', 'waits-on', 'dispatch', 'source'];
const doneNames = d => (existsSync(d) ? readdirSync(d) : []).map(n => n.match(DONE_NAME)).filter(Boolean); // [match, id, y, m, d] per done file
// id => closed under work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md (dir listed once; missing dir = none)
export const doneChecker = proj => {
  const d = join(bdir(proj), 'done');
  const ids = new Set(doneNames(d).map(m => m[1]));
  return id => ids.has(id);
};
// Closed items: one per done/<id>-<YYYY-MM-DD>.md (other names skipped). branch = tail of the LAST `Done:` line (`Done: <evidence>, branch <b>`), '' without one; openTodos = `- [ ]` texts.
// days: keep entries whose date (local midnight) is within `days` days of now; Infinity keeps all. Missing dir = [].
export const doneItems = (proj, days = 2, now = Date.now()) => {
  const d = join(bdir(proj), 'done');
  if (!existsSync(d)) return [];
  const out = [];
  for (const f of readdirSync(d)) {
    const m = f.match(DONE_NAME);
    if (!m || new Date(+m[2], +m[3] - 1, +m[4]).getTime() < now - days * DAY_MS) continue;
    const lines = (load2(join(d, f)) || '').split(/\r?\n/);
    const done = lines.filter(l => l.startsWith('Done:')).at(-1) || '';
    out.push({ id: m[1], date: `${m[2]}-${m[3]}-${m[4]}`, branch: done.match(/, branch (\S+)\s*$/)?.[1] || '', openTodos: lines.map(l => l.match(OPEN_TODO)).filter(Boolean).map(x => x[1]) });
  }
  return out;
};
// Ids of open parents named by a `Parent:` line whose every child is done (children: open item bodies = open, done/ files = done; an id with an open file counts as open even with a done copy). Sorted by id.
export const doneParents = proj => {
  const open = items(proj, { states: false }), openIds = new Set(open.map(x => x.id)), d = join(bdir(proj), 'done');
  const blocked = new Set(open.map(x => x.parent).filter(Boolean)), listed = new Set();
  for (const f of existsSync(d) ? readdirSync(d) : []) {
    const m = f.match(DONE_NAME);
    if (!m || openIds.has(m[1])) continue;
    const par = parentOf({ body: load2(join(d, f)) || '' });
    if (par) listed.add(par);
  }
  return [...listed].filter(id => !blocked.has(id) && openIds.has(id)).sort();
};
// Worktree cleanup lines for `context works`: worktrees of this repo of a done item or without an item (never the main worktree or current branch).
export function worktreeLines(proj, all, wts, me) {
  const out = [];
  const linked = new Set(all.map(x => x.owner).filter(Boolean)), doneBy = new Map();
  for (const d of doneItems(proj, Infinity)) if (d.branch && !linked.has(d.branch) && !doneBy.has(d.branch)) doneBy.set(d.branch, d.id);
  for (const w of wts) {
    if (w.main || (me && w.branch === me)) continue;
    if (doneBy.has(w.branch)) out.push(`worktree of done item: ${w.path} (${doneBy.get(w.branch)})`);
    else if (!linked.has(w.branch)) out.push(`worktree without item: ${w.path} (${w.branch || 'detached'})`);
  }
  return out;
}
// todo targets with no open backlog file that are closed under backlog/done/
export const closedTargets = (p, todos) => {
  const isDone = doneChecker(p);
  return new Set(todos.map(t => t.target).filter(id => !isOpen(p, id) && isDone(id)));
};
// Link file <id>.claim (seam `link file`): line 1 branch, line 2 `checkout: <absolute git common dir>`, line 3 `linked: <ISO time>`. Readers compare line 1 only.
export const linkText = (branch, checkout, iso = new Date().toISOString()) => `${branch}\ncheckout: ${checkout}\nlinked: ${iso}\n`;
// Done line (seam `Done line`, evidence form): `Done: <evidence>[, branch <branch>]`, no trailing newline; sync writes `Done: PR <n> merged <date>, branch <branch>`.
export const doneLine = (evidence, branch = '') => `Done: ${evidence}${branch ? `, branch ${branch}` : ''}`;
export const ownerOf = (proj, id) => load2(claimPath(proj, id)).split('\n')[0].trim(); // '' without a link file
// Link of item id (seam `link file`): { branch, checkout, linked } when all three fields are present; null without a link file or on an incomplete/legacy link.
export const linkOf = (proj, id) => {
  if (!existsSync(claimPath(proj, id))) return null;
  const lines = load2(claimPath(proj, id)).split(/\r?\n/), val = k => lines.find(l => l.startsWith(k + ':'))?.slice(k.length + 1).trim() || '';
  const branch = ownerOf(proj, id), checkout = val('checkout'), linked = val('linked');
  return branch && checkout && linked ? { branch, checkout, linked } : null;
};
// id of the open item whose link line 1 equals owner equals owner, else '' (leftover claim without an open item = unclaimed)
export const claimedBy = (proj, owner) => {
  const d = bdir(proj);
  let ents; try { ents = readdirSync(d); } catch { ents = []; }
  const f = ents.find(f => f.endsWith('.claim') && ents.includes(`${f.slice(0, -6)}.md`)
    && ownerOf(proj, f.slice(0, -6)) === owner);
  return f ? f.slice(0, -6) : '';
};
const headerEnd = ls => { const i = ls.findIndex(l => /^##\s+/.test(l)); return i < 0 ? ls.length : i; };
const headerLines = (body = '') => { const ls = body.split(/\r?\n/); return ls.slice(0, headerEnd(ls)); };
const fieldOf = (body, name) => {
  const re = new RegExp(`^${name}:[ \\t]*(.*)$`);
  for (const l of headerLines(body)) {
    const m = l.match(re);
    if (m) return m[1].trim();
  }
  return '';
};
export const intentOf = body => fieldOf(body, 'Intent');
export const planOf = body => fieldOf(body, 'Plan');
function sectionBounds(lines, name) {
  const re = new RegExp(`^##\\s+${name}\\s*$`, 'i');
  const start = lines.findIndex(l => re.test(l.trim()));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) { end = i; break; }
  }
  return { start, end };
}
export function notesOf(body = '') {
  const ls = body.split(/\r?\n/), b = sectionBounds(ls, 'Notes');
  return b ? ls.slice(b.start + 1, b.end).join('\n').trim() : '';
}
export function commentsOf(body = '') {
  const ls = body.split(/\r?\n/), b = sectionBounds(ls, 'Comments');
  if (!b) return [];
  const out = [];
  for (const l of ls.slice(b.start + 1, b.end)) {
    if (/^\s*-\s+/.test(l)) out.push(l.trim());
    else if (l.trim() && out.length) out[out.length - 1] += `\n${l}`;
  }
  return out;
}
export const formatComment = (author, text, d = new Date()) => `- ${today(d)} ${clock(d)} ${author}: ${String(text).replace(/[\r\n]+/g, ' ').trim()}`;
export function appendComment(content, line) {
  const m = content.match(FM_RE), head = m ? m[0] : '', body = m ? content.slice(head.length) : content;
  const ls = body.split(/\r?\n/), b = sectionBounds(ls, 'Comments');
  if (!b) {
    const base = body.replace(/\s+$/, '');
    return `${head}${base ? `${base}\n` : ''}## Comments\n${line}\n`;
  }
  let at = b.end;
  while (at > b.start + 1 && !ls[at - 1].trim()) at--;
  ls.splice(at, 0, line);
  return `${head}${ls.join('\n').replace(/\n*$/, '\n')}`;
}
export function setIntent(content, intent) {
  const m = content.match(FM_RE), head = m ? m[0] : '', body = m ? content.slice(head.length) : content;
  const ls = body.split(/\r?\n/), end = headerEnd(ls);
  const idx = ls.slice(0, end).findIndex(l => /^Intent:/i.test(l));
  if (idx >= 0) { ls[idx] = `Intent: ${intent}`; return head + ls.join('\n'); }
  const h1 = ls.slice(0, end).findIndex(l => /^#\s+/.test(l));
  ls.splice(h1 >= 0 ? h1 + 1 : 0, 0, `Intent: ${intent}`);
  return head + ls.join('\n');
}
function parseTodoBlock(ls) {
  const sec = headerEnd(ls);
  const ti = ls.slice(0, sec).findIndex(l => /^Todo:[ \t]*$/i.test(l.trim()));
  const open = [], closed = [];
  let last = null, end = ti >= 0 ? ti + 1 : -1;
  if (ti >= 0) {
    while (end < sec) {
      const l = ls[end];
      if (OPEN_TODO.test(l)) { last = open; open.push(l.match(OPEN_TODO)[1]); end++; }
      else if (DONE_TODO.test(l)) { last = closed; closed.push(l.match(DONE_TODO)[1]); end++; }
      else if (/^[ \t]+\S/.test(l) && last) { last[last.length - 1] += `\n${l}`; end++; }
      else if (!l.trim() && end + 1 < sec && (OPEN_TODO.test(ls[end + 1]) || DONE_TODO.test(ls[end + 1]))) end++;
      else break;
    }
  }
  return { ti, end, sec, open, closed };
}
function parseTodoIndex(raw, openCount) {
  const n = typeof raw === 'number' ? raw : (/^\d+$/.test(String(raw ?? '').trim()) ? Number(raw) : NaN);
  if (!Number.isInteger(n) || n < 1 || n > openCount) {
    return { ok: false, error: openCount ? `todo index ${raw} out of range (1..${openCount})` : 'no open todo lines' };
  }
  return { ok: true, index: n - 1 };
}
export function updateTodos(content, { done = [], add = [], replace = [] } = {}) {
  const m = content.match(FM_RE), head = m ? m[0] : '', body = m ? content.slice(head.length) : content;
  const ls = body.split(/\r?\n/), { ti, end, sec, open, closed } = parseTodoBlock(ls);
  const working = [...open];
  const replaced = new Set();
  for (const entry of replace) {
    const idx = parseTodoIndex(entry?.index, open.length);
    if (!idx.ok) return idx;
    const text = String(entry?.text ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (!text) return { ok: false, error: 'replacement todo text must be non-empty' };
    replaced.add(idx.index);
    working[idx.index] = text;
  }
  const mark = new Set();
  for (const raw of done) {
    const idx = parseTodoIndex(raw, open.length);
    if (!idx.ok) return idx;
    if (replaced.has(idx.index)) return { ok: false, error: `cannot both --done and --replace todo index ${idx.index + 1}` };
    mark.add(idx.index);
  }
  const nextOpen = [], nextClosed = [...closed];
  working.forEach((text, i) => { if (mark.has(i)) nextClosed.push(text); else nextOpen.push(text); });
  for (const text of add) nextOpen.push(text);
  const block = ['Todo:', ...nextOpen.map(t => `- [ ] ${t}`), ...nextClosed.map(t => `- [x] ${t}`)];
  if (ti >= 0) ls.splice(ti, end - ti, ...block);
  else ls.splice(sec, 0, ...block);
  return { ok: true, content: head + ls.join('\n').replace(/\n*$/, '\n') };
}
export function markDoneContent(content, evidence, branch = '') {
  const next = setFm(content, { status: 'done', 'waits-on': null });
  return `${next.replace(/\n*$/, '')}\n\n${doneLine(evidence, branch)}\n`;
}
function clipBytes(s, max) {
  if (Buffer.byteLength(s, 'utf8') <= max) return s;
  const suffix = '… [truncated]';
  const limit = max - Buffer.byteLength(suffix, 'utf8');
  let out = Buffer.from(s, 'utf8').subarray(0, Math.max(0, limit)).toString('utf8');
  while (Buffer.byteLength(out, 'utf8') > limit || out.endsWith('\uFFFD')) out = out.slice(0, -1);
  return out + suffix;
}
export function formatShow(content, id, { maxComments = SHOW_COMMENTS_MAX, maxCommentBytes = SHOW_COMMENT_BYTES, maxNotesBytes = SHOW_NOTES_BYTES } = {}) {
  const { fm, body } = parse(content), out = [];
  if (fm && Object.keys(fm).length) {
    const keys = [...FM_SHOW_ORDER.filter(k => k in fm), ...Object.keys(fm).filter(k => !FM_SHOW_ORDER.includes(k))];
    out.push('---', ...keys.map(k => `${k}: ${Array.isArray(fm[k]) ? `[${fm[k].join(', ')}]` : fm[k]}`), '---');
  }
  const hdr = headerLines(body);
  const title = hdr.find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id;
  out.push(`# ${title}`);
  const intent = intentOf(body); if (intent) out.push(`Intent: ${intent}`);
  const parent = parentOf({ body }); if (parent) out.push(`Parent: ${parent}`);
  const plan = planOf(body); if (plan) out.push(`Plan: ${plan}`);
  const { open } = parseTodoBlock(body.split(/\r?\n/));
  if (open.length) out.push('Todo:', ...open.map((t, i) => `${i + 1}. [ ] ${t}`));
  const header = clipBytes(out.join('\n'), SHOW_NOTES_BYTES);
  out.length = 0;
  out.push(header);
  const notes = notesOf(body);
  if (notes) out.push('## Notes', clipBytes(notes, maxNotesBytes));
  const comments = commentsOf(body);
  if (comments.length) {
    out.push('## Comments');
    if (comments.length > maxComments) out.push(`${comments.length - maxComments} older comments`);
    for (const c of comments.slice(-maxComments)) out.push(clipBytes(c, maxCommentBytes));
  }
  return out.join('\n') + '\n';
}
export function writeAtomic(file, content) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.tmp-${process.pid}-${randomUUID()}`);
  writeFileSync(tmp, content);
  try { renameSync(tmp, file); }
  catch (e) { try { unlinkSync(tmp); } catch {} throw e; }
}
export function withItemLock(proj, id, fn, { failOpenSetup = false } = {}) {
  const dir = join(cacheRoot(BANK), 'backlog', proj, id);
  let setupOk = true;
  try {
    ensureCache(BANK);
    mkdirSync(dir, { recursive: true });
  } catch (e) {
    if (!failOpenSetup) throw e;
    setupOk = false;
  }
  if (!setupOk) return fn();
  return withLock(dir, fn, {
    waitMs: cfg('timeouts.backlog_lock_wait_ms'),
    staleMs: cfg('timeouts.backlog_lock_stale_ms'),
    pollMs: cfg('timeouts.backlog_lock_poll_ms'),
    label: itemRel(proj, id),
  });
}
export function mutateItem(proj, id, fn, { failOpenSetup = false } = {}) {
  const path = itemPath(proj, id);
  return withItemLock(proj, id, () => {
    if (!existsSync(path)) return { ok: false, code: 2, error: `unknown item ${id}; run backlog list` };
    const content = readFileSync(path, 'utf8');
    const res = fn(content);
    if (!res.ok) return res;
    // Every status change, comment, assign and Todo tick goes through here: stamp `touched` so
    // idle age (lastChangeMs) reads the change from the file, not from a volatile mtime.
    if (res.content !== undefined && res.content !== content) writeAtomic(path, setFm(res.content, { touched: new Date().toISOString() }));
    return res;
  }, { failOpenSetup });
}
export function closeItem(proj, id, { date, evidence, branch = '', checkOwner = null, failOpenLockSetup = false } = {}) {
  const src = itemPath(proj, id), dest = donePath(proj, id, date);
  return withItemLock(proj, id, () => {
    if (!existsSync(src)) return { ok: false, reason: 'missing' };
    const curOwner = ownerOf(proj, id);
    if (checkOwner) {
      const denied = checkOwner(curOwner);
      if (denied) return { ok: false, reason: 'taken', message: denied };
    }
    if (existsSync(dest)) return { ok: false, reason: 'exists' };
    const raw = readFileSync(src, 'utf8');
    const parsed = parse(raw), body = parsed?.body || '';
    const kind = KINDS.includes(parsed?.fm?.kind) ? parsed.fm.kind : '';
    const warn = causeWarning(id, kind, body);
    const openTodos = body.split(/\r?\n/).filter(l => OPEN_TODO.test(l)).length;
    const prev = branch || curOwner;
    const next = markDoneContent(raw, evidence, prev);
    const doneDir = dirname(dest);
    mkdirSync(doneDir, { recursive: true });
    const tmp = join(doneDir, `.tmp-${process.pid}-${randomUUID()}`);
    writeFileSync(tmp, next);
    try { linkSync(tmp, dest); }
    catch (e) { if (e.code === 'EEXIST') return { ok: false, reason: 'exists' }; throw e; }
    finally { try { unlinkSync(tmp); } catch {} }
    try { unlinkSync(src); }
    catch (e) { if (e.code !== 'ENOENT') { try { unlinkSync(dest); } catch {} throw e; } }
    rmSync(claimPath(proj, id), { force: true });
    return { ok: true, dest, warn, branch: prev, openTodos };
  }, { failOpenSetup: failOpenLockSetup });
}
// A `kind: fix` item closes with `Cause: <path:line or PR n>` and `catchable: yes|no` (docs/spec/practices/README.md Diagnosis); '' when it does, else the warn line. Other kinds never warn.
export const causeWarning = (id, kind, body = '') => {
  if (kind !== 'fix') return '';
  const miss = [/^Cause:[ \t]*\S/m.test(body) ? '' : 'Cause:', /^catchable:[ \t]*(yes|no)\b/m.test(body) ? '' : 'catchable: yes|no'].filter(Boolean);
  return miss.length ? `warn: ${id} is kind fix and closes without ${miss.join(' and ')}` : '';
};
// Parent id of an item (seam `Parent field`): the `Parent: <id>` line in the header, i.e. before the first `Todo:` or `## ` section; null without it.
export const parentOf = item => {
  for (const l of headerLines(item.body || '')) {
    if (/^Todo:/.test(l)) return null;
    const m = l.match(/^Parent:[ \t]*(\S+)/);
    if (m) return m[1];
  }
  return null;
};
// { id, title, intent } of the open item claimed by branch b, else null. No item for a missing branch: '', '?' and 'HEAD' are placeholders, not branch names.
export const claimedItem = (proj, b) => {
  if (!b || b === '?' || b === 'HEAD') return null;
  const id = claimedBy(proj, b);
  if (!id) return null;
  const body = load(itemPath(proj, id))?.body || '';
  return { id, title: body.split('\n').find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id, intent: intentOf(body) };
};
// Intent of item id, open or closed (newest done/ file); '' when the item is gone.
export const itemIntent = (proj, id) => {
  let p = isOpen(proj, id) ? load(itemPath(proj, id)) : null; // isOpen first: load() warns on a missing file
  if (!p) {
    const d = join(bdir(proj), 'done');
    const n = doneNames(d).filter(m => m[1] === id).map(m => m[0]).sort().pop();
    p = n ? load(join(d, n)) : null;
  }
  return p ? intentOf(p.body) : '';
};
// bank-relative path -> { proj, done } when inside a project backlog (done = under done/), else null
export const backlogOf = rel => {
  const m = rel.match(/^work\/([^/]+)\/backlog\//);
  return m ? { proj: m[1], done: /^work\/[^/]+\/backlog\/done\//.test(rel) } : null;
};
// bank-relative path -> { proj, done } when rel is an open or done backlog item (not README or nested subfolder), else null
export const backlogItemOf = rel => {
  const m = rel.match(/^work\/([^/]+)\/backlog\/(?:(done)\/)?([^/]+\.md)$/);
  if (!m) return null;
  const [, proj, done, file] = m;
  if (done) return DONE_NAME.test(file) ? { proj, done: true } : null;
  return file !== 'README.md' ? { proj, done: false } : null;
};
export const ID_MAX = 60; // max length of a new item id; the one owner of the cap (okNewId() and the default id cut in feature/backlog.mjs)
export const slug = (t, max = ID_MAX) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, max).replace(/^-|-$/g, '');
export const KINDS = ['fix', 'feat', 'chore', 'decision']; // the one owner of the kind list; an item's kind lives in frontmatter only
export const ITEM_ID = '[a-z0-9][a-z0-9-]*'; // item id = title slug (no kind prefix; older ids keep theirs); the one owner of the id format
export const okId = id => new RegExp(`^${ITEM_ID}$`).test(id); // format only: lookups of existing items
export const okNewId = id => id.length <= ID_MAX && okId(id); // a new item's id: format and cap
// One owner of automatic lane derivation: dispatcher-set lanes stay as set;
// otherwise no Intent -> triage, waits-on open item or condition -> todo, else ready.
export function deriveLane(proj, { status = '', intent = '', waitsOn = '' } = {}, isDone = null) {
  if (DISPATCHER_LANES.has(status)) return status;
  if (!String(intent || '').trim()) return 'triage';
  const w = String(waitsOn || '').trim();
  if (!w) return 'ready';
  if (okId(w) && !isOpen(proj, w) && (isDone || doneChecker(proj))(w)) return 'ready';
  return 'todo';
}
// Comment timestamp of a Comments line (formatComment): `- <YYYY-MM-DD> <HH:MM> <author>: <text>`, local time; NaN without one.
const commentMs = line => {
  const m = line.match(/^- (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) /);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN;
};
// Last change of an open item (ms): the newest of the `touched:` frontmatter stamp (written on every
// status change, comment and Todo tick by mutateItem) and the comment timestamps; falls back to the
// `created:` date (local midnight). NaN when the item holds none of the three.
export const lastChangeMs = (fm, body, now = Date.now()) => {
  const stamps = [];
  const t = Date.parse(typeof fm?.touched === 'string' ? fm.touched : '');
  if (!Number.isNaN(t)) stamps.push(t);
  for (const c of commentsOf(body)) {
    const cm = commentMs(c);
    if (!Number.isNaN(cm)) stamps.push(cm);
  }
  const d = String(fm?.created || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (d) stamps.push(new Date(+d[1], +d[2] - 1, +d[3]).getTime());
  return stamps.length ? Math.max(...stamps) : NaN;
};
// Idle age of an open item in whole days since its last change; null without a readable timestamp.
// Never negative: a future stamp (clock skew) counts as 0 days.
export const idleDays = (fm, body, now = Date.now()) => {
  const ms = lastChangeMs(fm, body, now);
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor((now - ms) / DAY_MS));
};
// Stale tier of an idle age in days: 'red' at red_days (30), 'orange' at orange_days (14), 'amber' at
// amber_days (7), else '' (fresh or unknown). Tiers from config, env-overridable; the one tier owner
// for the list suffix and the ui chip.
export const idleTier = (days, tiers = [cfg('idle.amber_days'), cfg('idle.orange_days'), cfg('idle.red_days')]) => {
  if (days == null || days < tiers[0]) return '';
  return days >= tiers[2] ? 'red' : days >= tiers[1] ? 'orange' : 'amber';
};
export function items(proj, { states = true } = {}) {
  const d = bdir(proj);
  if (!existsSync(d)) return [];
  const cache = states ? readSyncCache(BANK) : {}, wts = new Map(); // worktrees() once per distinct checkout per call
  const fs = readdirSync(d);
  const open = fs.filter(x => x.endsWith('.md') && x !== 'README.md' && !isDir(join(d, x)));
  return open.map(f => {
    const id = f.slice(0, -3), p = load(join(d, f));
    const title = p?.body.split('\n').find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id;
    const todos = (p?.body || '').split('\n').map(l => l.match(OPEN_TODO)).filter(Boolean).map(m => m[1]);
    const owner = fs.includes(`${id}.claim`) ? (ownerOf(proj, id) || '?') : '';
    const body = p?.body || '';
    const link = fs.includes(`${id}.claim`) ? linkOf(proj, id) : null;
    const kind = KINDS.includes(p?.fm?.kind) ? p.fm.kind : '';
    const status = STATUSES.includes(p?.fm?.status) ? p.fm.status : '';
    const assignee = typeof p?.fm?.assignee === 'string' ? p.fm.assignee.trim() : '';
    const waitsOn = typeof p?.fm?.['waits-on'] === 'string' ? p.fm['waits-on'].trim() : '';
    const dispatch = typeof p?.fm?.dispatch === 'string' ? p.fm.dispatch.trim() : '';
    const idle = idleDays(p?.fm, body); // days since the last status change, comment or Todo tick; null without a timestamp
    const item = { id, title, todos, owner, intent: intentOf(body), parent: parentOf({ body }), body, kind, status, assignee, waitsOn, dispatch, idle, idleTier: idleTier(idle), checkout: link?.checkout || '', linked: link?.linked || '' };
    if (!states) return item;
    const ce = link ? cache[syncKey(proj, id)] : undefined;
    if (link?.checkout && !wts.has(link.checkout)) wts.set(link.checkout, worktrees(link.checkout));
    const st = itemState(item, link, ce, link?.checkout ? wts.get(link.checkout) : null);
    return { ...item, state: st.state, reason: st.reason || '', flags: st.flags, drift: st.drift || '', pr: ce?.pr ?? null, cachedAt: ce?.at || '' };
  });
}
const STATUS_ORDER = ['review', 'running', 'blocked', 'ready', 'todo', 'triage'];
const STATE_ORDER = ['in review', 'in worktree', 'idle'];
const statusRank = x => {
  const i = STATUS_ORDER.indexOf(x.status);
  if (i >= 0) return i;
  const j = STATE_ORDER.indexOf(x.state);
  return STATUS_ORDER.length + (j < 0 ? STATE_ORDER.length : j); // unset status falls back to derived lifecycle rank after explicit lanes
};
export const byTaken = (x, y) => statusRank(x) - statusRank(y) || x.id.localeCompare(y.id);
export const itemLine = x => {
  const showTitle = slug(x.title) !== x.id;
  const tokens = [
    x.kind ? `[${x.kind}]` : '',
    x.status ? `[${x.status}]` : '',
    x.waitsOn ? `[waits-on: ${clip(x.waitsOn, 30)}]` : '',
    x.drift ? `[drift: ${clip(x.drift, 40)}]` : '',
    ...(x.flags || []).map(f => `[${f}]`),
    x.assignee ? `@${clip(x.assignee, 24)}` : '',
    x.owner ? clip(x.owner, 40) : '',
    typeof x.pr === 'number' ? `PR ${x.pr}` : '',
    x.idleTier ? `[idle ${x.idle}d]` : '', // stale suffix, last token; gated by idleTier so fresh items print none
  ].filter(Boolean);
  const tags = tokens.map(t => ` ${t}`).join('');
  const head = `- ${x.id}`;
  return head + (showTitle ? `: ${clip(x.title, Math.max(10, 110 - head.length - 2 - tags.length))}` : '') + tags; // ponytail: title gets what is left of 110 (min 10), tags never clipped; keeps 30 lines ~3.3k of OUT_MAX
};
const UNCLAIMED_STATUSES = new Set(['triage', 'todo', 'ready']);
function driftReason(status, state, reason, done, { wt = null, prState = null, hasCheckout = false } = {}) {
  if (done) return status && status !== 'done' ? 'done' : '';
  if (status === 'done') return 'not in done/';
  if (status === 'running') {
    if (wt) return '';
    if (state === 'open') return 'no worktree';
    if (state === 'idle') return reason;
    return hasCheckout ? 'worktree missing' : 'checkout missing';
  }
  if (status === 'review' || status === 'blocked') {
    if (state === 'idle') return reason;
    return prState === 'CLOSED' ? 'closed PR' : '';
  }
  if (UNCLAIMED_STATUSES.has(status)) {
    if (state === 'open') return '';
    return state === 'idle' ? reason : state === 'in worktree' ? 'in worktree' : 'open PR';
  }
  // Unset or unknown status: flag only when link/PR/worktree facts show non-open lifecycle state.
  if (state === 'open') return '';
  return state === 'idle' ? reason : state;
}
// Derived lifecycle facts + drift check against explicit `item.status`, pure. Precedence: done > in review > in worktree > idle > open.
// link { branch, checkout, linked } | null; cacheEntry = sync cache value | undefined; worktrees = worktrees(link.checkout) | null.
export const itemState = (item, link, cacheEntry, worktrees) => {
  const ce = link ? cacheEntry : null;
  const flags = [];
  if (ce?.ghOk === false) { const t = Date.parse(ce.at); flags.push(`gh as of ${Number.isNaN(t) ? 'unknown' : ageText(Date.now() - t)}`); }
  let state = 'open', reason = '';
  const hasCheckout = Boolean(link?.checkout && worktrees !== null);
  const wt = link ? worktrees?.find(w => !w.main && w.branch === link.branch) || null : null;
  if (item.done) state = 'done';
  else if (link) {
    if (ce?.prState === 'OPEN') state = 'in review';
    else if (wt) { state = 'in worktree'; reason = ageText(Date.now() - wt.commitMs); }
    else {
      state = 'idle';
      reason = !hasCheckout ? 'checkout missing'
        : ce?.prState === 'CLOSED' ? 'closed PR'
        : ce && ce.pr === null && ce.base ? `PR into ${ce.base}, not default`
        : ce?.prState === 'MERGED' ? 'landing PR merged before link time'
        : 'worktree missing';
    }
  }
  const drift = driftReason(item.status || '', state, reason, !!item.done, { wt, prState: ce?.prState || null, hasCheckout });
  return reason ? { state, reason, flags, drift } : { state, flags, drift };
};
