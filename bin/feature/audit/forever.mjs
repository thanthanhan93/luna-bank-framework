// Forever sources for measures that read durable trees and history.
import { existsSync, readdirSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { ROOT, BANK } from '../../infra/roots.mjs';
import { cfg } from '../../infra/config.mjs';
import { git, worktrees } from '../../infra/git.mjs';
import { mergedPrs } from '../../infra/gh.mjs';
import { dirs, load, mds } from '../../infra/fs.mjs';
import { parseJsonLines } from '../../infra/util.mjs';
import { auditDir, initCacheDir } from '../../entity/cache.mjs';
import { bdir, doneBranch, listDoneIn } from '../../entity/backlog.mjs';
import { knowledgeFiles, notesRoot } from '../../entity/note.mjs';
import { WORK_DIR, AUDIT_DIR } from '../../entity/layers.mjs';
import { judgeDir, ISO_WEEK_RE, readHistory } from '../../entity/audit-history.mjs';
import { logDate, logPlatform } from '../../entity/log.mjs';
import { isStub, stubLogWrites } from '../../entity/stub.mjs';
import { GUARD_FILE, readGuards } from '../../entity/guard.mjs';
import { readLedger } from '../../entity/ledger.mjs';
import { readActions } from '../../entity/action-ledger.mjs';
import { projectList } from '../../entity/project.mjs';
import { readSessionRoles } from '../../entity/role-map.mjs';
import { CURATE_COMMIT_PREFIX } from '../curate/commit.mjs';

const PR_FIELDS = ['number', 'title', 'createdAt', 'mergedAt', 'files'];

/** @param {{ bank: string }} opts */
function bankTree({ bank }) {
  const notes = knowledgeFiles(bank).map(f => ({ rel: `knowledge/${f}`, scope: f.includes('/') ? f.split('/')[0] : 'root', fm: load(join(notesRoot(bank), f))?.fm ?? {} }));
  const logs = [], stubs = [];
  for (const p of dirs(join(bank, WORK_DIR))) for (const d of [join(bank, WORK_DIR, p, 'log'), join(bank, WORK_DIR, p, 'log', 'archive')]) for (const f of mds(d)) {
    let text;
    try { text = readFileSync(join(d, f), 'utf8'); } catch { continue; }
    if (isStub(f)) stubs.push({ date: logDate(f), text, platform: logPlatform(text), writes: stubLogWrites(text) });
    else if (logDate(f) !== '?') logs.push({ file: join(d, f), name: basename(f), date: logDate(f), text, platform: logPlatform(text) });
  }
  const dates = new Map();
  const history = git('log', '--format=%x00%cI', '--name-only', '--no-renames', { cwd: bank, long: true });
  let commitDate = null;
  for (const line of history.split('\n')) {
    if (line.startsWith('\0')) { commitDate = line.slice(1); continue; }
    if (!line || !commitDate) continue;
    const prior = dates.get(line);
    dates.set(line, { firstCommitDate: commitDate, lastCommitDate: prior?.lastCommitDate ?? commitDate });
  }
  /** @template {Record<string, unknown>} T @param {T} entry @param {string} path */
  const dated = (entry, path) => ({ ...entry, ...(dates.get(path) ?? { firstCommitDate: null, lastCommitDate: null }) });
  const curateHistory = git('log', `--grep=^${CURATE_COMMIT_PREFIX}`, '--name-status', '--no-renames', '--format=@%cI', { cwd: bank, long: true });
  const writes = new Map();
  let at = null;
  for (const line of curateHistory.split('\n')) {
    if (line.startsWith('@')) { at = line.slice(1); continue; }
    const match = /^[AM]\t((?:knowledge|rules|skills)\/\S+)$/.exec(line);
    if (match && at) writes.set(match[1], at);
  }
  const items = [...writes].map(([path, date]) => { const exists = existsSync(join(bank, path)); return { path, date, exists, fm: exists ? load(join(bank, path))?.fm ?? {} : {} }; });
  return { notes: notes.map(n => dated(n, n.rel)), logs: logs.map(l => dated(l, relative(bank, l.file))), stubs, guards: readGuards(bank).map(g => dated(g, relative(bank, join(g.dir, GUARD_FILE)))), curateHistory, items };
}

function repo({ repo = ROOT } = {}) {
  const raw = git('ls-tree', '-r', '-l', 'HEAD', 'prompts/pstack/', 'prompts/agents/', { cwd: repo });
  const promptTree = raw.split('\n').filter(l => l.endsWith('.md')).join('\n');
  return {
    root: repo,
    promptTree,
    history: git('log', '--format=%cI%x09%s', { cwd: repo, long: true }),
    adapterHistory: git('log', '--no-merges', '--format=%cI%x09%s', '--', 'adapters/', { cwd: repo, long: true }),
  };
}

/** @param {string} bank */
const prsCachePath = bank => join(auditDir(bank), 'gh-merged-prs.json');

/** @param {{ bank?: string, now?: number, ttl?: number, fetch?: () => unknown[] | null }} [opts] */
export function cachedPrs({ bank, now = Date.now(), ttl = cfg('gh.merged_prs_cache_ttl_ms'), fetch } = {}) {
  const b = /** @type {string} */ (bank);
  const path = prsCachePath(b), tmpPath = `${path}.tmp-${process.pid}`;
  const read = () => { try { const c = JSON.parse(readFileSync(path, 'utf8')); return Array.isArray(c.prs) ? c : null; } catch { return null; } };
  const cached = read();
  if (cached && now - cached.at < ttl) return cached.prs;
  const rows = fetch ? fetch() : mergedPrs(ROOT, PR_FIELDS);
  if (Array.isArray(rows)) {
    try {
      initCacheDir(b);
      mkdirSync(auditDir(b), { recursive: true });
      writeFileSync(tmpPath, JSON.stringify({ at: now, prs: rows }));
      renameSync(tmpPath, path);
    } catch (e) {
      rmSync(tmpPath, { force: true });
      const err = /** @type {Error} */ (e);
      console.error(`bank: cachedPrs: ${err.message}`);
    }
  }
  return (Array.isArray(rows) || !cached) ? rows : cached.prs;
}

function prs({ repo = ROOT, bank = BANK, now = Date.now() } = {}) {
  const rows = cachedPrs({ bank, now, fetch: () => mergedPrs(repo, PR_FIELDS) });
  if (!rows) throw new Error('merged PRs unavailable');
  return rows;
}

/** @param {{ bank: string }} opts */
function judges({ bank }) {
  /** @type {Record<string, Record<string, Array<{ id: string, label: string }>>>} */
  const weeks = {};
  let weekDirs;
  try { weekDirs = readdirSync(join(bank, AUDIT_DIR, 'judge'), { withFileTypes: true }); } catch { return { weeks: {} }; }
  for (const e of weekDirs) {
    if (!e.isDirectory() || !ISO_WEEK_RE.test(e.name)) continue;
    const dir = judgeDir(bank, e.name);
    /** @type {Record<string, Array<{ id: string, label: string }>>} */
    const labels = {};
    for (const f of readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
      const jf = join(dir, f);
      let raw = '';
      try { raw = readFileSync(jf, 'utf8'); } catch (e) { const err = /** @type {Error} */ (e); console.error(`bank: ${jf}: ${err.message}`); continue; }
      labels[f.slice(0, -6)] = parseJsonLines(raw, jf)
        .filter(o => o && typeof o.id === 'string' && typeof o.label === 'string')
        .map(o => ({ id: o.id, label: o.label }));
    }
    if (Object.keys(labels).length) weeks[e.name] = labels;
  }
  return { weeks };
}

/** @param {{ bank: string }} opts */
function decisions({ bank }) {
  try { return readLedger(bank); } catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code === 'ENOENT') return []; throw e; }
}

/** @param {{ bank: string }} opts */
function actionLedger({ bank }) {
  const out = [];
  for (const p of projectList(bank)) {
    for (const r of readActions(/** @type {Parameters<typeof readActions>[0]} */ (/** @type {unknown} */ ({ project: p, bank })))) out.push({ project: p, ...r });
  }
  return out;
}

/** @param {{ bank: string }} opts */
function sessionRoles({ bank }) {
  const roles = new Map();
  for (const r of readHistory(bank)) {
    if (r.kind !== 'session-role' || typeof r.session !== 'string' || typeof r.role !== 'string') continue;
    if (r.role !== 'worker' || !roles.has(r.session)) roles.set(r.session, r.role);
  }
  for (const [sid, role] of readSessionRoles(bank)) {
    if (role !== 'worker' || !roles.has(sid)) roles.set(sid, role);
  }
  return Object.fromEntries(roles);
}

/** @param {{ bank: string }} opts */
function backlogClaims({ bank }) {
  /** @type {Record<string, Record<string, string>>} */
  const claims = {};
  const checkouts = new Set();
  for (const proj of projectList(bank)) {
    /** @type {Record<string, string>} */
    const projClaims = {};
    const done = listDoneIn(bank, proj).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    for (const d of done) {
      const branch = doneBranch(d.text);
      if (branch) projClaims[branch] = d.id;
    }
    const dir = bdir(proj, bank);
    /** @type {string[]} */
    let ents = [];
    try { ents = readdirSync(dir); } catch {}
    const mdSet = new Set(ents.filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)));
    for (const f of ents) {
      if (!f.endsWith('.claim')) continue;
      const id = f.slice(0, -6);
      let raw;
      try { raw = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
      const lines = raw.split(/\r?\n/);
      const branch = lines[0]?.trim() || '';
      const checkout = lines.find(l => l.startsWith('checkout:'))?.slice('checkout:'.length).trim() || '';
      if (checkout) checkouts.add(checkout);
      if (branch && mdSet.has(id)) projClaims[branch] = id;
    }
    if (Object.keys(projClaims).length) claims[proj] = projClaims;
  }
  /** @type {Record<string, string>} */
  const branches = {};
  for (const gitDir of checkouts) {
    for (const wt of worktrees(gitDir) ?? []) {
      if (wt.path && wt.branch) branches[wt.path] = wt.branch;
    }
  }
  return { claims, branches };
}

export const FOREVER = {
  prs,
  'bank-tree': bankTree,
  repo,
  judges,
  decisions,
  'action-ledger': actionLedger,
  'session-roles': sessionRoles,
  'backlog-claims': backlogClaims,
};
