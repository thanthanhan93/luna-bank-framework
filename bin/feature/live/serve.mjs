#!/usr/bin/env node
// Bank browser: `bank ui [port] [--no-open]` → http://127.0.0.1:4777, opens the browser (already running: just opens it).
import { createServer } from 'node:http';
import { gzip, constants as zlibConstants } from 'node:zlib';
import { readFileSync, realpathSync, lstatSync, renameSync, mkdirSync, existsSync, rmSync, copyFileSync, readdirSync, cpSync } from 'node:fs';
import { join, dirname, sep, basename, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { BANK as BANK0, ROOT } from '../../infra/roots.mjs';
import { inRoot } from '../../infra/roots.mjs';
import { cfg, DAY_MS, HOUR_MS } from '../../infra/config.mjs';
import { gitBank, project } from '../../infra/git.mjs';
import { filesDeep } from '../../infra/fs.mjs';
import { items, doneItems, backlogItemOf, doneDateOf, donePr, itemRel, parentOf, commentsOf, commentText, doneFinishedAt, KINDS as ITEM_KINDS, STATUSES as ITEM_STATUSES, okId, isOpen, colorOf, tagsOf } from '../../entity/backlog.mjs';
import { parse } from '../../infra/frontmatter.mjs';
import { KINDS, bankFile } from '../../entity/layers.mjs';
import { SWITCHABLE, SUBAGENT_SWITCHABLE, offSet, setOff } from '../../entity/context-switch.mjs';
import { isProjectName, projectList } from '../../entity/project.mjs';
import { readGuards } from '../../entity/guard.mjs';
import { listQuestions, list as listAllQuestions, answerQuestion, unskip as unskipQuestions } from '../../entity/question.mjs';
import { readSignals } from '../../entity/guard-signal.mjs';
import { SKILLS_DIR } from '../../entity/skill.mjs';
import { auditDir, cacheRoot, curateDir, initCacheDir, readSyncCache, syncKey } from '../../entity/cache.mjs';
import { isLockHeld } from '../../infra/lock.mjs';
import { BG_ENV } from '../../infra/util.mjs';
import { lastSnapshotAt } from '../../entity/audit-history.mjs';
import { lastCurateAt } from '../../entity/run-state.mjs';
import { snapshotBank, secretOf } from '../bank/sync.mjs';
import { workerStates, workerFlags } from '../work/worker-state.mjs';
import { readAllQuota } from '../../source/quota.mjs';
import { readLiveSessionCost } from './live-session-cost.mjs';
import { readLiveTasks } from './live-tasks.mjs';
import { readLiveWorkers } from './live-workers.mjs';
import { readLiveOverview } from './live-overview.mjs';
import { readLiveRules } from './live-rules.mjs';
import { readLiveBank } from './live-bank.mjs';
import { readLiveCurate } from './live-curate.mjs';
import { runMeasures } from '../audit/measure-run.mjs';
import { readCurateCache, serializeCurateCache } from '../audit/curate-cache.mjs';
import { MEASURES, KEPT_MEASURE_IDS } from '../audit/measures.mjs';
import { cachedPrs } from '../audit/forever.mjs';
import { execFile, spawn } from 'node:child_process';

const BANK = realpathSync(BANK0);
const perBankTrash = () => join(cacheRoot(BANK), 'ui-trash');
const trashDir = () => cfg('paths.trash_dir') || perBankTrash();
const args = process.argv.slice(2), PORT = +(args.find(a => /^\d+$/.test(a)) ?? cfg('serve.http_port'));

const repoRoot = () => cfg('paths.repo_root') || ROOT;
/** @type {Record<string, string>} */
const GUIDE_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml', '.ico': 'image/x-icon' };
const GUIDE_BUILD_CMD = 'uvx';
const GUIDE_BUILD_ARGS = ['--with', 'mkdocs-material', '--with', 'mkdocs-static-i18n', 'mkdocs', 'build'];
const GUIDE_BUILD_HINT = 'uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build';
let guideBuilding = false;
const guideStale = () => {
  const site = join(repoRoot(), 'site', 'index.html');
  if (!existsSync(site)) return true;
  const built = lstatSync(site).mtimeMs;
  const docsDir = join(repoRoot(), 'docs', 'guide');
  const srcs = [join(repoRoot(), 'mkdocs.yml'), ...filesDeep(docsDir, { soft: true }).map(f => join(docsDir, f))];
  return srcs.some(f => { try { return lstatSync(f).mtimeMs > built; } catch { return false; } });
};
const guideBuild = () => /** @type {Promise<void>} */ (new Promise((ok, no) => execFile(GUIDE_BUILD_CMD, GUIDE_BUILD_ARGS, { cwd: repoRoot(), timeout: cfg('serve.guide_build_timeout_ms') }, (e, stdout, stderr) => e ? no(Object.assign(e, { stderr })) : ok())));
/**
 * @param {string} root
 * @param {string} relPath
 * @param {(code: number, body?: string | Buffer, type?: string, headers?: Record<string, string>) => unknown} send
 * @param {string} [fallback]
 * @param {string} [urlPrefix] public URL of root, used to redirect a directory request to its trailing-slash form
 */
const serveStatic = (root, relPath, send, fallback = '', urlPrefix = '') => {
  try {
    const resolvedRoot = realpathSync(root);
    let f = realpathSync(join(resolvedRoot, decodeURIComponent(relPath) || fallback));
    if (lstatSync(f).isDirectory()) {
      if (!fallback) return send(404, 'not found');
      f = realpathSync(join(f, fallback));
      if (!inRoot(resolvedRoot, f)) return send(404, 'not found');
      if (relPath && !relPath.endsWith('/')) return send(301, '', 'text/plain; charset=utf-8', { location: `${urlPrefix}${relPath}/` });
    }
    if (!inRoot(resolvedRoot, f) || !lstatSync(f).isFile()) return send(404, 'not found');
    return send(200, readFileSync(f), GUIDE_TYPES[extname(f).toLowerCase()] ?? 'application/octet-stream');
  } catch { return send(404, 'not found'); }
};
/**
 * @param {string} pathname
 * @param {(code: number, body?: string | Buffer, type?: string, headers?: Record<string, string>) => unknown} send
 */
const guide = async (pathname, send) => {
  const root = join(repoRoot(), 'site');
  if (guideBuilding) { /* a rebuild is already writing site/; serve what is there */ }
  else if (!existsSync(join(root, 'index.html'))) {
    try { await guideBuild(); }
    catch { return send(404, `guide site not built (auto-build failed; run: ${GUIDE_BUILD_HINT})`); }
  } else if (guideStale()) {
    guideBuilding = true;
    const p = spawn(GUIDE_BUILD_CMD, GUIDE_BUILD_ARGS, { cwd: repoRoot(), stdio: 'ignore' });
    p.on('error', () => { guideBuilding = false; console.log(`bank ui: guide rebuild could not start (is uvx on PATH? run: ${GUIDE_BUILD_HINT})`); });
    p.on('close', code => { guideBuilding = false; if (code) console.log(`bank ui: guide rebuild failed (exit ${code}); run: ${GUIDE_BUILD_HINT}`); });
    p.unref();
  }
  return serveStatic(root, pathname.replace(/^\/guide\/?/, ''), send, 'index.html', '/guide/');
};
/**
 * @param {string} pathname
 * @param {(code: number, body?: string | Buffer, type?: string, headers?: Record<string, string>) => unknown} send
 */
const overview = (pathname, send) => serveStatic(join(repoRoot(), 'docs', 'overview'), pathname.replace(/^\/overview\/?/, ''), send);
/**
 * @param {string} pathname
 * @param {(code: number, body?: string | Buffer, type?: string, headers?: Record<string, string>) => unknown} send
 */
const ui = (pathname, send) => serveStatic(join(dirname(fileURLToPath(import.meta.url)), '..', 'ui'), pathname.replace(/^\/ui\/?/, ''), send);

/** @param {...string} a */
const git = (...a) => { try { return gitBank(...a); } catch { return ''; } };
/** @param {string} d @param {string} [top] */
const walk = (d, top = '') => filesDeep(d, /** @type {Parameters<typeof filesDeep>[1]} */ (/** @type {unknown} */ ({ soft: true, keep: /** @param {string} f */ f => bankFile(top + f) })));
/** @param {string} a @param {string} b */
const move = (a, b) => {
  mkdirSync(dirname(b), { recursive: true });
  try {
    renameSync(a, b);
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (err.code !== 'EXDEV') throw e;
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
  if (trashDir() === perBankTrash()) initCacheDir(BANK);
  mkdirSync(dstRoot, { recursive: true });
  let entries;
  try { entries = readdirSync(legacy, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^\d+$/.test(ent.name)) continue;
    const dst = join(dstRoot, ent.name);
    if (taken(dst)) continue;
    try { move(join(legacy, ent.name), dst); } catch { }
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
      try { rmSync(join(dir, ent.name), { recursive: true, force: true }); } catch { }
    }
  }
}

const bodyCache = new Map();
let version = 0;
const refsCache = { v: -1, refs: new Map() };
/** @param {string} p @param {import('node:fs').Stats} st */
function bodyOf(p, st) {
  const k = `${st.mtimeMs}:${st.size}`, hit = bodyCache.get(p);
  if (hit && hit.k === k) return hit.t;
  let t; try { t = readFileSync(join(BANK, p), 'utf8'); } catch { return null; }
  version++;
  bodyCache.set(p, { k, t });
  return t;
}
function computeRefs() {
  if (refsCache.v === version) return refsCache.refs;
  const refs = new Map(), owners = new Map();
  for (const p of bodyCache.keys()) {
    const slug = basename(p, '.md'), pats = [`${p.split('/')[1]}/${slug}`, ...(slug.includes('-') ? [slug] : [])];
    refs.set(p, []);
    for (const x of pats) { if (!owners.has(x)) owners.set(x, []); owners.get(x).push(p); }
  }
  for (const [o, { t }] of bodyCache) {
    const hit = new Set();
    for (const tok of t.match(/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*/g) ?? []) {
      const parts = tok.split('/').map(/** @param {string} x */ x => { x = x.replace(/\.+$/, ''); const bare = x.replace(/\.[A-Za-z0-9]+$/, ''); return bare && bare !== x ? [x, bare] : [x]; });
      for (let i = 0; i < parts.length; i++) {
        const cs = [...parts[i], ...(i + 1 < parts.length ? parts[i].flatMap(/** @param {string} a */ a => parts[i + 1].map(/** @param {string} b */ b => `${a}/${b}`)) : [])];
        for (const c of cs) for (const p of owners.get(c) ?? []) if (p !== o) hit.add(p);
      }
    }
    for (const p of hit) refs.get(p).push(o);
  }
  refsCache.v = version; refsCache.refs = refs;
  return refs;
}

/** @param {string[]} [todos] */
function firstBlockedReason(todos = []) {
  for (const t of todos) {
    const m = t.match(/\(blocked:\s*(.+?)\)(?:\s|$)/i) || t.match(/\(blocked:\s*([^)]+)\)/i);
    if (m && m[1].trim()) return m[1].trim();
  }
  return '';
}

const NON_BLOCKED_COMMENT_RE = /^(?:assignee\s+\S+(?:\s+->\s+\S+)?(?::[\s\S]*)?|DEFAULT:[\s\S]*)$/i;

/** @param {{ todos?: string[], status?: string, body?: string }} item */
function resolveBlockedReason(item) {
  const fromTodo = firstBlockedReason(item.todos);
  if (fromTodo) return fromTodo;
  if (item.status !== 'blocked') return '';
  const comments = commentsOf(item.body || '');
  for (let i = comments.length - 1; i >= 0; i--) {
    const txt = commentText(comments[i]);
    if (txt && !NON_BLOCKED_COMMENT_RE.test(txt)) return txt;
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

function stampOf() {
  let h = 0x811c9dc5, n = 0;
  /** @param {string} s */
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
    const { fm, body } = p.endsWith('.md') ? parse(t) : { fm: null, body: (/<title>([^<]*)/i.exec(t)?.[1] ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => /** @type {Record<string, string>} */ ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]) };
    /** @param {unknown} v */
    const str = v => [].concat(/** @type {never[]} */ (v ?? '')).join(' ');
    const skill = k === SKILLS_DIR;
    /** @type {{ p: string, summary?: string, title?: string, created?: string, mtime?: string, lines?: number, tracked: boolean, curated?: boolean, dead?: boolean, kind?: string, key?: string, status?: string, state?: string, doneDate?: string, parent?: string, [k: string]: unknown }} */
    const entry = { p, summary: str(fm?.summary ?? (skill ? fm?.description : '')) || (body.split('\n').find(l => l.trim())?.trim().replace(/^#+\s+/, '') || '').slice(0, 120), created: str(fm?.created), mtime: st.mtime.toISOString().slice(0, 10), lines: t.split('\n').length, tracked: tracked.has(p) };
    if (/^work\/[^/]+\/log\//.test(p)) entry.curated = /^work\/[^/]+\/log\/archive\//.test(p);
    if (fm && 'invalid_at' in fm) entry.dead = true;
    const bl = backlogItemOf(p);
    if (bl && ITEM_KINDS.includes(/** @type {string} */ (fm?.kind))) entry.kind = /** @type {string} */ (/** @type {Record<string, unknown>} */ (fm).kind);
    if (bl && typeof fm?.key === 'string' && fm.key.trim()) entry.key = fm.key.trim();
    if (bl?.done) {
      entry.status = 'done'; entry.state = 'done'; entry.doneDate = entry.mtime;
      entry.parent = parentOf({ body }) || '';
      entry.color = colorOf(fm);
      entry.tags = tagsOf(fm);
      entry.title = body.split(/\r?\n/).find(l => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || '';
      const pr = donePr(body);
      if (pr !== null) entry.pr = pr;
      const doneDate = doneDateOf(p);
      if (doneDate) {
        const fin = doneFinishedAt(doneDate, typeof fm?.touched === 'string' ? fm.touched : '');
        entry.finishedAt = fin.finishedAt;
        entry.finishedDateOnly = fin.dateOnly;
      }
    }
    files.push(entry);
  }
  for (const p of bodyCache.keys()) if (!seen.has(p)) { bodyCache.delete(p); version++; }
  const meta = new Map(files.map(f => [f.p, [f.summary, f.created, f.lines, f.mtime]]));
  for (const f of files) { delete f.summary; delete f.created; delete f.lines; delete f.mtime; }
  return { files, meta };
}

/** @type {Map<string, { at: number, data: Awaited<ReturnType<typeof workerStates>> }>} */
const workerCache = new Map();
/** @type {Set<string>} */
const workerRefreshing = new Set();
/** @param {string} proj @param {unknown[]} projItems */
function refreshWorkerStates(proj, projItems) {
  workerRefreshing.add(proj);
  workerStates(proj, { bank: BANK, items: /** @type {any[]} */ (projItems) })
    .then(data => workerCache.set(proj, { at: Date.now(), data }))
    .catch(() => {
      const prev = workerCache.get(proj);
      workerCache.set(proj, { at: Date.now(), data: prev ? prev.data : null });
    })
    .finally(() => workerRefreshing.delete(proj));
}

/** @param {string} proj @param {unknown[]} projItems */
function cachedWorkerStates(proj, projItems) {
  const ttl = cfg('serve.worker_cache_ttl_ms');
  const hit = workerCache.get(proj);
  if ((!hit || Date.now() - hit.at >= ttl) && !workerRefreshing.has(proj)) refreshWorkerStates(proj, projItems);
  return hit ? hit.data : null;
}

function freshnessSnapshot() {
  const cDir = curateDir(BANK);
  const aDir = auditDir(BANK);
  return {
    snapshot: {
      lastAt: lastSnapshotAt(BANK),
      periodMs: cfg('audit.snapshot_hours') * HOUR_MS,
      running: isLockHeld(aDir),
    },
    curate: {
      lastAt: lastCurateAt(cDir),
      periodMs: cfg('curate.freshness_days') * DAY_MS,
      running: isLockHeld(cDir),
    },
  };
}

function uiStateSnapshot() {
  const { files } = indexFiles();
  const syncCache = /** @type {Record<string, import('../../entity/backlog.mjs').SyncCacheEntry>} */ (readSyncCache(BANK));
  for (const p of new Set(files.map(f => backlogItemOf(f.p)?.proj).filter(/** @type {(x: string | undefined) => x is string} */ (/** @type {unknown} */ (Boolean))))) {
    const projItems = /** @type {Array<{ id: string, status?: string, todos?: string[], [k: string]: unknown }>} */ (items(p));
    const ws = projItems.some(x => x.status === 'running' || x.status === 'review') ? cachedWorkerStates(p, projItems) : null;
    for (const x of projItems) {
      const f = files.find(f => f.p === itemRel(p, x.id));
      if (f && f.state !== 'done') {
        const cached = x.pr != null ? syncCache[syncKey(p, x.id)] : undefined;
        const ci = cached?.prState === 'OPEN' && cached?.ci ? cached.ci : undefined;
        Object.assign(f, { key: x.key || '', title: x.title, status: x.status, assignee: x.assignee, waitsOn: x.waitsOn, drift: x.drift, state: x.state, reason: x.reason, flags: x.flags, pr: x.pr, ...(ci ? { ci } : {}), idle: x.idle, idleTier: x.idleTier, parent: x.parent || '', color: x.color, tags: x.tags, blockedReason: resolveBlockedReason(x), todoDone: x.todoDone, todoTotal: x.todoTotal });
        if (ws && (x.status === 'running' || x.status === 'review')) {
          const summary = ws.get(x.id) ?? { leads: [] };
          f.workers = {
            leads: summary.leads.map(/** @param {any} l */ l => ({
              dispatchId: l.dispatchId,
              cli: l.cli,
              role: l.role,
              state: l.state,
              liveness: l.liveness,
              worktree: l.worktree,
              model: l.model,
              modelShort: l.modelShort,
              startedAt: l.startedAt,
              completedAt: l.completedAt,
              runMs: l.runMs,
              followUps: l.followUps,
              retryOfDispatchId: l.retryOfDispatchId,
              n: l.n,
              m: l.m,
              liveMs: l.liveMs,
              red: l.red,
              rows: l.rows,
              children: l.children,
            })),
            flags: workerFlags(summary, x.status),
          };
        }
      }
    }
    for (const d of doneItems(p, Infinity)) {
      const f = files.find(f => f.p === `work/${p}/backlog/done/${d.id}-${d.date}.md`);
      if (f) f.doneDate = d.date;
    }
  }
  purgeTrash();
  const trash = filesDeep(trashDir(), { soft: true }).map(f => { const [id, ...r] = f.split(sep); return { id, p: r.join('/') }; }).filter(x => /^\d+$/.test(x.id) && KINDS.includes(x.p.split('/')[0]) && bankFile(x.p));
  const a = git('rev-list', '--count', '@{u}..HEAD').trim();
  const { dirty, held } = statusCounts();
  return { bank: BANK, kinds: KINDS, files, trash, trashMaxAgeDays: cfg('trash.max_age_days'), dirty, held, ahead: a === '' ? null : +a, stamp: stampOf(), freshness: freshnessSnapshot() };
}

/** @param {string | null} rel */
const safe = rel => { try { const f = join(BANK, rel || ''), r = realpathSync(f); return r === f && bankFile(relative(BANK, r).split(sep).join('/')) && KINDS.some(k => r.startsWith(join(BANK, k) + sep)) && lstatSync(r).isFile() ? r : null; } catch { return null; } };
/** @param {string} f */
const taken = f => { try { lstatSync(f); return true; } catch { return false; } };

async function checkState(scope = '') {
  const { checkData } = await import('../bank/check.mjs'), { bad, warn, sizes, shared } = checkData(true, scope || project(process.cwd()) || 'global');
  return { bad, warn, sizes, shared, scope: sizes.find(z => z.scope === project(process.cwd()))?.scope ?? 'global' };
}
async function contextState() {
  const { sharedSizes } = await import('../bank/check.mjs'), shared = sharedSizes();
  return { switchable: SWITCHABLE, off: SWITCHABLE.filter(n => offSet(BANK).has(n)), subagent: { switchable: SUBAGENT_SWITCHABLE, off: SUBAGENT_SWITCHABLE.filter(n => offSet(BANK, 'subagent').has(n)) }, shared };
}

/** @param {string | null} id @param {string | null} p @returns {[number, string]} */
function restore(id, p) {
  migrateTrash();
  if (!/^\d+$/.test(id || '') || !new RegExp(`^(${KINDS.join('|')})/.+`).test(p || '') || !bankFile(/** @type {string} */ (p)) || /** @type {string} */ (p).split('/').includes('..')) return [400, 'bad id or path'];
  const src = join(trashDir(), /** @type {string} */ (id), /** @type {string} */ (p)), dst = join(BANK, /** @type {string} */ (p));
  if (!existsSync(src)) return [404, 'not in trash'];
  if (taken(dst)) return [409, `${p} exists again; delete or rename it first`];
  let d = BANK; for (const s of dirname(/** @type {string} */ (p)).split('/')) { d = join(d, s); try { if (lstatSync(d).isSymbolicLink()) return [400, 'symlinked dir']; } catch { break; } }
  move(src, dst);
  if (!filesDeep(join(trashDir(), /** @type {string} */ (id)), { soft: true }).length) rmSync(join(trashDir(), /** @type {string} */ (id)), { recursive: true, force: true });
  return [204, ''];
}

/** @param {string | null} kind @returns {[number, string]} */
function purgeKind(kind) {
  if (!KINDS.includes(/** @type {string} */ (kind))) return [400, 'bad kind'];
  migrateTrash();
  const dir = trashDir();
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return [204, '']; }
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^\d+$/.test(ent.name)) continue;
    const entryDir = join(dir, ent.name);
    const kindDir = join(entryDir, /** @type {string} */ (kind));
    if (taken(kindDir)) {
      try { rmSync(kindDir, { recursive: true, force: true }); } catch {}
    }
    if (!filesDeep(entryDir, { soft: true }).length) {
      try { rmSync(entryDir, { recursive: true, force: true }); } catch {}
    }
  }
  return [204, ''];
}

const GZIP_MIN_BYTES = 1024;
/** @param {string} type */
const isCompressible = type => {
  const mime = type.split(';', 1)[0].trim().toLowerCase();
  return mime.startsWith('text/') || mime === 'application/json' || mime === 'application/javascript' || mime === 'image/svg+xml';
};

const server = createServer(async (req, res) => {
  const u = new URL(/** @type {string} */ (req.url), 'http://x');
  /** @param {string} k */
  const q = k => u.searchParams.get(k);
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''));
  /** @param {number} code @param {string | Buffer} [body] @param {string} [type] @param {Record<string, string>} [headers] */
  const send = (code, body = '', type = 'text/plain; charset=utf-8', headers = {}) => {
    const compressible = isCompressible(type);
    const baseHeaders = {
      'content-type': type,
      'x-frame-options': 'DENY',
      ...(compressible ? { vary: 'accept-encoding' } : {}),
      ...headers,
    };
    if (compressible && acceptsGzip && Buffer.byteLength(body) >= GZIP_MIN_BYTES) {
      gzip(body, { level: zlibConstants.Z_BEST_SPEED }, (err, compressed) => {
        if (err) {
          res.writeHead(code, baseHeaders);
          res.end(body);
          return;
        }
        res.writeHead(code, { ...baseHeaders, 'content-encoding': 'gzip' });
        res.end(compressed);
      });
      return;
    }
    res.writeHead(code, baseHeaders);
    res.end(body);
  };
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(/** @type {string} */ (req.headers.host))) return send(403, 'bad host');
  if (req.method !== 'GET' && req.headers['x-bank'] !== '1') return send(403, 'missing x-bank header');
  if (req.method === 'GET' && (u.pathname === '/guide' || u.pathname.startsWith('/guide/'))) return guide(u.pathname, send);
  if (req.method === 'GET' && (u.pathname === '/overview' || u.pathname.startsWith('/overview/'))) return overview(u.pathname, send);
  if (req.method === 'GET' && (u.pathname === '/ui' || u.pathname.startsWith('/ui/'))) return ui(u.pathname, send);
  try {
    switch (`${req.method} ${u.pathname}`) {
      case 'GET /': return send(200, readFileSync(new URL('../ui/index.html', import.meta.url)), 'text/html; charset=utf-8');
      case 'GET /entity/period.mjs':
      case 'GET /entity/test-kind.mjs':
      case 'GET /entity/audit-combine.mjs': return send(200, readFileSync(new URL(`../..${u.pathname}`, import.meta.url)), 'text/javascript; charset=utf-8');
      case 'GET /api/state': {
        let curate = '';
        try { curate = (await import('../session/context.mjs')).curateNoticeLine(project(process.cwd())); } catch { }
        const snapshot = uiStateSnapshot();
        /** @type {string[]} */
        const dirs = [];
        const indexes = new Map();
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
      case 'GET /api/quota': return send(200, JSON.stringify(await readAllQuota()), 'application/json');
      case 'GET /api/live-cost': {
        const rawWin = q('win');
        const win = rawWin === '7d' || rawWin === '2w' || rawWin === '1m' ? rawWin : 'today';
        const data = await readLiveSessionCost({ bank: BANK, win });
        return send(200, JSON.stringify(data), 'application/json');
      }
      case 'GET /api/live-tasks': {
        const win = q('win') === '7d' ? '7d' : 'today';
        return send(200, JSON.stringify(readLiveTasks({ bank: BANK, win })), 'application/json');
      }
      case 'GET /api/live-workers': {
        const rawWin = q('win');
        const win = rawWin === '7d' || rawWin === '2w' || rawWin === '1m' ? rawWin : 'today';
        return send(200, JSON.stringify(readLiveWorkers({ bank: BANK, win })), 'application/json');
      }
      case 'GET /api/live-overview': {
        const rawWin = q('win');
        const win = rawWin === '7d' || rawWin === '2w' || rawWin === '1m' ? rawWin : 'today';
        return send(200, JSON.stringify(await readLiveOverview({ bank: BANK, win })), 'application/json');
      }
      case 'GET /api/live-rules': {
        const rawWin = q('win');
        const win = rawWin === '7d' || rawWin === '2w' || rawWin === '1m' ? rawWin : 'today';
        return send(200, JSON.stringify(readLiveRules({ bank: BANK, win })), 'application/json');
      }
      case 'GET /api/live-bank': {
        const rawWin = q('win');
        const win = rawWin === '7d' || rawWin === '2w' || rawWin === '1m' ? rawWin : 'today';
        return send(200, JSON.stringify(readLiveBank({ bank: BANK, win })), 'application/json');
      }
      case 'GET /api/live-curate': {
        const rawWin = q('win');
        const win = rawWin === '7d' || rawWin === '2w' || rawWin === '1m' ? rawWin : 'today';
        return send(200, JSON.stringify(readLiveCurate({ bank: BANK, win })), 'application/json');
      }
      case 'GET /api/audit-measure': {
        const id = q('id') ?? '';
        if (!MEASURES.some(m => m.name === id)) return send(400, 'unknown measure');
        const { results } = await runMeasures({ bank: BANK, ids: [id] });
        return send(200, JSON.stringify({ results }), 'application/json');
      }
      case 'GET /api/audit-measures': {
        const { results } = await runMeasures({ bank: BANK, ids: KEPT_MEASURE_IDS });
        const rawPrs = cachedPrs({ bank: BANK, ttl: Infinity, fetch: () => null });
        const prs = Array.isArray(rawPrs)
          ? rawPrs.flatMap(/** @param {any} p */ p => {
              const paths = Array.isArray(p?.files) ? p.files.map(/** @param {any} f */ f => (typeof f === 'string' ? f : f?.path || '')) : [];
              const title = String(p?.title || '');
              const isGuard = paths.some(/** @param {string} x */ x => x.startsWith('guards/')) || /guards|guard\)|git-guard|tool cap/.test(title);
              const isPrompt = paths.some(/** @param {string} x */ x => x.startsWith('prompts/'));
              const kind = isGuard ? 'guard' : isPrompt ? 'prompt' : null;
              return kind && p?.mergedAt ? [{ number: p.number, title, mergedAt: p.mergedAt, kind }] : [];
            })
          : [];
        return send(200, JSON.stringify({ results, prs }), 'application/json');
      }
      case 'GET /api/audit-curate': {
        return send(200, JSON.stringify(serializeCurateCache(readCurateCache(BANK))), 'application/json');
      }
      case 'GET /api/questions': {
        const rows = projectList(BANK).flatMap(p => listQuestions(p, { bank: BANK })).map(row => {
          const opt = row.opts.find(o => o.key === row.rec);
          return { ...row, rec: opt ? `${row.rec}. ${opt.text}` : row.rec, recLetter: row.rec };
        });
        return send(200, JSON.stringify({ rows }), 'application/json');
      }
      case 'GET /api/questions/done': {
        const rows = projectList(BANK).flatMap(p => [...listAllQuestions(p, { bank: BANK, status: 'settled' }), ...listAllQuestions(p, { bank: BANK, status: 'skipped' })]);
        return send(200, JSON.stringify({ rows }), 'application/json');
      }
      case 'POST /api/questions/answer': {
        const proj = q('proj') ?? '', n = Number(q('n')), ans = q('answer') ?? '';
        if (!isProjectName(proj) || !projectList(BANK).includes(proj)) return send(404, 'unknown project');
        if (!Number.isInteger(n) || n < 1 || !ans.trim()) return send(400, 'n and answer required');
        const r = answerQuestion(proj, n, ans, { source: 'ui', send: true, by: 'user', bank: BANK });
        return r.ok === false ? send(409, r.error) : send(200, JSON.stringify(r), 'application/json');
      }
      case 'POST /api/questions/unskip': {
        const proj = q('proj') ?? '', item = q('item') ?? '';
        if (!isProjectName(proj) || !projectList(BANK).includes(proj)) return send(404, 'unknown project');
        const r = unskipQuestions(proj, item, { bank: BANK });
        return r.ok === false ? send(409, r.error) : send(200, JSON.stringify(r), 'application/json');
      }
      case 'GET /api/refs': { const refs = computeRefs(); return send(200, JSON.stringify({ v: refsCache.v, refs: Object.fromEntries(refs) }), 'application/json'); }
      case 'GET /api/tab': {
        const k = q('k') ?? '';
        if (k && !KINDS.includes(k) && k !== 'kanban') return send(400, 'bad tab');
        const { meta } = indexFiles();
        /** @type {Record<string, unknown[]>} */
        const out = {};
        for (const [p, m] of meta) if (!k || (k === 'kanban' ? p.includes('/backlog/') : p.startsWith(k + '/'))) out[p] = m;
        return send(200, JSON.stringify(out), 'application/json');
      }
      case 'GET /api/stamp': return send(200, JSON.stringify({ stamp: stampOf() }), 'application/json');
      case 'GET /api/file': { const f = safe(q('p')); return f ? send(200, readFileSync(f, 'utf8')) : send(404, 'not found'); }
      case 'GET /api/open': { const f = safe(q('p')); return f && f.endsWith('.html') ? (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': 'sandbox allow-scripts', 'x-frame-options': 'DENY' }), res.end(readFileSync(f))) : send(404, 'not found'); }
      case 'GET /api/search': {
        const query = q('q') ?? '', { hasTerms, searchFull } = await import('../bank/search.mjs');
        if (!hasTerms(query)) return send(200, JSON.stringify({ status: '', hits: [] }), 'application/json');
        const { status, hits } = await searchFull(BANK, query, { k: 20, warn: () => {} });
        return send(200, JSON.stringify({ status, hits }), 'application/json');
      }
      case 'DELETE /api/file': {
        const f = safe(q('p')); if (!f) return send(404, 'not found');
        if (/^work\/[^/]+\/log\/[^/]+\.md$/.test(relative(BANK, f).split(sep).join('/'))) return send(403, 'a log or stub leaves log/ only through curate');
        migrateTrash();
        if (trashDir() === perBankTrash()) initCacheDir(BANK);
        move(f, join(trashDir(), String(Date.now()), relative(BANK, f))); console.log(`deleted ${relative(BANK, f)} → ${trashDir()}`); return send(204);
      }
      case 'GET /api/check': {
        const s = q('scope') || '';
        return send(200, JSON.stringify(await checkState(s === 'global' || projectList(BANK).includes(s) ? s : '')), 'application/json');
      }
      case 'GET /api/context': return send(200, JSON.stringify(await contextState()), 'application/json');
      case 'POST /api/context': {
        const n = q('name'), group = q('group') ?? 'main';
        if (!['main', 'subagent'].includes(group) || !(group === 'subagent' ? SUBAGENT_SWITCHABLE : SWITCHABLE).includes(/** @type {string} */ (n)) || !['on', 'off'].includes(/** @type {string} */ (q('set')))) return send(400, 'bad name or set');
        setOff(BANK, [/** @type {string} */ (n)], q('set') === 'off', group);
        return send(200, JSON.stringify(await contextState()), 'application/json');
      }
      case 'GET /api/guards': {
        const { rowsOf } = await import('../guard/guard-list.mjs'), guards = readGuards(BANK);
        let recs = /** @type {ReturnType<typeof readSignals>} */ ([]);
        try { recs = readSignals(BANK); } catch {}
        const by = new Map(guards.map(g => [`${g.scope}/${g.id}`, g]));
        return send(200, JSON.stringify(rowsOf(guards, recs).map(r => { const g = /** @type {(typeof guards)[number]} */ (by.get(`${r.scope}/${r.id}`)); return { ...r, fm: g.fm ?? {}, event: [g.fm?.event ?? []].flat().map(String), body: g.body }; })), 'application/json');
      }
      case 'GET /api/adapters': {
        const { adapterStatus } = await import('./adapter-status.mjs');
        return send(200, JSON.stringify(adapterStatus(BANK)), 'application/json');
      }
      case 'GET /api/hook-latency': {
        const { hookLatencyLive } = await import('./hook-latency-live.mjs');
        return send(200, JSON.stringify(hookLatencyLive({ bank: BANK, win: q('win') ?? 'today' })), 'application/json');
      }
      case 'GET /api/error-kinds': {
        const { liveErrorKinds } = await import('./live-error-kinds.mjs');
        return send(200, JSON.stringify(liveErrorKinds({ bank: BANK, win: q('win') ?? 'today' })), 'application/json');
      }
      case 'GET /api/orca-errors': {
        const { default: collector } = await import('../audit/collect/orca-dispatch-error.mjs');
        const rows = (await collector.collect({ bank: BANK })).sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
        /** @type {Record<string, number>} */
        const byClass = {};
        for (const r of rows) byClass[r.class] = (byClass[r.class] ?? 0) + 1;
        return send(200, JSON.stringify({ rows, byClass, total: rows.length }), 'application/json');
      }
      case 'POST /api/backlog-status': {
        const it = backlogItemOf(q('p') ?? ''), to = q('status');
        if (!it || it.done || !isProjectName(it.proj)) return send(404, 'unknown item');
        if (!ITEM_STATUSES.includes(/** @type {string} */ (to)) || to === 'done') return send(400, `status must be one of ${ITEM_STATUSES.filter(s => s !== 'done').join('|')} (done: use backlog done)`);
        const pStr = /** @type {string} */ (q('p'));
        const id = basename(pStr, '.md');
        const comment = (q('comment') ?? '').replace(/[\r\n]+/g, ' ').trim();
        /** @type {Record<string, string>} */
        const flags = to === 'blocked' ? { '--comment': comment || 'moved to blocked in bank ui', '--by': 'bank ui' } : { '--by': 'bank ui' };
        if (!okId(id) || !isOpen(it.proj, id)) return send(404, 'unknown item');
        const { applyStatus } = await import('../work/backlog.mjs');
        if (to === 'todo' && !String(parse(readFileSync(join(BANK, pStr), 'utf8'))?.fm?.['waits-on'] ?? '').trim()) flags['--waits-on'] = 'owner moved it to todo in bank ui';
        const r = applyStatus({ proj: it.proj, hasFlag: k => k in flags, flag: k => flags[k] }, id, { isEditOnly: false, nextArg: /** @type {string} */ (to) });
        return r.ok ? send(200, JSON.stringify({ id, from: r.cur, status: r.next }), 'application/json') : send(409, r.error);
      }
      case 'POST /api/backlog-tag': {
        const pStr = q('p') ?? '', it = backlogItemOf(pStr), action = q('action'), tag = q('tag') ?? '';
        if (!it || !isProjectName(it.proj) || !existsSync(join(BANK, pStr))) return send(404, 'unknown item');
        const { applyTag, isTagSlug } = await import('../work/backlog.mjs');
        if (action !== 'add' && action !== 'rm') return send(400, 'action must be add|rm');
        if (!isTagSlug(tag)) return send(400, 'tag must be a lowercase slug (a-z, 0-9, single hyphens)');
        const doneDate = doneDateOf(pStr), stem = basename(pStr, '.md'), id = doneDate ? stem.slice(0, -(doneDate.length + 1)) : stem;
        const key = it.done ? String(parse(readFileSync(join(BANK, pStr), 'utf8'))?.fm?.key ?? '').trim() : '';
        if (!okId(id)) return send(404, 'unknown item');
        const r = applyTag(it.proj, key || id, action, tag);
        return r.ok ? send(200, JSON.stringify({ id, tag, action, message: r.message }), 'application/json') : send(409, r.error);
      }
      case 'POST /api/restore': return send(...restore(q('id'), q('p')));
      case 'POST /api/purge': return send(...purgeKind(q('kind')));
      case 'POST /api/run-bg': {
        const kind = q('kind') ?? '';
        if (kind !== 'snapshot' && kind !== 'curate') return send(400, 'bad kind');
        /** @type {NodeJS.ProcessEnv} */
        const runEnv = { ...process.env, MEMORY_BANK: BANK };
        delete runEnv[BG_ENV];
        delete runEnv.ORCA_TERMINAL_HANDLE;
        delete runEnv.ORCA_AGENT_LAUNCH;
        delete runEnv.CLAUDE_CODE_SESSION_ID;
        if (kind === 'snapshot') {
          if (isLockHeld(auditDir(BANK))) return send(409, JSON.stringify({ ok: false, kind, started: false, skipped: true, reason: 'locked', message: 'another snapshot holds the lock' }), 'application/json');
          const lastAt = lastSnapshotAt(BANK);
          if (lastAt !== null && Date.now() - lastAt < cfg('audit.snapshot_hours') * HOUR_MS) {
            return send(409, JSON.stringify({ ok: false, kind, started: false, skipped: true, reason: 'not-due', message: 'audit snapshot is not due' }), 'application/json');
          }
          const c = spawn(process.execPath, [join(repoRoot(), 'bin', 'bank.mjs'), 'audit', 'snapshot', '--due'], {
            detached: true,
            stdio: 'ignore',
            env: runEnv,
          });
          c.on('error', () => {});
          c.unref();
          return send(202, JSON.stringify({ ok: true, kind, started: true }), 'application/json');
        }
        try {
          await /** @type {Promise<void>} */ (new Promise((ok, no) => execFile(process.execPath, [join(repoRoot(), 'bin', 'bank.mjs'), 'curate-bg'], { env: runEnv, timeout: cfg('curate.start_wait_ms') }, (e, _stdout, stderr) => e ? no(Object.assign(e, { stderr })) : ok())));
          return send(202, JSON.stringify({ ok: true, kind, started: true }), 'application/json');
        } catch (e) {
          const err = /** @type {Error & { stderr?: string }} */ (e);
          const m = String(err.stderr || '').match(/^bank: curate-bg: ([^:\r\n]+):\s*(.+)$/m);
          if (m) return send(409, JSON.stringify({ ok: false, kind, started: false, skipped: true, reason: m[1].trim(), message: m[2].trim() }), 'application/json');
          return send(500, JSON.stringify({ ok: false, kind, started: false, message: String(err.stderr || err.message).trim().slice(0, 300) }), 'application/json');
        }
      }
      case 'POST /api/commit': {
        const r = await snapshotBank();
        if (r.committed) console.log('committed bank snapshot');
        const status = !r.stop ? 200 : (r.code === 0 ? 409 : 500);
        return send(status, JSON.stringify({ committed: r.committed, held: r.held, messages: r.messages.map(m => m.text), code: r.code, stop: r.stop }), 'application/json');
      }
    }
    send(404, 'not found');
  } catch (e) { send(500, /** @type {Error} */ (e).message); }
});

const url = () => `http://127.0.0.1:${/** @type {import('node:net').AddressInfo | null} */ (server.address())?.port ?? PORT}`;
/** @param {string} u */
const open = u => args.includes('--no-open') || execFile(/** @type {Record<string, string>} */ ({ darwin: 'open', win32: 'explorer' })[process.platform] || 'xdg-open', [u], () => {});
server.on('error', e => { if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'EADDRINUSE') throw e; console.log(`bank ui: port ${PORT} busy, assuming it is already running: ${url()}`); open(url()); });
server.listen(PORT, '127.0.0.1', () => { console.log(`bank ui: ${url()} (bank ${BANK})`); open(url()); });
