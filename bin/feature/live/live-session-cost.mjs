// Live per-session token and USD cost reader across claude, opencode and agy. Used by: bin/feature/live/serve.mjs, bin/feature/live/live-session-cost.test.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cfg, DAY_MS } from '../../infra/config.mjs';
import { dirs, isDir, underTmp } from '../../infra/fs.mjs';
import { branch, project, resolveDir } from '../../infra/git.mjs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { BANK } from '../../infra/roots.mjs';
import { hourBuckets } from '../../infra/time.mjs';
import { readActions } from '../../entity/action-ledger.mjs';
import { claimedBy, itemForName, worktreeBranch } from '../../entity/backlog.mjs';
import {
  readDispatcherRole,
  readDispatcherSession,
  readRoleEntry,
  readSessionHandle,
  readSessionRoles,
  roleMode,
  rolesDir,
  sessionHandleDir,
} from '../../entity/role-map.mjs';
import { agyDir as defaultAgyDir } from '../../infra/roots.mjs';
import { sessionUsage as agySessionUsage } from '../../source/agy-usage.mjs';
import { claudeProjectsDir, recentTranscripts } from '../../source/claude.mjs';
import { sessionUsage as opencodeSessionUsage } from '../../source/opencode-usage.mjs';
import { join9, loadRows } from '../../source/router.mjs';
import { agentFiles } from '../../source/session-analysis.mjs';
import { readCallsIncremental } from '../../source/claude-calls.mjs';

/** @typedef {'claude' | 'opencode' | 'agy'} LiveCli */
/** @typedef {'today' | '7d' | '2w' | '1m'} LiveCostWindow */
/**
 * @typedef {{
 *   in: number,
 *   out: number,
 *   cacheRead: number,
 *   cacheWrite: number,
 *   total: number,
 * }} LiveTokens
 */
/**
 * @typedef {{
 *   session: string,
 *   cli: LiveCli,
 *   role: string,
 *   item: string,
 *   model: string,
 *   tokens: LiveTokens,
 *   usd: number | null,
 *   buckets: Array<[number, number, number]>,
 *   startedMs: number,
 *   updatedMs: number,
 *   running: boolean,
 *   parent?: string,
 * }} LiveSessionCostRow
 */
/**
 * One Claude transcript file's in-window calls: the session's MAIN file, or one subagent
 * file (`parent` = the session that spawned it).
 * @typedef {{
 *   session: string,
 *   parent: string,
 *   role: string,
 *   cwd: string,
 *   calls: ReturnType<typeof readCallsIncremental>,
 *   metaModels: string[],
 *   startedMs: number,
 *   updatedMs: number,
 * }} ClaudeCostUnit
 */

const UNASSIGNED = 'unassigned';
const IGNORED_BRANCHES = new Set(['main', 'master', 'HEAD']);

/** @param {number} i @param {number} o @param {number} cr @param {number} cw @returns {LiveTokens} */
const mkTokens = (i = 0, o = 0, cr = 0, cw = 0) => ({
  in: i,
  out: o,
  cacheRead: cr,
  cacheWrite: cw,
  total: i + o + cr + cw,
});

const BRANCH_REUSE_MS = 30_000;

/** @type {Map<string, string>} */
const projectByDir = new Map();
/** @type {Map<string, { branch: string, at: number }>} */
const branchByDir = new Map();
/** @type {Map<string, { dir: string, at: number }>} */
const resolvedByCwd = new Map();

/**
 * A missing cwd costs one git probe per ancestor, so the ancestor found is reused for
 * BRANCH_REUSE_MS while it still exists.
 * @param {string} cwd
 */
const resolveDirOf = (cwd) => {
  if (typeof cwd === 'string' && cwd && isDir(cwd)) return cwd;
  const hit = resolvedByCwd.get(cwd);
  if (hit && Date.now() - hit.at < BRANCH_REUSE_MS && (!hit.dir || isDir(hit.dir))) return hit.dir;
  const dir = resolveDir(cwd);
  resolvedByCwd.set(cwd, { dir, at: Date.now() });
  return dir;
};

// A directory's repository is fixed while it exists, and callers pass only a directory resolveDir just found present, so the answer lives for the process.
/** @param {string} dir */
const projectOf = (dir) => {
  let proj = projectByDir.get(dir);
  if (proj === undefined) { proj = project(dir); projectByDir.set(dir, proj); }
  return proj;
};

// A checkout can switch branch at any moment, so the answer is reused for BRANCH_REUSE_MS at most.
/** @param {string} dir */
const branchOf = (dir) => {
  const hit = branchByDir.get(dir);
  if (hit && Date.now() - hit.at < BRANCH_REUSE_MS) return hit.branch;
  const br = branch(dir);
  branchByDir.set(dir, { branch: br, at: Date.now() });
  return br;
};

/** @type {Map<string, { skip: boolean, at: number }>} */
const tmpByDir = new Map();

/**
 * Whether a directory sits under the temp root follows its real path, so the answer is
 * reused for BRANCH_REUSE_MS at most.
 * @param {string} bank
 */
const tmpSkipper = (bank) => {
  const bankUnderTmp = underTmp(bank);
  return (/** @type {string} */ cwd) => {
    if (bankUnderTmp) return false;
    const hit = tmpByDir.get(cwd);
    if (hit && Date.now() - hit.at < BRANCH_REUSE_MS) return hit.skip;
    const skip = underTmp(cwd);
    tmpByDir.set(cwd, { skip, at: Date.now() });
    return skip;
  };
};

/** @param {(string | undefined)[]} names */
const topModel = (names) => {
  const counts = new Map();
  for (const n of names) if (n) counts.set(n, (counts.get(n) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

/** @param {string} file */
function readMeta(file) {
  try {
    return JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

const WIN_DAYS = /** @type {Record<LiveCostWindow, number>} */ ({ today: 1, '7d': 7, '2w': 14, '1m': 30 });

/**
 * Compute local window start timestamp in ms.
 *
 * @param {LiveCostWindow} win
 * @param {number} now
 * @returns {number}
 */
export function windowSinceMs(win, now = Date.now()) {
  const days = WIN_DAYS[win] ?? 1;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime() - (days - 1) * DAY_MS;
}

/**
 * @param {string} bank
 * @returns {Map<string, string>}
 */
function buildRoleMap(bank) {
  /** @type {Map<string, string>} */
  const map = new Map();
  const add = (/** @type {string} */ sid, /** @type {string} */ role) => {
    if (!sid || !role || !roleMode(role) || map.has(sid)) return;
    map.set(sid, role);
  };

  for (const [sid, role] of readSessionRoles(bank)) add(sid, role);

  /** @type {{ sid: string, handle: string }[]} */
  const links = [];
  const hDir = sessionHandleDir(bank);
  /** @type {string[]} */
  let files = [];
  try { files = readdirSync(hDir).filter((f) => f.endsWith('.json')); } catch { files = []; }
  for (const f of files) {
    const sid = basename(f, '.json');
    const handle = readSessionHandle(sid, bank);
    if (handle) links.push({ sid, handle });
  }
  const handleToSid = new Map(links.map((l) => [l.handle, l.sid]));
  for (const { sid, handle } of links) {
    const entry = readRoleEntry(handle, bank);
    if (entry) add(sid, entry.role);
  }

  /** @type {string[]} */
  let projects = [];
  try { projects = readdirSync(rolesDir(bank), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch {}
  for (const proj of projects) {
    const disp = readDispatcherSession(proj, bank);
    if (disp?.sessionId) { add(disp.sessionId, 'dispatcher'); continue; }
    const addr = disp?.address || readDispatcherRole(proj, bank);
    if (addr) add(handleToSid.get(addr) || addr, 'dispatcher');
  }
  return map;
}

/**
 * Role each dispatched child session was first dispatched as, from the action ledger.
 * A Claude subagent dispatch row names its child in `meta.child_session`; an Orca dispatch row
 * does not, so the worker session is joined to it through its `unit:done`/`review` rows'
 * `meta.dispatch_id`. Only registered roles count; the earliest dispatch wins.
 *
 * @param {string} bank
 * @param {number} now
 * @returns {Map<string, string>}
 */
function readDispatchRoles(bank, now) {
  /** @type {Map<string, { ms: number, role: string }>} */
  const byDispatchId = new Map();
  /** @type {Map<string, { ms: number, role: string }>} */
  const byChild = new Map();
  /** @type {Array<[string, string]>} */
  const links = [];
  const keepEarliest = (/** @type {Map<string, { ms: number, role: string }>} */ map, /** @type {string} */ key, /** @type {{ ms: number, role: string }} */ hit) => {
    const prev = map.get(key);
    if (!prev || hit.ms < prev.ms) map.set(key, hit);
  };
  for (const proj of dirs(join(bank, 'work'))) {
    for (const row of readActions({ project: proj, since: '62d', bank, now: new Date(now) })) {
      const child = typeof row.meta?.child_session === 'string' ? row.meta.child_session : '';
      const dispatchId = typeof row.meta?.dispatch_id === 'string' ? row.meta.dispatch_id : '';
      if (row.action !== 'dispatch') {
        if (child && dispatchId) links.push([child, dispatchId]);
        continue;
      }
      if (!roleMode(row.role)) continue;
      const hit = { ms: Date.parse(row.t), role: row.role };
      if (child) keepEarliest(byChild, child, hit);
      if (dispatchId) keepEarliest(byDispatchId, dispatchId, hit);
    }
  }
  for (const [child, dispatchId] of links) {
    const hit = byDispatchId.get(dispatchId);
    if (hit) keepEarliest(byChild, child, hit);
  }
  return new Map([...byChild].map(([child, { role }]) => [child, role]));
}

/**
 * @param {string} sid
 * @param {Map<string, string>} roleMap
 * @param {Map<string, string>} dispatchRoles
 * @returns {string}
 */
function resolveRole(sid, roleMap, dispatchRoles) {
  return dispatchRoles.get(sid) || roleMap.get(sid) || roleMap.get(`structworker_${sid}`) || 'user';
}

/**
 * @param {string} agentId
 * @param {{ agentType?: unknown } | null} meta
 * @param {Map<string, string>} dispatchRoles
 * @param {string} parentRole
 * @returns {string}
 */
function subagentRole(agentId, meta, dispatchRoles, parentRole) {
  const fromLedger = dispatchRoles.get(agentId);
  if (fromLedger) return fromLedger;
  const agentType = String(meta?.agentType ?? '').split(':').pop() ?? '';
  return roleMode(agentType) ? agentType : parentRole;
}

/**
 * @param {string} cwd
 * @param {string} bank
 * @param {Map<string, string>} cache
 * @returns {string}
 */
function resolveItem(cwd, bank, cache) {
  if (!cwd) return UNASSIGNED;
  if (cache.has(cwd)) return cache.get(cwd) || UNASSIGNED;
  const item = resolveItemUncached(cwd, bank);
  cache.set(cwd, item);
  return item;
}

/**
 * @param {string} cwd
 * @param {string} bank
 * @returns {string}
 */
function resolveItemUncached(cwd, bank) {
  let item = '';
  const dir = resolveDirOf(cwd);
  const wtName = worktreeBranch(cwd);
  const liveDir = dir && worktreeBranch(dir) === wtName ? dir : '';
  let proj = '';
  let br = '';
  if (liveDir) {
    proj = projectOf(liveDir);
    br = branchOf(liveDir);
    if (proj && br && br !== 'HEAD') item = claimedBy(proj, br, bank);
  }
  if (!item && wtName) {
    const prefix = cwd.slice(0, cwd.indexOf('/.worktrees/'));
    const baseDir = proj ? '' : resolveDirOf(prefix);
    const wtProj = proj || (baseDir && projectOf(baseDir)) || basename(prefix);
    if (wtProj) item = itemForName(wtProj, wtName, bank);
  }
  if (!item && liveDir && proj && br && !IGNORED_BRANCHES.has(br)) {
    item = itemForName(proj, br, bank);
  }
  return item || UNASSIGNED;
}

/**
 * Create a stateful incremental reader for live session costs.
 *
 * @returns {{
 *   read: (opts?: {
 *     bank?: string,
 *     win?: LiveCostWindow,
 *     now?: number,
 *     claudeRoot?: string,
 *     routerDb?: string,
 *     opencodeDb?: string,
 *     agyDir?: string,
 *     runningWindowMs?: number,
 *   }) => Promise<{ rows: LiveSessionCostRow[], missing: string[], win: LiveCostWindow, now: number, runningWindowMs: number }>,
 * }}
 */
export function createLiveCostReader() {
  /** @type {Map<string, import('../../source/claude-calls.mjs').FileCallCache>} */
  const claudeFileCache = new Map();
  /** @type {Map<string, { updatedMs: number, row: Omit<LiveSessionCostRow, 'running' | 'role' | 'item'> }>} */
  const sessionRowCache = new Map();

  return {
    async read({
      bank = BANK,
      win = 'today',
      now = Date.now(),
      claudeRoot = claudeProjectsDir(),
      routerDb,
      opencodeDb = opencodeDbPath(),
      agyDir = defaultAgyDir(),
      runningWindowMs = cfg('timeouts.live_running_ms'),
    } = {}) {
      const sinceMs = windowSinceMs(win, now);
      const roleMap = buildRoleMap(bank);
      const dispatchRoles = readDispatchRoles(bank, now);
      const skipTmp = tmpSkipper(bank);
      /** @type {Map<string, string>} */
      const itemCache = new Map();
      /** @type {string[]} */
      const missing = [];
      /** @type {LiveSessionCostRow[]} */
      const rows = [];

      const claudeSessions = recentTranscripts(sinceMs, claudeRoot);
      /** @type {ClaudeCostUnit[]} */
      const claudeInputs = [];
      for (const s of claudeSessions) {
        if (skipTmp(s.cwd)) continue;
        const session = s.session_id || basename(s.transcript_path, '.jsonl');
        const parentRole = resolveRole(session, roleMap, dispatchRoles);
        for (const a of agentFiles(s.transcript_path)) {
          const isMain = a.id === 'MAIN';
          const meta = isMain ? null : readMeta(a.file);
          const calls = readCallsIncremental(a.file, claudeFileCache).filter((c) => {
            const t = Date.parse(c.ts);
            return !Number.isFinite(t) || t >= sinceMs;
          });
          if (!isMain && !calls.length) continue;
          const callTimes = calls.map((c) => Date.parse(c.ts)).filter(Number.isFinite).sort((x, y) => x - y);
          const updatedMs = callTimes.length ? callTimes[callTimes.length - 1] : (s.lastRecordTs || s.mtimeMs);
          if (updatedMs < sinceMs) continue;
          claudeInputs.push({
            session: isMain ? session : a.id,
            parent: isMain ? '' : session,
            role: isMain ? parentRole : subagentRole(a.id, meta, dispatchRoles, parentRole),
            cwd: s.cwd,
            calls,
            metaModels: meta?.model ? [meta.model] : [],
            startedMs: callTimes.length ? callTimes[0] : updatedMs,
            updatedMs,
          });
        }
      }

      if (claudeInputs.length) {
        const allTs = claudeInputs.flatMap((x) => x.calls.map((c) => c.ts)).filter(Boolean).sort();
        const routerRows = allTs.length ? await loadRows(allTs[0], allTs[allTs.length - 1], routerDb) : null;
        if (allTs.length && routerRows === null) missing.push('router-db');
        for (const unit of claudeInputs) {
          let cost = 0;
          /** @type {Record<string, number>} */
          const servedCounts = {};
          /** @type {Array<[number, number, number]>} */
          const events = [];
          let ti = 0, to = 0, tcr = 0, tcw = 0;
          for (const c of unit.calls) {
            const j = join9([c], routerRows);
            cost += j.cost;
            for (const [m, n] of Object.entries(j.served)) servedCounts[m] = (servedCounts[m] || 0) + n;
            const u = c.usage || {};
            const callTokens = [u.input_tokens, u.output_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens].map((n) => n || 0);
            ti += callTokens[0];
            to += callTokens[1];
            tcr += callTokens[2];
            tcw += callTokens[3];
            const t = Date.parse(c.ts);
            if (Number.isFinite(t)) events.push([t, j.cost, callTokens[0] + callTokens[1] + callTokens[2] + callTokens[3]]);
          }
          const served = topModel(Object.entries(servedCounts).flatMap(([m, n]) => Array(n).fill(m)));
          const model = served || topModel([...unit.calls.map((c) => c.model), ...unit.metaModels]);
          rows.push({
            session: unit.session,
            cli: 'claude',
            role: unit.role,
            item: resolveItem(unit.cwd, bank, itemCache),
            model,
            tokens: mkTokens(ti, to, tcr, tcw),
            usd: routerRows === null ? null : cost,
            buckets: hourBuckets(events),
            startedMs: unit.startedMs,
            updatedMs: unit.updatedMs,
            running: now - unit.updatedMs <= runningWindowMs,
            ...(unit.parent ? { parent: unit.parent } : {}),
          });
        }
      }

      const oc = await opencodeSessionUsage(opencodeDb, sinceMs);
      if (oc === null && existsSync(opencodeDb)) missing.push('opencode-db');
      for (const s of oc ?? []) {
        const directory = String(s.directory || '');
        if (skipTmp(directory)) continue;
        const session = String(s.session || '');
        const updatedMs = Number(s.lastMessageMs ?? s.updatedMs ?? s.createdMs ?? 0);
        if (updatedMs < sinceMs) continue;
        const cacheKey = `opencode:${session}:${sinceMs}`;
        let base = sessionRowCache.get(cacheKey);
        if (!base || base.updatedMs !== updatedMs) {
          base = {
            updatedMs,
            row: {
              session,
              cli: 'opencode',
              model: String(s.model || ''),
              tokens: mkTokens(
                Number(s.tokens?.in || 0),
                Number(s.tokens?.out || 0),
                Number(s.tokens?.cacheRead || 0),
                Number(s.tokens?.cacheWrite || 0),
              ),
              usd: typeof s.cost === 'number' ? s.cost : null,
              buckets: s.buckets ?? [],
              startedMs: Number(s.firstMs ?? s.createdMs ?? updatedMs),
              updatedMs,
            },
          };
          sessionRowCache.set(cacheKey, base);
        }
        rows.push({
          ...base.row,
          role: resolveRole(session, roleMap, dispatchRoles),
          item: resolveItem(directory, bank, itemCache),
          running: now - updatedMs <= runningWindowMs,
        });
      }

      const agy = await agySessionUsage(agyDir, sinceMs);
      if (agy === null && existsSync(agyDir)) missing.push('agy-data');
      for (const s of agy ?? []) {
        const directory = String(s.directory || '');
        if (skipTmp(directory)) continue;
        const session = String(s.session || '');
        const updatedMs = s.lastMs ?? 0;
        if (updatedMs < sinceMs) continue;
        const cacheKey = `agy:${session}:${sinceMs}`;
        let base = sessionRowCache.get(cacheKey);
        if (!base || base.updatedMs !== updatedMs) {
          base = {
            updatedMs,
            row: {
              session,
              cli: 'agy',
              model: String(s.model || ''),
              tokens: mkTokens(s.tokens?.in, s.tokens?.out, s.tokens?.cacheRead, s.tokens?.cacheWrite),
              usd: typeof s.cost === 'number' ? s.cost : null,
              buckets: s.buckets ?? [],
              startedMs: s.firstMs ?? updatedMs,
              updatedMs,
            },
          };
          sessionRowCache.set(cacheKey, base);
        }
        rows.push({
          ...base.row,
          role: resolveRole(session, roleMap, dispatchRoles),
          item: resolveItem(directory, bank, itemCache),
          running: now - updatedMs <= runningWindowMs,
        });
      }

      rows.sort((a, b) => Number(b.running) - Number(a.running) || b.updatedMs - a.updatedMs || a.session.localeCompare(b.session));
      return { rows, missing: [...new Set(missing)], win, now, runningWindowMs };
    },
  };
}

const defaultReader = createLiveCostReader();

/**
 * Read live per-session token and USD cost rows using the shared incremental reader.
 *
 * @param {Parameters<ReturnType<typeof createLiveCostReader>['read']>[0]} [opts]
 */
export function readLiveSessionCost(opts) {
  return defaultReader.read(opts);
}
