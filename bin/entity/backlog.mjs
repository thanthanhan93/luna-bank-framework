// Backlog entity: the one owner of the backlog file layout (ADR 0034), item ids, claim keys and item parsing. Used by: bin/feature/backlog.mjs, bin/feature/context.mjs, bin/feature/curate/commit.mjs, bin/feature/git-guard.mjs, bin/feature/serve.mjs, bin/entity/ledger.mjs. Imports entity/cache.mjs (sync cache) and infra/git.mjs (worktrees).
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { branch, worktrees } from '../infra/git.mjs';
import { readSyncCache, syncKey } from './cache.mjs';
import { isDir, load2, load, clip } from '../infra/fs.mjs';
import { ageText } from '../infra/time.mjs';
import { DAY_MS } from '../infra/config.mjs';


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
// todo targets with no open backlog file that are closed under backlog/done/
export const closedTargets = (p, todos) => {
  const isDone = doneChecker(p);
  return new Set(todos.map(t => t.target).filter(id => !isOpen(p, id) && isDone(id)));
};
// Link file <id>.claim (seam `link file`): line 1 branch, line 2 `checkout: <absolute git common dir>`, line 3 `linked: <ISO time>`. Readers compare line 1 only; a legacy one-line link still resolves.
export const linkText = (branch, checkout, iso = new Date().toISOString()) => `${branch}\ncheckout: ${checkout}\nlinked: ${iso}\n`;
// Done line (seam `Done line`, evidence form): `Done: <evidence>[, branch <branch>]`, no trailing newline; sync writes `Done: PR <n> merged <date>, branch <branch>`.
export const doneLine = (evidence, branch = '') => `Done: ${evidence}${branch ? `, branch ${branch}` : ''}`;
export const ownerOf = (proj, id) => load2(claimPath(proj, id)).split('\n')[0].trim(); // '' without a link file
// Link of item id (seam `link file`): { branch, checkout, linked }, '' for an absent field; null without a link file. Branch = ownerOf (empty line 1 gives '?').
export const linkOf = (proj, id) => {
  if (!existsSync(claimPath(proj, id))) return null;
  const lines = load2(claimPath(proj, id)).split(/\r?\n/), val = k => lines.find(l => l.startsWith(k + ':'))?.slice(k.length + 1).trim() || '';
  return { branch: ownerOf(proj, id) || '?', checkout: val('checkout'), linked: val('linked') };
};
// id of the open item whose link line 1 equals owner equals owner, else '' (leftover claim without an open item = unclaimed)
export const claimedBy = (proj, owner) => {
  const d = bdir(proj);
  let ents; try { ents = readdirSync(d); } catch { ents = []; }
  const f = ents.find(f => f.endsWith('.claim') && ents.includes(`${f.slice(0, -6)}.md`)
    && ownerOf(proj, f.slice(0, -6)) === owner);
  return f ? f.slice(0, -6) : '';
};
const intentOf = body => body.match(/^Intent:[ \t]*(.*)$/m)?.[1].trim() || '';
// A `kind: fix` item closes with `Cause: <path:line or PR n>` and `catchable: yes|no` (docs/spec/practices/README.md Diagnosis); '' when it does, else the warn line. Other kinds never warn.
export const causeWarning = (id, kind, body = '') => {
  if (kind !== 'fix') return '';
  const miss = [/^Cause:[ \t]*\S/m.test(body) ? '' : 'Cause:', /^catchable:[ \t]*(yes|no)\b/m.test(body) ? '' : 'catchable: yes|no'].filter(Boolean);
  return miss.length ? `warn: ${id} is kind fix and closes without ${miss.join(' and ')}` : '';
};
// Parent id of an item (seam `Parent field`): the `Parent: <id>` line in the header, i.e. before the first `Todo:` line; null without it.
export const parentOf = item => {
  for (const l of (item.body || '').split(/\r?\n/)) {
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
    const blocked = todos.length > 0 && todos[0].includes('(blocked:');
    const parked = todos.length > 0 && todos.every(t => / when /.test(t));
    const trigger = todos[0]?.includes(' when ') ? todos[0].slice(todos[0].indexOf(' when ') + 6).trim() : '';
    const body = p?.body || '';
    const link = fs.includes(`${id}.claim`) ? linkOf(proj, id) : null;
    const kind = KINDS.includes(p?.fm?.kind) ? p.fm.kind : '';
    const item = { id, title, todos, owner, blocked, parked, trigger, intent: intentOf(body), parent: parentOf({ body }), body, kind, checkout: link?.checkout || '', linked: link?.linked || '' };
    if (!states) return item;
    const ce = cache[syncKey(proj, id)];
    if (link?.checkout && !wts.has(link.checkout)) wts.set(link.checkout, worktrees(link.checkout));
    const st = itemState(item, link, ce, link?.checkout ? wts.get(link.checkout) : null);
    return { ...item, state: st.state, reason: st.reason || '', flags: st.flags, pr: link ? (ce?.pr ?? null) : null, cachedAt: link ? ce?.at || '' : '' };
  });
}
const STATE_ORDER = ['in review', 'in worktree', 'idle'];
const stateRank = x => { const i = STATE_ORDER.indexOf(x.state); return i < 0 ? STATE_ORDER.length : i; }; // unknown or missing state sorts as open
export const byTaken = (x, y) => stateRank(x) - stateRank(y) || x.id.localeCompare(y.id); // in review, in worktree, idle, open, then id
export const itemLine = x => {
  const showTitle = slug(x.title) !== x.id;
  const state = x.state && x.state !== 'open' ? `[${x.state}${x.reason ? `: ${x.reason}` : ''}]` : '';
  const tokens = [x.kind ? `[${x.kind}]` : '', state, ...(x.flags || []).map(f => `[${f}]`), x.owner ? clip(x.owner, 40) : '', typeof x.pr === 'number' ? `PR ${x.pr}` : ''].filter(Boolean);
  const tags = tokens.map(t => ` ${t}`).join('');
  const head = `- ${x.id}`;
  return head + (showTitle ? `: ${clip(x.title, Math.max(10, 110 - head.length - 2 - tags.length))}` : '') + tags; // ponytail: title gets what is left of 110 (min 10), tags never clipped; keeps 30 lines ~3.3k of OUT_MAX
};
// Lifecycle state of an item (seam `item state`), pure. Precedence: done > in review > in worktree > idle > open; the last three of those with a link only.
// link { branch, checkout, linked } | null; cacheEntry = sync cache value | undefined; worktrees = worktrees(link.checkout) | null.
export const itemState = (item, link, cacheEntry, worktrees) => {
  const flags = [];
  if (item.blocked) flags.push('blocked');
  if (item.parked) flags.push(item.trigger ? `parked: when ${clip(item.trigger, 40)}` : 'parked');
  if (cacheEntry?.ghOk === false) { const t = Date.parse(cacheEntry.at); flags.push(`gh as of ${Number.isNaN(t) ? 'unknown' : ageText(Date.now() - t)}`); }
  if (item.done) return { state: 'done', flags };
  if (!link) return { state: 'open', flags };
  if (cacheEntry?.prState === 'OPEN') return { state: 'in review', flags };
  const wt = worktrees?.find(w => !w.main && w.branch === link.branch);
  if (wt) return { state: 'in worktree', reason: ageText(Date.now() - wt.commitMs), flags };
  const reason = !link.checkout || worktrees === null ? 'checkout missing'
    : cacheEntry?.prState === 'CLOSED' ? 'closed PR'
    : cacheEntry && cacheEntry.pr === null && cacheEntry.base ? `PR into ${cacheEntry.base}, not default`
    : cacheEntry?.prState === 'MERGED' ? 'landing PR merged before link time'
    : 'worktree missing';
  return { state: 'idle', reason, flags };
};
