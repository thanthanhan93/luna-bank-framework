// Backlog entity: the one owner of the backlog file layout (ADR 0034), item ids, claim keys and item parsing. Used by: bin/feature/backlog.mjs, bin/feature/context.mjs, bin/feature/curate/commit.mjs, bin/feature/git-guard.mjs, bin/feature/serve.mjs, bin/entity/ledger.mjs. Imports entity/cache.mjs (sync cache) and infra/git.mjs (worktrees).
import { existsSync, readdirSync, mkdirSync, writeFileSync, renameSync, rmSync, linkSync, unlinkSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BANK } from '../infra/roots.mjs';
import { branch, worktrees } from '../infra/git.mjs';
import { cacheRoot, initCacheDir, readSyncCache, syncKey } from './cache.mjs';
import { overviewPath } from './note.mjs';
import { isDir, load2, load, clip } from '../infra/fs.mjs';
import { FM_RE, parse, setFm } from '../infra/frontmatter.mjs';
import { withLock } from '../infra/lock.mjs';
import { ageText, today, clock } from '../infra/time.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';


export const claimKey = () => branch() || null;

export const bdir = (proj, bank = BANK) => (bank === BANK ? join(BANK, 'work', proj, 'backlog') : join(bank, 'work', proj, 'backlog'));
export const itemPath = (proj, id, bank = BANK) => join(bdir(proj, bank), id + '.md');
export const claimPath = (proj, id, bank = BANK) => join(bdir(proj, bank), id + '.claim');
export const donePath = (proj, id, date) => join(bdir(proj), 'done', `${id}-${date}.md`);
export const itemRel = (proj, id) => `work/${proj}/backlog/${id}.md`;
export const bdirRel = proj => `work/${proj}/backlog/`;
export const isOpen = (proj, id) => existsSync(itemPath(proj, id));
const DONE_NAME = /^(.+)-(\d{4})-(\d{2})-(\d{2})\.md$/;
const DONE_BRANCH = /, branch (\S+)\s*$/;
const OPEN_TODO = /^\s*-\s*\[ \]\s*(.*)$/;
const DONE_TODO = /^\s*-\s*\[[xX]\]\s*(.*)$/;
export const STATUSES = ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done'];
export const DISPATCHER_LANES = new Set(['running', 'review', 'blocked', 'done']);
const FM_SHOW_ORDER = ['key', 'created', 'kind', 'status', 'assignee', 'waits-on', 'dispatch', 'source'];
const doneNames = d => (existsSync(d) ? readdirSync(d) : []).map(n => n.match(DONE_NAME)).filter(Boolean);
export const doneChecker = proj => {
  const d = join(bdir(proj), 'done');
  const ids = new Set(doneNames(d).map(m => m[1]));
  return id => ids.has(id);
};
export function listDoneIn(bank, proj) {
  const d = join(bank, 'work', proj, 'backlog', 'done');
  if (!existsSync(d)) return [];
  return doneNames(d).map(m => {
    const file = join(d, m[0]);
    return { id: m[1], date: `${m[2]}-${m[3]}-${m[4]}`, file, rel: `work/${proj}/backlog/done/${m[0]}`, text: load2(file) || '' };
  });
}
export const doneItems = (proj, days = cfg('windows.backlog_done_days'), now = Date.now()) => {
  const d = join(bdir(proj), 'done');
  if (!existsSync(d)) return [];
  const out = [];
  for (const f of readdirSync(d)) {
    const m = f.match(DONE_NAME);
    if (!m || new Date(+m[2], +m[3] - 1, +m[4]).getTime() < now - days * DAY_MS) continue;
    const lines = (load2(join(d, f)) || '').split(/\r?\n/);
    const done = lines.filter(l => l.startsWith('Done:')).at(-1) || '';
    out.push({ id: m[1], date: `${m[2]}-${m[3]}-${m[4]}`, branch: done.match(DONE_BRANCH)?.[1] || '', openTodos: lines.map(l => l.match(OPEN_TODO)).filter(Boolean).map(x => x[1]) });
  }
  return out;
};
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
export const closedTargets = (p, todos) => {
  const isDone = doneChecker(p);
  return new Set(todos.map(t => t.target).filter(id => !isOpen(p, id) && isDone(id)));
};
export const linkText = (branch, checkout, iso = new Date().toISOString()) => `${branch}\ncheckout: ${checkout}\nlinked: ${iso}\n`;
export const doneLine = (evidence, branch = '') => `Done: ${evidence}${branch ? `, branch ${branch}` : ''}`;
export const doneBranch = text => {
  const done = String(text || '').split(/\r?\n/).filter(l => l.startsWith('Done:')).at(-1) || '';
  return done.match(DONE_BRANCH)?.[1] || '';
};
export const ownerOf = (proj, id, bank = BANK) => load2(claimPath(proj, id, bank)).split('\n')[0].trim();
export const linkOf = (proj, id) => {
  if (!existsSync(claimPath(proj, id))) return null;
  const lines = load2(claimPath(proj, id)).split(/\r?\n/), val = k => lines.find(l => l.startsWith(k + ':'))?.slice(k.length + 1).trim() || '';
  const branch = ownerOf(proj, id), checkout = val('checkout'), linked = val('linked');
  return branch && checkout && linked ? { branch, checkout, linked } : null;
};
export const claimedBy = (proj, owner, bank = BANK) => {
  const d = bdir(proj, bank);
  let ents; try { ents = readdirSync(d); } catch { ents = []; }
  const f = ents.find(f => f.endsWith('.claim') && ents.includes(`${f.slice(0, -6)}.md`)
    && ownerOf(proj, f.slice(0, -6), bank) === owner);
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
export function readProjectItems(proj, bank = BANK) {
  const d = bdir(proj, bank);
  if (!proj || !existsSync(d)) return [];
  const byId = new Map();
  const readMeta = (id, file, done) => {
    const p = load(file);
    const body = p?.body || '';
    const kind = KINDS.includes(p?.fm?.kind) ? p.fm.kind : '';
    const measure = fieldOf(body, 'Measure');
    const cause = fieldOf(body, 'Cause') || body.match(/^Cause:[ \t]*(.*)$/m)?.[1]?.trim() || '';
    return { id, done, kind, measure, cause };
  };
  const dd = join(d, 'done');
  for (const m of doneNames(dd).sort((a, b) => a[0].localeCompare(b[0]))) byId.set(m[1], readMeta(m[1], join(dd, m[0]), true));
  for (const f of readdirSync(d).sort()) {
    if (!f.endsWith('.md') || f === 'README.md' || isDir(join(d, f))) continue;
    const id = f.slice(0, -3);
    byId.set(id, readMeta(id, join(d, f), false));
  }
  return [...byId.values()];
}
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
const HEADER_ORDER = ['Intent', 'Parent', 'Measure', 'Cause', 'catchable'];
export function setHeaderField(content, name, value) {
  const m = content.match(FM_RE), head = m ? m[0] : '', body = m ? content.slice(head.length) : content;
  const ls = body.split(/\r?\n/), end = headerEnd(ls), hdr = ls.slice(0, end);
  const idx = hdr.findIndex(l => new RegExp(`^${name}:`, 'i').test(l));
  if (idx >= 0) { ls[idx] = `${name}: ${value}`; return head + ls.join('\n'); }
  const rank = HEADER_ORDER.indexOf(name);
  let after = hdr.findIndex(l => /^#\s+/.test(l));
  for (let i = 0; i < rank; i++) {
    const k = hdr.findIndex(l => new RegExp(`^${HEADER_ORDER[i]}:`, 'i').test(l));
    if (k > after) after = k;
  }
  ls.splice(after >= 0 ? after + 1 : 0, 0, `${name}: ${value}`);
  return head + ls.join('\n');
}
export const setIntent = (content, intent) => setHeaderField(content, 'Intent', intent);
export const setMeasure = (content, measure) => setHeaderField(content, 'Measure', measure);
export const setCause = (content, cause) => setHeaderField(content, 'Cause', cause);
export const setCatchable = (content, catchable) => setHeaderField(content, 'catchable', catchable);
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
export function formatShow(content, id, { maxComments = cfg('backlog.show_comments_max_count'), maxCommentBytes = cfg('backlog.show_comment_max_bytes'), maxNotesBytes = cfg('backlog.show_notes_max_bytes') } = {}) {
  const { fm, body } = parse(content), out = [];
  if (fm && Object.keys(fm).length) {
    const keys = [...FM_SHOW_ORDER.filter(k => k in fm), ...Object.keys(fm).filter(k => !FM_SHOW_ORDER.includes(k))];
    out.push('---', ...keys.map(k => `${k}: ${Array.isArray(fm[k]) ? `[${fm[k].join(', ')}]` : fm[k]}`), '---');
  }
  const hdr = headerLines(body);
  const key = typeof fm?.key === 'string' ? fm.key.trim() : '';
  const title = hdr.find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id;
  out.push(key ? `# ${key} ${title}` : `# ${title}`);
  const intent = intentOf(body); if (intent) out.push(`Intent: ${intent}`);
  const parent = parentOf({ body }); if (parent) out.push(`Parent: ${parent}`);
  const plan = planOf(body); if (plan) out.push(`Plan: ${plan}`);
  const { open } = parseTodoBlock(body.split(/\r?\n/));
  if (open.length) out.push('Todo:', ...open.map((t, i) => `${i + 1}. [ ] ${t}`));
  const header = clipBytes(out.join('\n'), maxNotesBytes);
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
function withBacklogLock(dir, label, fn, { failOpenSetup = false } = {}) {
  let setupOk = true;
  try {
    initCacheDir(BANK);
    mkdirSync(dir, { recursive: true });
  } catch (e) {
    if (!failOpenSetup) throw e;
    setupOk = false;
  }
  if (!setupOk) return fn();
  return withLock(dir, fn, {
    waitMs: cfg('timeouts.lock_wait_ms'),
    staleMs: cfg('timeouts.lock_stale_ms'),
    pollMs: cfg('timeouts.lock_poll_ms'),
    label,
  });
}
export function withItemLock(proj, id, fn, opts) {
  return withBacklogLock(join(cacheRoot(BANK), 'backlog', proj, id), itemRel(proj, id), fn, opts);
}
export function withKeyLock(proj, fn, opts) {
  return withBacklogLock(join(cacheRoot(BANK), 'backlog', proj, '_key'), bdirRel(proj), fn, opts);
}
export function mutateItem(proj, id, fn, { failOpenSetup = false } = {}) {
  const path = itemPath(proj, id);
  return withItemLock(proj, id, () => {
    if (!existsSync(path)) return { ok: false, code: 2, error: `unknown item ${id}; run backlog list` };
    const content = readFileSync(path, 'utf8');
    const res = fn(content);
    if (!res.ok) return res;
    if (res.content !== undefined && res.content !== content) writeAtomic(path, setFm(res.content, { touched: new Date().toISOString() }));
    return res;
  }, { failOpenSetup });
}
/** @param {string} proj @param {string} id @param {{ date?: string | Date, evidence?: string, branch?: string, checkOwner?: ((owner: string) => string | null | undefined) | null, failOpenLockSetup?: boolean }} [opts] */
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
export const causeWarning = (id, kind, body = '') => {
  if (kind !== 'fix') return '';
  const miss = [/^Cause:[ \t]*\S/m.test(body) ? '' : 'Cause:', /^catchable:[ \t]*(yes|no)\b/m.test(body) ? '' : 'catchable: yes|no'].filter(Boolean);
  return miss.length ? `warn: ${id} is kind fix and closes without ${miss.join(' and ')}` : '';
};
export const parentOf = item => {
  for (const l of headerLines(item.body || '')) {
    if (/^Todo:/.test(l)) return null;
    const m = l.match(/^Parent:[ \t]*(\S+)/);
    if (m) return m[1];
  }
  return null;
};
export const claimedItem = (proj, b) => {
  if (!b || b === '?' || b === 'HEAD') return null;
  const id = claimedBy(proj, b);
  if (!id) return null;
  const body = load(itemPath(proj, id))?.body || '';
  return { id, title: body.split('\n').find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id, intent: intentOf(body) };
};
export const itemIntent = (proj, id) => {
  let p = isOpen(proj, id) ? load(itemPath(proj, id)) : null;
  if (!p) {
    const d = join(bdir(proj), 'done');
    const n = doneNames(d).filter(m => m[1] === id).map(m => m[0]).sort().pop();
    p = n ? load(join(d, n)) : null;
  }
  return p ? intentOf(p.body) : '';
};
export const backlogOf = rel => {
  const m = rel.match(/^work\/([^/]+)\/backlog\//);
  return m ? { proj: m[1], done: /^work\/[^/]+\/backlog\/done\//.test(rel) } : null;
};
export const backlogItemOf = rel => {
  const m = rel.match(/^work\/([^/]+)\/backlog\/(?:(done)\/)?([^/]+\.md)$/);
  if (!m) return null;
  const [, proj, done, file] = m;
  if (done) return DONE_NAME.test(file) ? { proj, done: true } : null;
  return file !== 'README.md' ? { proj, done: false } : null;
};
export const ID_MAX = 60;
export const slug = (t, max = ID_MAX) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, max).replace(/^-|-$/g, '');
export const KINDS = ['fix', 'feat', 'chore', 'decision'];
export const ITEM_ID = '[a-z0-9][a-z0-9-]*';
export const okId = id => new RegExp(`^${ITEM_ID}$`).test(id);
export const okNewId = id => id.length <= ID_MAX && okId(id);
export const KEY_PREFIX_RE = /^[A-Z]{2,6}$/;
export const ITEM_KEY_RE = /^([A-Za-z]{2,6})-(\d+)$/;
function overviewKeyPrefix(proj) {
  const text = load2(overviewPath(proj));
  if (!text) return null;
  const ls = text.split(/\r?\n/), b = sectionBounds(ls, 'Aliases');
  if (!b) return null;
  for (const l of ls.slice(b.start + 1, b.end)) {
    const m = l.trim().match(/^(?:-\s+)?Key prefix:\s*(\S+)/i);
    if (m) return m[1].trim();
  }
  return null;
}
export function projectKeyPrefix(proj) {
  const ov = overviewKeyPrefix(proj);
  if (ov !== null) {
    if (!KEY_PREFIX_RE.test(ov)) return { ok: false, error: `bank: backlog: invalid Key prefix '${ov}' in ${overviewPath(proj)}; must be 2-6 uppercase letters` };
    return { ok: true, prefix: ov };
  }
  const derived = proj.split('-').filter(Boolean).map(w => w[0]).join('').toUpperCase();
  if (!KEY_PREFIX_RE.test(derived)) {
    return { ok: false, error: `bank: backlog: cannot derive 2-6 letter key prefix from '${proj}'; set 'Key prefix: <PREFIX>' under ## Aliases in ${overviewPath(proj)}` };
  }
  return { ok: true, prefix: derived };
}
export function nextKeyNum(proj) {
  const d = bdir(proj);
  let max = 0;
  const scanKey = file => {
    const m = typeof load(file)?.fm?.key === 'string' ? load(file).fm.key.trim().match(ITEM_KEY_RE) : null;
    if (m) max = Math.max(max, Number(m[2]));
  };
  if (existsSync(d)) {
    for (const f of readdirSync(d)) {
      if (f.endsWith('.md') && f !== 'README.md' && !isDir(join(d, f))) scanKey(join(d, f));
    }
    const dd = join(d, 'done');
    for (const m of doneNames(dd)) scanKey(join(dd, m[0]));
  }
  return max + 1;
}
export function resolveItemId(proj, ref) {
  if (okId(ref) && existsSync(itemPath(proj, ref))) return ref;
  const raw = String(ref || '').trim();
  if (!ITEM_KEY_RE.test(raw)) return null;
  const want = raw.toUpperCase(), d = bdir(proj);
  if (!existsSync(d)) return null;
  for (const f of readdirSync(d).sort()) {
    if (!f.endsWith('.md') || f === 'README.md' || isDir(join(d, f))) continue;
    const k = load(join(d, f))?.fm?.key;
    if (typeof k === 'string' && k.trim().toUpperCase() === want) return f.slice(0, -3);
  }
  return null;
}
export function backfillKeys(proj, prefix) {
  return withKeyLock(proj, () => {
    const d = bdir(proj);
    if (!existsSync(d)) return [];
    let next = nextKeyNum(proj);
    const missing = [];
    for (const f of readdirSync(d).sort()) {
      if (!f.endsWith('.md') || f === 'README.md' || isDir(join(d, f))) continue;
      const id = f.slice(0, -3), file = join(d, f), raw = readFileSync(file, 'utf8'), parsed = parse(raw);
      if (typeof parsed?.fm?.key === 'string' && parsed.fm.key.trim()) continue;
      missing.push({ id, file, raw, created: String(parsed?.fm?.created || '') });
    }
    missing.sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
    const assigned = [];
    for (const item of missing) {
      const key = `${prefix}-${next++}`;
      writeAtomic(item.file, setFm(item.raw, { key }));
      assigned.push({ id: item.id, key });
    }
    return assigned;
  });
}
export function deriveLane(proj, { status = '', intent = '', waitsOn = '' } = {}, isDone = null) {
  if (DISPATCHER_LANES.has(status)) return status;
  if (!String(intent || '').trim()) return 'triage';
  const w = String(waitsOn || '').trim();
  if (!w) return 'ready';
  if (okId(w) && !isOpen(proj, w) && (isDone || doneChecker(proj))(w)) return 'ready';
  return 'todo';
}
const commentMs = line => {
  const m = line.match(/^- (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) /);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN;
};
export const lastChangeMs = (fm, body) => {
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
export const idleDays = (fm, body, now = Date.now()) => {
  const ms = lastChangeMs(fm, body);
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor((now - ms) / DAY_MS));
};
export const idleTier = (days, tiers = [cfg('idle.amber_days'), cfg('idle.orange_days'), cfg('idle.red_days')]) => {
  if (days == null || days < tiers[0]) return '';
  return days >= tiers[2] ? 'red' : days >= tiers[1] ? 'orange' : 'amber';
};
export function items(proj, { states = true } = {}) {
  const d = bdir(proj);
  if (!existsSync(d)) return [];
  const cache = states ? readSyncCache(BANK) : {}, wts = new Map();
  const fs = readdirSync(d);
  const open = fs.filter(x => x.endsWith('.md') && x !== 'README.md' && !isDir(join(d, x)));
  return open.map(f => {
    const id = f.slice(0, -3), p = load(join(d, f));
    const title = p?.body.split('\n').find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || id;
    const todos = (p?.body || '').split('\n').map(l => l.match(OPEN_TODO)).filter(Boolean).map(m => m[1]);
    const owner = fs.includes(`${id}.claim`) ? (ownerOf(proj, id) || '?') : '';
    const body = p?.body || '';
    const link = fs.includes(`${id}.claim`) ? linkOf(proj, id) : null;
    const key = typeof p?.fm?.key === 'string' ? p.fm.key.trim() : '';
    const kind = KINDS.includes(p?.fm?.kind) ? p.fm.kind : '';
    const status = STATUSES.includes(p?.fm?.status) ? p.fm.status : '';
    const assignee = typeof p?.fm?.assignee === 'string' ? p.fm.assignee.trim() : '';
    const waitsOn = typeof p?.fm?.['waits-on'] === 'string' ? p.fm['waits-on'].trim() : '';
    const dispatch = typeof p?.fm?.dispatch === 'string' ? p.fm.dispatch.trim() : '';
    const idle = idleDays(p?.fm, body);
    const item = { id, ...(key ? { key } : {}), title, todos, owner, intent: intentOf(body), parent: parentOf({ body }), body, kind, status, assignee, waitsOn, dispatch, idle, idleTier: idleTier(idle), checkout: link?.checkout || '', linked: link?.linked || '' };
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
  return STATUS_ORDER.length + (j < 0 ? STATE_ORDER.length : j);
};
export const byTaken = (x, y) => statusRank(x) - statusRank(y) || x.id.localeCompare(y.id);
export const itemLine = x => {
  const showTitle = !x.key && slug(x.title) !== x.id;
  const tokens = [
    x.kind ? `[${x.kind}]` : '',
    x.status ? `[${x.status}]` : '',
    x.waitsOn ? `[waits-on: ${clip(x.waitsOn, 30)}]` : '',
    x.drift ? `[drift: ${clip(x.drift, 40)}]` : '',
    ...(x.flags || []).map(f => `[${f}]`),
    x.assignee ? `@${clip(x.assignee, 24)}` : '',
    x.owner ? clip(x.owner, 40) : '',
    typeof x.pr === 'number' ? `PR ${x.pr}` : '',
    x.idleTier ? `[idle ${x.idle}d]` : '',
  ].filter(Boolean);
  const tags = tokens.map(t => ` ${t}`).join('');
  if (x.key) {
    const head = `- ${x.key}`;
    return `${head} ${clip(x.title || x.id, Math.max(10, 110 - head.length - 1 - tags.length))}${tags}`;
  }
  const head = `- ${x.id}`;
  return head + (showTitle ? `: ${clip(x.title, Math.max(10, 110 - head.length - 2 - tags.length))}` : '') + tags;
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
  if (state === 'open') return '';
  return state === 'idle' ? reason : state;
}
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
