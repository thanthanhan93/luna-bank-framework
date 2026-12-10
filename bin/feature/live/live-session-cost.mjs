// Live per-session token and USD cost reader across claude, opencode and agy. Used by: bin/feature/live/serve.mjs, bin/feature/live/live-session-cost.test.mjs.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { cfg, DAY_MS } from '../../infra/config.mjs';
import { underTmp } from '../../infra/fs.mjs';
import { branch, project, resolveDir } from '../../infra/git.mjs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { BANK } from '../../infra/roots.mjs';
import { hourBuckets } from '../../infra/time.mjs';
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
import { agyDir as defaultAgyDir, sessionUsage as agySessionUsage } from '../../source/agy-usage.mjs';
import { claudeProjectsDir, recentTranscripts } from '../../source/claude.mjs';
import { sessionUsage as opencodeSessionUsage } from '../../source/opencode-usage.mjs';
import { join9, loadRows } from '../../source/router.mjs';
import { agentFiles } from '../../source/session-analysis.mjs';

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
 * }} LiveSessionCostRow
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

// A missing cwd costs one git probe per ancestor, and the answer changes only when a directory appears or goes, so it is reused for BRANCH_REUSE_MS at most.
/** @param {string} cwd */
const resolveDirOf = (cwd) => {
  const hit = resolvedByCwd.get(cwd);
  if (hit && Date.now() - hit.at < BRANCH_REUSE_MS) return hit.dir;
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

// Whether a directory sits under the temp root follows its real path, so the answer is reused for BRANCH_REUSE_MS at most.
/** @param {string} bank */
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
 * @param {string} sid
 * @param {Map<string, string>} roleMap
 * @returns {string}
 */
function resolveRole(sid, roleMap) {
  return roleMap.get(sid) || roleMap.get(`structworker_${sid}`) || UNASSIGNED;
}

/** @type {Map<string, { item: string, at: number }>} */
const itemByCwd = new Map();

// The item a cwd maps to is read from claim and item files, so it is reused for BRANCH_REUSE_MS at most, as the branch it depends on is.
/**
 * @param {string} cwd
 * @param {string} bank
 * @param {Map<string, string>} cache
 * @returns {string}
 */
function resolveItem(cwd, bank, cache) {
  if (!cwd) return UNASSIGNED;
  if (cache.has(cwd)) return cache.get(cwd) || UNASSIGNED;
  const key = `${bank}\0${cwd}`;
  const hit = itemByCwd.get(key);
  if (hit && Date.now() - hit.at < BRANCH_REUSE_MS) { cache.set(cwd, hit.item); return hit.item; }
  const item = resolveItemUncached(cwd, bank);
  itemByCwd.set(key, { item, at: Date.now() });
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
 * @typedef {{
 *   offset: number,
 *   size: number,
 *   mtimeMs: number,
 *   byMsgId: Map<string, { ts: string, model: string, usage: Record<string, number> }>,
 * }} FileCallCache
 */

/**
 * Read assistant usage calls from a JSONL file incrementally.
 *
 * @param {string} file
 * @param {Map<string, FileCallCache>} fileCache
 * @returns {Array<{ ts: string, model: string, usage: Record<string, number> }>}
 */
export function readCallsIncremental(file, fileCache) {
  let st;
  try { st = statSync(file); } catch { return []; }
  if (!st.isFile()) return [];

  let entry = fileCache.get(file);
  if (entry && entry.size === st.size && entry.mtimeMs === st.mtimeMs) {
    return [...entry.byMsgId.values()];
  }
  if (!entry || st.size < entry.offset) {
    entry = { offset: 0, size: 0, mtimeMs: 0, byMsgId: new Map() };
    fileCache.set(file, entry);
  }

  if (st.size > entry.offset) {
    const len = st.size - entry.offset;
    const buf = Buffer.allocUnsafe(len);
    let fd;
    let bytesRead = 0;
    try {
      fd = openSync(file, 'r');
      bytesRead = readSync(fd, buf, 0, len, entry.offset);
    } catch {
      return [...entry.byMsgId.values()];
    } finally {
      if (fd !== undefined) try { closeSync(fd); } catch {}
    }

    const slice = buf.subarray(0, bytesRead);
    const lastNl = slice.lastIndexOf(0x0a);
    const text = slice.toString('utf8');
    const lines = text.split('\n');
    const completeLines = lastNl >= 0 ? lines.slice(0, -1) : [];
    const tail = lastNl >= 0 ? lines[lines.length - 1] : text;
    let advance = lastNl >= 0 ? lastNl + 1 : 0;

    /** @type {unknown[]} */
    const records = [];
    for (const line of completeLines) {
      if (!line) continue;
      try {
        records.push(JSON.parse(line));
      } catch (err) {
        console.error(`live-session-cost: malformed jsonl line in ${file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (tail) {
      try {
        records.push(JSON.parse(tail));
        advance = bytesRead;
      } catch {
        advance = lastNl >= 0 ? lastNl + 1 : 0;
      }
    }

    for (const r of records) {
      const e = /** @type {{ type?: string, uuid?: string, timestamp?: string, message?: { id?: string, model?: string, usage?: { input_tokens?: number, output_tokens?: number, cache_read_input_tokens?: number, cache_creation_input_tokens?: number } } }} */ (r);
      if (e?.type !== 'assistant' || !e.message?.usage) continue;
      const key = String(e.message.id || e.uuid || `${e.timestamp || ''}:${e.message.model || ''}`);
      entry.byMsgId.set(key, { ts: e.timestamp || '', model: e.message.model || '', usage: e.message.usage });
    }
    entry.offset += advance;
  }

  entry.size = st.size;
  entry.mtimeMs = st.mtimeMs;
  return [...entry.byMsgId.values()];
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
  /** @type {Map<string, FileCallCache>} */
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
      const skipTmp = tmpSkipper(bank);
      /** @type {Map<string, string>} */
      const itemCache = new Map();
      /** @type {string[]} */
      const missing = [];
      /** @type {LiveSessionCostRow[]} */
      const rows = [];

      const claudeSessions = recentTranscripts(sinceMs, claudeRoot);
      const claudeInputs = [];
      for (const s of claudeSessions) {
        if (skipTmp(s.cwd)) continue;
        const files = agentFiles(s.transcript_path);
        /** @type {ReturnType<typeof readCallsIncremental>} */
        const allCalls = [];
        /** @type {string[]} */
        const metaModels = [];
        for (const a of files) {
          allCalls.push(...readCallsIncremental(a.file, claudeFileCache));
          if (a.id !== 'MAIN') {
            const meta = readMeta(a.file);
            if (meta?.model) metaModels.push(meta.model);
          }
        }
        const calls = allCalls.filter((c) => {
          const t = Date.parse(c.ts);
          return !Number.isFinite(t) || t >= sinceMs;
        });
        const callTimes = calls.map((c) => Date.parse(c.ts)).filter(Number.isFinite).sort((a, b) => a - b);
        const updatedMs = callTimes.length ? callTimes[callTimes.length - 1] : (s.lastRecordTs || s.mtimeMs);
        if (updatedMs < sinceMs) continue;
        const startedMs = callTimes.length ? callTimes[0] : updatedMs;
        claudeInputs.push({ s, allCalls: calls, metaModels, startedMs, updatedMs });
      }

      if (claudeInputs.length) {
        const allTs = claudeInputs.flatMap((x) => x.allCalls.map((c) => c.ts)).filter(Boolean).sort();
        const routerRows = allTs.length ? await loadRows(allTs[0], allTs[allTs.length - 1], routerDb) : null;
        if (allTs.length && routerRows === null) missing.push('router-db');
        for (const { s, allCalls, metaModels, startedMs, updatedMs } of claudeInputs) {
          let cost = 0;
          /** @type {Record<string, number>} */
          const servedCounts = {};
          /** @type {Array<[number, number, number]>} */
          const events = [];
          let ti = 0, to = 0, tcr = 0, tcw = 0;
          for (const c of allCalls) {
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
          const model = served || topModel([...allCalls.map((c) => c.model), ...metaModels]);
          const session = s.session_id || basename(s.transcript_path, '.jsonl');
          rows.push({
            session,
            cli: 'claude',
            role: resolveRole(session, roleMap),
            item: resolveItem(s.cwd, bank, itemCache),
            model,
            tokens: mkTokens(ti, to, tcr, tcw),
            usd: routerRows === null ? null : cost,
            buckets: hourBuckets(events),
            startedMs,
            updatedMs,
            running: now - updatedMs <= runningWindowMs,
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
          role: resolveRole(session, roleMap),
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
          role: resolveRole(session, roleMap),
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
