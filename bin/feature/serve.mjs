#!/usr/bin/env node
// Bank browser: `bank ui [port] [--no-open]` → http://127.0.0.1:4777, opens the browser (already running: just opens it).
// Lists bank files under KINDS (.md, plus any kind under work/<p>/docs/ and docs/: bankFile); delete moves to a per-bank trash dir (.cache/ui-trash, legacy shared dir migrated), auto-purge after trash.max_age_days, purge endpoint. Commits only on explicit POST /api/commit (local snapshot via snapshotBank, never pushes). Localhost only. Page: bin/feature/serve.html (re-read per request).
import { createServer } from 'node:http';
import { readFileSync, realpathSync, lstatSync, renameSync, mkdirSync, existsSync, rmSync, copyFileSync, readdirSync, cpSync } from 'node:fs';
import { join, dirname, sep, basename, relative } from 'node:path';
import { homedir } from 'node:os';
import { BANK as BANK0 } from '../infra/roots.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { gitBank, project } from '../infra/git.mjs';
import { filesDeep } from '../infra/fs.mjs';
import { items, doneItems, backlogItemOf, itemRel, parentOf, KINDS as ITEM_KINDS, STATUSES as ITEM_STATUSES, okId, isOpen, commentsOf } from '../entity/backlog.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { KINDS, bankFile } from '../entity/layers.mjs';
import { SWITCHABLE, SUBAGENT_SWITCHABLE, offSet, setOff } from '../entity/context-switch.mjs';
import { isProjectName } from '../entity/project.mjs';
import { readGuards } from '../entity/guard.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import { SKILLS_DIR } from '../entity/skill.mjs';
import { cacheRoot, ensureCache } from '../entity/cache.mjs';
import { snapshotBank, secretOf } from './sync.mjs';
import { execFile } from 'node:child_process';

const BANK = realpathSync(BANK0);
const perBankTrash = () => join(cacheRoot(BANK), 'ui-trash');
const trashDir = () => cfg('paths.trash_dir') || perBankTrash();
const args = process.argv.slice(2), PORT = +(args.find(a => /^\d+$/.test(a)) ?? 4777);

const git = (...a) => { try { return gitBank(...a); } catch { return ''; } }; // errors -> ''
const walk = (d, top = '') => filesDeep(d, { soft: true, keep: f => bankFile(top + f) }); // unreadable dir -> [] for that subtree
const move = (a, b) => {
  mkdirSync(dirname(b), { recursive: true });
  try {
    renameSync(a, b);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    if (lstatSync(a).isDirectory()) {
      try { cpSync(a, b, { recursive: true }); } catch (x) { rmSync(b, { recursive: true, force: true }); throw x; }
      rmSync(a, { recursive: true, force: true });
    } else {
      try { copyFileSync(a, b); } catch (x) { rmSync(b, { force: true }); throw x; }
      rmSync(a);
    }
  }
};

let migrated = false;
function migrateTrash() {
  if (migrated || cfg('paths.trash_dir')) return;
  migrated = true;
  const legacy = join(homedir(), '.cache', 'bank-ui-trash');
  if (!existsSync(legacy)) return;
  const dstRoot = perBankTrash();
  if (trashDir() === perBankTrash()) ensureCache(BANK);
  mkdirSync(dstRoot, { recursive: true });
  let entries;
  try { entries = readdirSync(legacy, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^\d+$/.test(ent.name)) continue;
    const dst = join(dstRoot, ent.name);
    if (taken(dst)) continue;
    try { move(join(legacy, ent.name), dst); } catch { /* skip unreadable/odd entry */ }
  }
}

function purgeTrash() {
  migrateTrash();
  const dir = trashDir();
  const cutoff = Date.now() - cfg('trash.max_age_days') * DAY_MS;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^\d+$/.test(ent.name)) continue;
    if (Number(ent.name) < cutoff) {
      try { rmSync(join(dir, ent.name), { recursive: true, force: true }); } catch { /* skip unreadable/odd entry */ }
    }
  }
}

// body cache keyed by mtimeMs+size: warm /api/state calls skip re-reading every file (1450+ files made each load take seconds).
// refs depend on all bodies, so they recompute only when some body changed: any cache miss or pruned path bumps `version`.
const bodyCache = new Map(); // path -> { k: '<mtimeMs>:<size>', t }
let version = 0;
const refsCache = { v: -1, refs: new Map() }; // path -> refs array
function bodyOf(p, st) {
  const k = `${st.mtimeMs}:${st.size}`, hit = bodyCache.get(p);
  if (hit && hit.k === k) return hit.t;
  let t; try { t = readFileSync(join(BANK, p), 'utf8'); } catch { return null; } // file vanished between walk and read
  version++; // any changed body: refs recompute
  bodyCache.set(p, { k, t });
  return t;
}
// referenced-by per path, recomputed only when some body changed (refsCache.v tracks the last version seen)
function computeRefs() {
  if (refsCache.v === version) return refsCache.refs;
  const refs = new Map(), owners = new Map(); // owners: pattern -> paths it names (`<scope>/<slug>`, or a hyphenated `<slug>`)
  for (const p of bodyCache.keys()) {
    const slug = basename(p, '.md'), pats = [`${p.split('/')[1]}/${slug}`, ...(slug.includes('-') ? [slug] : [])];
    refs.set(p, []);
    for (const x of pats) { if (!owners.has(x)) owners.set(x, []); owners.get(x).push(p); }
  }
  // one pass per body: tokenise path-like words, look each part and adjacent part pair up in `owners` (was O(n^2) includes(): 12s+ blocking the server at 2.9k files)
  for (const [o, { t }] of bodyCache) {
    const hit = new Set();
    for (const tok of t.match(/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*/g) ?? []) {
      // each part as written and without its extension: `x.html` also names `x.md` (a sibling doc), `x.md` names `x`
      const parts = tok.split('/').map(x => { x = x.replace(/\.+$/, ''); const bare = x.replace(/\.[A-Za-z0-9]+$/, ''); return bare && bare !== x ? [x, bare] : [x]; });
      for (let i = 0; i < parts.length; i++) {
        const cs = [...parts[i], ...(i + 1 < parts.length ? parts[i].flatMap(a => parts[i + 1].map(b => `${a}/${b}`)) : [])];
        for (const c of cs) for (const p of owners.get(c) ?? []) if (p !== o) hit.add(p);
      }
    }
    for (const p of hit) refs.get(p).push(o);
  }
  refsCache.v = version; refsCache.refs = refs;
  return refs;
}

function firstBlockedReason(todos = []) {
  for (const t of todos) {
    const m = t.match(/\(blocked:\s*(.+?)\)(?:\s|$)/i) || t.match(/\(blocked:\s*([^)]+)\)/i);
    if (m && m[1].trim()) return m[1].trim();
  }
  return '';
}

function statusCounts() {
  const ents = git('status', '--porcelain', '-z', '-uall').split('\0').filter(Boolean);
  const held = [], seen = new Set();
  let dirty = 0;
  for (let i = 0; i < ents.length; i++) {
    const paths = [ents[i].slice(3)];
    if (/[RC]/.test(ents[i].slice(0, 2)) && i + 1 < ents.length) paths.push(ents[++i]);
    let isHeld = false;
    for (const p of paths) {
      const secret = secretOf(p);
      if (!secret) continue;
      isHeld = true;
      if (!seen.has(p)) { seen.add(p); held.push({ p, secret }); }
    }
    if (!isHeld) dirty++;
  }
  return { dirty, held };
}

// cheap freshness fingerprint over bank file paths + mtimes + sizes (no body reads): the page reloads on focus only when it changes
function stampOf() {
  let h = 0x811c9dc5, n = 0;
  const mix = s => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } };
  for (const k of KINDS) for (const f of walk(join(BANK, k), k + '/')) {
    const p = join(k, f); let st;
    try { st = lstatSync(join(BANK, p)); if (!st.isFile()) continue; } catch { continue; }
    n++; mix(`${p}\u0000${st.mtimeMs}\u0000${st.size}\u0001`);
  }
  return `${n}:${(h >>> 0).toString(36)}`;
}

function indexFiles() {
  const tracked = new Set(git('ls-files').split('\n')), files = [], seen = new Set();
  for (const k of KINDS) for (const f of walk(join(BANK, k), k + '/')) {
    const p = join(k, f); let st;
    try { st = lstatSync(join(BANK, p)); if (!st.isFile()) continue; } catch { continue; }
    seen.add(p);
    const t = bodyOf(p, st);
    if (t == null) continue;
    const { fm, body } = p.endsWith('.md') ? parse(t) : { fm: null, body: (/<title>([^<]*)/i.exec(t)?.[1] ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]) }, str = v => [].concat(v ?? '').join(' '); // a non-.md doc: summary is its html <title>, else none
    const skill = k === SKILLS_DIR; // skills/<scope>/<name>/SKILL.md: group by scope like rules and knowledge, summary is the description
    /** @type {Record<string, any>} */
    const entry = { p, summary: str(fm?.summary ?? (skill ? fm?.description : '')) || (body.split('\n').find(l => l.trim())?.trim().replace(/^#+\s+/, '') || '').slice(0, 120), created: str(fm?.created), mtime: st.mtime.toISOString().slice(0, 10), lines: t.split('\n').length, tracked: tracked.has(p) }; // no dir: the client derives it from p (skills groups one level up)
    if (/^work\/[^/]+\/log\//.test(p)) entry.curated = /^work\/[^/]+\/log\/archive\//.test(p);
    if (fm && 'invalid_at' in fm) entry.dead = true;
    const bl = backlogItemOf(p);
    if (bl && ITEM_KINDS.includes(fm?.kind)) entry.kind = fm.kind; // frontmatter only; the id prefix is not read
    if (bl?.done) {
      entry.status = 'done'; entry.state = 'done'; entry.doneDate = entry.mtime;
      entry.parent = parentOf({ body }) || '';
    }
    files.push(entry);
  }
  for (const p of bodyCache.keys()) if (!seen.has(p)) { bodyCache.delete(p); version++; } // a deleted file changes refs too
  // /api/state stays a light index (tree, chips, kanban fields): summary/created/lines derive from the body and are served per tab by GET /api/tab
  const meta = new Map(files.map(f => [f.p, [f.summary, f.created, f.lines, f.mtime]]));
  for (const f of files) { delete f.summary; delete f.created; delete f.lines; delete f.mtime; }
  return { files, meta };
}

function state() {
  const { files } = indexFiles();
  // refs (referenced-by badges) are the one O(n²) scan (2.5s at 1.4k files): served separately by GET /api/refs so state stays fast. Upgrade: link index at ~1k notes.
  // backlog state from backlog.mjs items() (same MEMORY_BANK; ponytail: its BANK is not realpath'd, so a symlinked MEMORY_BANK still resolves the same files)
  // items(p) derives lifecycle drift/flags/pr per item (one `git worktree list` per distinct checkout)
  for (const p of new Set(files.map(f => backlogItemOf(f.p)?.proj).filter(Boolean))) {
    for (const x of items(p)) {
      const f = files.find(f => f.p === itemRel(p, x.id));
      if (f && f.state !== 'done') Object.assign(f, { status: x.status, assignee: x.assignee, waitsOn: x.waitsOn, drift: x.drift, state: x.state, reason: x.reason, flags: x.flags, pr: x.pr, idle: x.idle, idleTier: x.idleTier, parent: x.parent || '', intent: x.intent || '', blockedReason: firstBlockedReason(x.todos) || (x.status === 'blocked' ? (commentsOf(bodyCache.get(f.p)?.t || '').at(-1) || '').replace(/^-\s*/, '').slice(0, 200) : '') });
    }
    for (const d of doneItems(p, Infinity)) {
      const f = files.find(f => f.p === `work/${p}/backlog/done/${d.id}-${d.date}.md`);
      if (f) f.doneDate = d.date;
    }
  }
  purgeTrash();
  const trash = filesDeep(trashDir(), { soft: true }).map(f => { const [id, ...r] = f.split(sep); return { id, p: r.join('/') }; }).filter(x => /^\d+$/.test(x.id) && KINDS.includes(x.p.split('/')[0]) && bankFile(x.p));
  const a = git('rev-list', '--count', '@{u}..HEAD').trim(); // '' = no upstream or git error
  const { dirty, held } = statusCounts();
  return { bank: BANK, kinds: KINDS, files, trash, trashMaxAgeDays: cfg('trash.max_age_days'), dirty, held, ahead: a === '' ? null : +a, stamp: stampOf() };
}

// rel → real bank file at BANK/<kind>/… (bankFile); symlinks refused (realpath must equal the joined path).
const safe = rel => { try { const f = join(BANK, rel || ''), r = realpathSync(f); return r === f && bankFile(relative(BANK, r).split(sep).join('/')) && KINDS.some(k => r.startsWith(join(BANK, k) + sep)) && lstatSync(r).isFile() ? r : null; } catch { return null; } };
const taken = f => { try { lstatSync(f); return true; } catch { return false; } }; // unlike existsSync, true for a dangling symlink

// Check card and context card data: sizes come from checkData, one row per project; the UI picks the scope (its project filter), defaulting to the server's cwd project, else global.
async function checkState() {
  const { checkData } = await import('./check.mjs'), { bad, warn, sizes, shared } = checkData(true);
  return { bad, warn, sizes, shared, scope: sizes.find(z => z.scope === project(process.cwd()))?.scope ?? 'global' };
}
// Context switch state: bank-wide (one off file for the whole bank); per-scope char counts come from the check sizes rows the UI already has.
async function contextState() {
  const { shared } = await checkState();
  return { switchable: SWITCHABLE, off: SWITCHABLE.filter(n => offSet(BANK).has(n)), subagent: { switchable: SUBAGENT_SWITCHABLE, off: SUBAGENT_SWITCHABLE.filter(n => offSet(BANK, 'subagent').has(n)) }, shared };
}

function restore(id, p) {
  migrateTrash();
  if (!/^\d+$/.test(id || '') || !new RegExp(`^(${KINDS.join('|')})/.+`).test(p || '') || !bankFile(p) || p.split('/').includes('..')) return [400, 'bad id or path'];
  const src = join(trashDir(), id, p), dst = join(BANK, p);
  if (!existsSync(src)) return [404, 'not in trash'];
  if (taken(dst)) return [409, `${p} exists again; delete or rename it first`];
  let d = BANK; for (const s of dirname(p).split('/')) { d = join(d, s); try { if (lstatSync(d).isSymbolicLink()) return [400, 'symlinked dir']; } catch { break; } }
  move(src, dst);
  if (!filesDeep(join(trashDir(), id), { soft: true }).length) rmSync(join(trashDir(), id), { recursive: true, force: true });
  return [204, ''];
}

function purgeKind(kind) {
  if (!KINDS.includes(kind)) return [400, 'bad kind'];
  migrateTrash();
  const dir = trashDir();
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return [204, '']; }
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^\d+$/.test(ent.name)) continue;
    const entryDir = join(dir, ent.name);
    const kindDir = join(entryDir, kind);
    if (taken(kindDir)) {
      try { rmSync(kindDir, { recursive: true, force: true }); } catch {}
    }
    if (!filesDeep(entryDir, { soft: true }).length) {
      try { rmSync(entryDir, { recursive: true, force: true }); } catch {}
    }
  }
  return [204, ''];
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), q = k => u.searchParams.get(k), { port } = server.address();
  const send = (code, body = '', type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'x-frame-options': 'DENY' }); /* no clickjacked Delete */ res.end(body); };
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403, 'bad host'); // DNS rebinding
  // Mutations need a custom header, so a cross-origin page must pass a CORS preflight we never grant.
  if (req.method !== 'GET' && req.headers['x-bank'] !== '1') return send(403, 'missing x-bank header');
  try {
    switch (`${req.method} ${u.pathname}`) {
      case 'GET /': return send(200, readFileSync(new URL('./serve.html', import.meta.url)), 'text/html; charset=utf-8');
      case 'GET /api/state': {
        let curate = ''; // notice failure must not break the state
        try { curate = (await import('./context.mjs')).curateNoticeLine(project(process.cwd())); } catch { /* keep '' */ }
        const snapshot = state(), dirs = [], indexes = new Map();
        const files = snapshot.files.map(({ p, tracked, curated, ...rest }) => {
          const split = p.lastIndexOf('/'), dir = p.slice(0, split);
          if (!indexes.has(dir)) { indexes.set(dir, dirs.length); dirs.push(dir); }
          const flags = (tracked ? 1 : 0) | (curated === true ? 2 : curated === false ? 4 : 0);
          const row = [indexes.get(dir), p.slice(split + 1), flags];
          if (Object.keys(rest).length) row.push(rest);
          return row;
        });
        return send(200, JSON.stringify({ ...snapshot, dirs, files, curate }), 'application/json');
      }
      case 'GET /api/refs': { const refs = computeRefs(); return send(200, JSON.stringify({ v: refsCache.v, refs: Object.fromEntries(refs) }), 'application/json'); }
      // per-tab payload (summary, created, lines) for the light /api/state; k='' is all kinds, kanban is the backlog subset
      case 'GET /api/tab': {
        const k = q('k') ?? '';
        if (k && !KINDS.includes(k) && k !== 'kanban') return send(400, 'bad tab');
        const { meta } = indexFiles(), out = {};
        for (const [p, m] of meta) if (!k || (k === 'kanban' ? p.includes('/backlog/') : p.startsWith(k + '/'))) out[p] = m;
        return send(200, JSON.stringify(out), 'application/json');
      }
      case 'GET /api/stamp': return send(200, JSON.stringify({ stamp: stampOf() }), 'application/json');
      case 'GET /api/file': { const f = safe(q('p')); return f ? send(200, readFileSync(f, 'utf8')) : send(404, 'not found'); } // always text/plain: an .html doc shows as source here
      // An .html doc opened as a page, in a new tab: CSP sandbox gives it a null origin, so its scripts cannot call this API.
      case 'GET /api/open': { const f = safe(q('p')); return f && f.endsWith('.html') ? (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': 'sandbox allow-scripts', 'x-frame-options': 'DENY' }), res.end(readFileSync(f))) : send(404, 'not found'); }
      case 'GET /api/search': {
        const query = q('q') ?? '', { hasTerms, searchFull } = await import('./search.mjs');
        if (!hasTerms(query)) return send(200, JSON.stringify({ status: '', hits: [] }), 'application/json');
        const { status, hits } = await searchFull(BANK, query, { k: 20, warn: () => {} });
        return send(200, JSON.stringify({ status, hits }), 'application/json');
      }
      case 'DELETE /api/file': {
        const f = safe(q('p')); if (!f) return send(404, 'not found');
        if (/^work\/[^/]+\/log\/[^/]+\.md$/.test(relative(BANK, f).split(sep).join('/'))) return send(403, 'a log or stub leaves log/ only through curate');
        migrateTrash();
        if (trashDir() === perBankTrash()) ensureCache(BANK);
        move(f, join(trashDir(), String(Date.now()), relative(BANK, f))); console.log(`deleted ${relative(BANK, f)} → ${trashDir()}`); return send(204);
      }
      case 'GET /api/check': return send(200, JSON.stringify(await checkState()), 'application/json');
      case 'GET /api/context': return send(200, JSON.stringify(await contextState()), 'application/json');
      case 'POST /api/context': {
        const n = q('name'), group = q('group') ?? 'main';
        if (!['main', 'subagent'].includes(group) || !(group === 'subagent' ? SUBAGENT_SWITCHABLE : SWITCHABLE).includes(n) || !['on', 'off'].includes(q('set'))) return send(400, 'bad name or set');
        setOff(BANK, [n], q('set') === 'off', group);
        return send(200, JSON.stringify(await contextState()), 'application/json');
      }
      case 'GET /api/guards': {
        const { rowsOf } = await import('./guard-list.mjs'), guards = readGuards(BANK);
        let recs = []; // unreadable signals leave zero counts, not a 500
        try { recs = readSignals(BANK); } catch {}
        const by = new Map(guards.map(g => [`${g.scope}/${g.id}`, g]));
        return send(200, JSON.stringify(rowsOf(guards, recs).map(r => { const g = by.get(`${r.scope}/${r.id}`); return { ...r, fm: g.fm ?? {}, event: [g.fm?.event ?? []].flat().map(String), body: g.body }; })), 'application/json');
      }
      case 'POST /api/backlog-status': { // Kanban drag: the same code path as `bank backlog status`; done stays with `backlog done`
        const it = backlogItemOf(q('p') ?? ''), to = q('status');
        if (!it || it.done || !isProjectName(it.proj)) return send(404, 'unknown item'); // isProjectName: proj '.' or '..' would resolve outside the project backlog
        if (!ITEM_STATUSES.includes(to) || to === 'done') return send(400, `status must be one of ${ITEM_STATUSES.filter(s => s !== 'done').join('|')} (done: use backlog done)`);
        const id = basename(q('p'), '.md');
        if (!okId(id) || !isOpen(it.proj, id)) return send(404, 'unknown item');
        // The lane's required input travels with the drop (the UI prompts for it); there is no placeholder default: applyStatus refuses a move that lacks its input (409, message shown in the UI). Values are validated in the cores (same rejections as the CLI); the assign for `running` happens inside the same applyStatus mutation, so a refused move writes nothing.
        const flags = { '--by': 'bank-ui' };
        for (const [flag, key] of [['--assignee', 'assignee'], ['--comment', 'comment'], ['--waits-on', 'waits-on']]) {
          const v = (q(key) ?? '').trim();
          if (v) flags[flag] = v;
        }
        const { applyStatus } = await import('./backlog.mjs');
        const r = applyStatus({ proj: it.proj, hasFlag: k => k in flags, flag: k => flags[k] }, id, { isEditOnly: false, nextArg: to });
        return r.ok ? send(200, JSON.stringify({ id, from: r.cur, status: r.next }), 'application/json') : send(409, r.error);
      }
      case 'POST /api/backlog-edit': { // Card edit: the same code paths as `backlog assign|comment|status --intent|--waits-on`, no bank file writing here
        const it = backlogItemOf(q('p') ?? ''), field = q('field'), value = (q('value') ?? '').trim();
        if (!it || it.done || !isProjectName(it.proj)) return send(404, 'unknown item');
        const id = basename(q('p'), '.md');
        if (!okId(id) || !isOpen(it.proj, id)) return send(404, 'unknown item');
        if (!['assignee', 'intent', 'waits-on', 'comment', 'reason'].includes(field)) return send(400, 'field must be one of assignee|intent|waits-on|comment|reason');
        if (!value) return send(400, 'value must be non-empty');
        const { applyStatus, applyAssign, applyComment } = await import('./backlog.mjs');
        const flagsOf = kv => ({ proj: it.proj, hasFlag: k => k in kv, flag: k => kv[k] ?? '' });
        const r = field === 'assignee' ? applyAssign(it.proj, id, value, { author: 'bank-ui' })
          : field === 'comment' ? applyComment(it.proj, id, value, { fallback: 'bank-ui' })
          : field === 'intent' ? applyStatus(flagsOf({ '--intent': value }), id, { isEditOnly: true, nextArg: '' })
          : field === 'waits-on' ? applyStatus(flagsOf({ '--waits-on': value }), id, { isEditOnly: true, nextArg: '' })
          : applyStatus(flagsOf({ '--comment': value, '--by': 'bank-ui' }), id, { isEditOnly: true, nextArg: '' }); // blocked reason = the CLI blocked comment
        return r.ok ? send(200, JSON.stringify({ id, field }), 'application/json') : send(409, r.error);
      }
      case 'POST /api/restore': return send(...restore(q('id'), q('p')));
      case 'POST /api/purge': return send(...purgeKind(q('kind')));
      case 'POST /api/commit': {
        const r = await snapshotBank();
        if (r.committed) console.log('committed bank snapshot');
        const status = !r.stop ? 200 : (r.code === 0 ? 409 : 500);
        return send(status, JSON.stringify({ committed: r.committed, held: r.held, messages: r.messages.map(m => m.text), code: r.code, stop: r.stop }), 'application/json');
      }
    }
    send(404, 'not found');
  } catch (e) { send(500, e.message); }
});

const url = () => `http://127.0.0.1:${server.address()?.port ?? PORT}`;
const open = u => args.includes('--no-open') || execFile({ darwin: 'open', win32: 'explorer' }[process.platform] || 'xdg-open', [u], () => {});
server.on('error', e => { if (e.code !== 'EADDRINUSE') throw e; console.log(`bank ui: port ${PORT} busy, assuming it is already running: ${url()}`); open(url()); });
server.listen(PORT, '127.0.0.1', () => { console.log(`bank ui: ${url()} (bank ${BANK})`); open(url()); });
