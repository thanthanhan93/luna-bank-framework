#!/usr/bin/env node
// Bank browser: `bank ui [port] [--no-open]` → http://127.0.0.1:4777, opens the browser (already running: just opens it).
// Lists .md under rules/ knowledge/ work/ skills/; delete moves to a trash dir (restorable). Commits only on explicit POST /api/commit (local snapshot via snapshotBank, never pushes). Localhost only. Page: bin/feature/serve.html (re-read per request).
import { createServer } from 'node:http';
import { readFileSync, realpathSync, lstatSync, renameSync, mkdirSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname, sep, basename, relative } from 'node:path';
import { homedir } from 'node:os';
import { BANK as BANK0 } from '../infra/roots.mjs';
import { cfg } from '../infra/config.mjs';
import { gitBank, project } from '../infra/git.mjs';
import { mdsDeep } from '../infra/fs.mjs';
import { items, backlogOf, itemRel, KINDS as ITEM_KINDS } from '../entity/backlog.mjs';
import { parse } from '../infra/frontmatter.mjs';
import { isCuratedText } from '../entity/log.mjs';
import { KINDS } from '../entity/layers.mjs';
import { SWITCHABLE, SUBAGENT_SWITCHABLE, offSet, setOff } from '../entity/context-switch.mjs';
import { readGuards } from '../entity/guard.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import { SKILLS_DIR } from '../entity/skill.mjs';
import { snapshotBank } from './sync.mjs';
import { execFile } from 'node:child_process';

const BANK = realpathSync(BANK0);
// ponytail: one trash for every bank, never purged; upgrade: per-bank dir / purge button if it grows.
const trashDir = () => cfg('paths.trash_dir') || join(homedir(), '.cache', 'bank-ui-trash');
const args = process.argv.slice(2), PORT = +(args.find(a => /^\d+$/.test(a)) ?? 4777);

const git = (...a) => { try { return gitBank(...a); } catch { return ''; } }; // errors -> ''
const walk = d => mdsDeep(d, { soft: true }); // unreadable dir -> [] for that subtree
const move = (a, b) => { mkdirSync(dirname(b), { recursive: true }); try { renameSync(a, b); } catch (e) { if (e.code !== 'EXDEV') throw e; try { copyFileSync(a, b); } catch (x) { rmSync(b, { force: true }); throw x; } rmSync(a); } };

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
  const ents = [...bodyCache.entries()].map(([p, { t }]) => ({ p, t })), refs = new Map();
  for (const f of ents) {
    const slug = basename(f.p, '.md'), pats = [`${f.p.split('/')[1]}/${slug}`, ...(slug.includes('-') ? [slug] : [])];
    refs.set(f.p, ents.filter(o => o.p !== f.p && pats.some(x => o.t.includes(x))).map(o => o.p));
  }
  refsCache.v = version; refsCache.refs = refs;
  return refs;
}

function state() {
  const tracked = new Set(git('ls-files').split('\n')), files = [], seen = new Set();
  for (const k of KINDS) for (const f of walk(join(BANK, k))) {
    const p = join(k, f); let st;
    try { st = lstatSync(join(BANK, p)); if (!st.isFile()) continue; } catch { continue; }
    seen.add(p);
    const t = bodyOf(p, st);
    if (t == null) continue;
    const { fm, body } = parse(t), str = v => [].concat(v ?? '').join(' ');
    const skill = k === SKILLS_DIR; // skills/<scope>/<name>/SKILL.md: group by scope like rules and knowledge, summary is the description
    /** @type {Record<string, any>} */
    const entry = { p, dir: skill ? p.split('/').slice(0, 2).join('/') : dirname(p), t, summary: str(fm?.summary ?? (skill ? fm?.description : '')) || (body.split('\n').find(l => l.trim())?.trim().replace(/^#+\s+/, '') || '').slice(0, 120), created: str(fm?.created), mtime: st.mtime.toISOString().slice(0, 10), lines: t.split('\n').length, tracked: tracked.has(p) };
    if (/^work\/[^/]+\/log\//.test(p)) entry.curated = isCuratedText(t);
    if (fm && 'invalid_at' in fm) entry.dead = true;
    if (backlogOf(p) && ITEM_KINDS.includes(fm?.kind)) entry.kind = fm.kind; // frontmatter only; the id prefix is not read
    if (backlogOf(p)?.done) entry.state = 'done';
    files.push(entry);
  }
  for (const p of bodyCache.keys()) if (!seen.has(p)) { bodyCache.delete(p); version++; } // a deleted file changes refs too
  // refs (referenced-by badges) are the one O(n²) scan (2.5s at 1.4k files): served separately by GET /api/refs so state stays fast. Upgrade: link index at ~1k notes.
  // backlog state from backlog.mjs items() (same MEMORY_BANK; ponytail: its BANK is not realpath'd, so a symlinked MEMORY_BANK still resolves the same files)
  // items(p) derives state/reason/flags/pr per item (one `git worktree list` per distinct checkout)
  for (const p of new Set(files.map(f => backlogOf(f.p)?.proj).filter(Boolean)))
    for (const x of items(p)) { const f = files.find(f => f.p === itemRel(p, x.id)); if (f && f.state !== 'done') Object.assign(f, { state: x.state, reason: x.reason, flags: x.flags, pr: x.pr }); }
  for (const f of files) delete f.t;
  const trash = walk(trashDir()).map(f => { const [id, ...r] = f.split(sep); return { id, p: r.join('/') }; }).filter(x => /^\d+$/.test(x.id) && KINDS.includes(x.p.split('/')[0]));
  const a = git('rev-list', '--count', '@{u}..HEAD').trim(); // '' = no upstream or git error
  return { bank: BANK, kinds: KINDS, files, trash, dirty: git('status', '--porcelain').split('\n').filter(Boolean).length, ahead: a === '' ? null : +a };
}

// rel → real file at BANK/<kind>/…/*.md; symlinks refused (realpath must equal the joined path).
const safe = rel => { try { const f = join(BANK, rel || ''), r = realpathSync(f); return r === f && r.endsWith('.md') && KINDS.some(k => r.startsWith(join(BANK, k) + sep)) && lstatSync(r).isFile() ? r : null; } catch { return null; } };
const taken = f => { try { lstatSync(f); return true; } catch { return false; } }; // unlike existsSync, true for a dangling symlink

// Check card and context card data: sizes come from checkData; the card shows the scope of the server's cwd project, else global.
async function checkState() {
  const { checkData } = await import('./check.mjs'), { bad, warn, sizes, shared } = checkData();
  return { bad, warn, sizes, shared, scope: sizes.find(z => z.scope === project(process.cwd()))?.scope ?? 'global' };
}
// Check card: bars for global + the shown scope only (checkData totals already skip switched-off blocks).
async function checkView() {
  const c = await checkState();
  return { ...c, sizes: c.sizes.filter(z => z.scope === 'global' || z.scope === c.scope) };
}
async function contextState() {
  const { sizes, shared, scope } = await checkState(), z = sizes.find(r => r.scope === scope);
  const chars = { rules: z.rules, works: z.works, index: z.index, skills: z.skills };
  const subagent = { switchable: SUBAGENT_SWITCHABLE, off: SUBAGENT_SWITCHABLE.filter(n => offSet(BANK, 'subagent').has(n)), chars: { rules: chars.rules, skills: chars.skills } }; // the subagent group loads the same rules and skills text
  return { switchable: SWITCHABLE, off: SWITCHABLE.filter(n => offSet(BANK).has(n)), subagent, chars, shared, scope };
}

function restore(id, p) {
  if (!/^\d+$/.test(id || '') || !new RegExp(`^(${KINDS.join('|')})/.+\\.md$`).test(p || '') || p.split('/').includes('..')) return [400, 'bad id or path'];
  const src = join(trashDir(), id, p), dst = join(BANK, p);
  if (!existsSync(src)) return [404, 'not in trash'];
  if (taken(dst)) return [409, `${p} exists again; delete or rename it first`];
  let d = BANK; for (const s of dirname(p).split('/')) { d = join(d, s); try { if (lstatSync(d).isSymbolicLink()) return [400, 'symlinked dir']; } catch { break; } }
  move(src, dst);
  if (!walk(join(trashDir(), id)).length) rmSync(join(trashDir(), id), { recursive: true, force: true });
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
        return send(200, JSON.stringify({ ...state(), curate }), 'application/json');
      }
      case 'GET /api/refs': { const refs = computeRefs(); return send(200, JSON.stringify({ v: refsCache.v, refs: Object.fromEntries(refs) }), 'application/json'); }
      case 'GET /api/file': { const f = safe(q('p')); return f ? send(200, readFileSync(f, 'utf8')) : send(404, 'not found'); }
      case 'GET /api/search': {
        const query = q('q') ?? '', { hasTerms, searchFull } = await import('./search.mjs');
        if (!hasTerms(query)) return send(200, JSON.stringify({ status: '', hits: [] }), 'application/json');
        const { status, hits } = await searchFull(BANK, query, { k: 20, warn: () => {} });
        return send(200, JSON.stringify({ status, hits }), 'application/json');
      }
      case 'DELETE /api/file': {
        const f = safe(q('p')); if (!f) return send(404, 'not found');
        move(f, join(trashDir(), String(Date.now()), relative(BANK, f))); console.log(`deleted ${relative(BANK, f)} → ${trashDir()}`); return send(204);
      }
      case 'GET /api/check': return send(200, JSON.stringify(await checkView()), 'application/json');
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
      case 'POST /api/restore': return send(...restore(q('id'), q('p')));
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
