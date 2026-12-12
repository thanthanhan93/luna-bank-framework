// Audit history rows for session-idle, compactions, and hook-latency (Claude transcripts, opencode/agy latency signals). Used by: bin/feature/audit/collect/session-idle.mjs, bin/feature/audit/collect/compactions.mjs, bin/feature/audit/collect/hook-latency.mjs.
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BANK } from '../../infra/roots.mjs';
import { underTmp } from '../../infra/fs.mjs';
import { tryJson } from '../../infra/util.mjs';
import { project, resolveDir } from '../../infra/git.mjs';
import { isoWeek } from '../../entity/period.mjs';
import { readSignals, signalStem } from '../../entity/guard-signal.mjs';
import { recentTranscripts } from '../../source/claude.mjs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { COMPLETED_COMPACTION_SQL } from '../../source/opencode-usage.mjs';
import { routerDir } from '../../source/router.mjs';
import { isClaudeCompactBoundary } from '../../source/claude-calls.mjs';
import { agentFiles, readJsonl } from '../../source/session-analysis.mjs';
import { calls } from '../../source/signals.mjs';

export const IDLE_GAP_MS = 5 * 60_000;
const BANK_HOOK_RE = /bank\.mjs|luna-bank/;
const PREFERRED_PRICE_PROVIDERS = ['opencode', 'anthropic', 'claude', 'frogbot', 'azure'];

const defaultCatalogPath = () => join(routerDir(), 'model-catalog.json');

/** @param {string} catalogPath */
function loadPrices(catalogPath) {
  if (!catalogPath || !existsSync(catalogPath)) return null;
  const data = tryJson(catalogPath);
  return data?.prices && typeof data.prices === 'object' ? data.prices : null;
}

/** @param {string | null | undefined} model @param {Record<string, { cache_creation?: number }> | null} prices */
function cacheWritePriceOf(model, prices) {
  if (!model || !prices) return null;
  const base = model.replace(/-\d{8}$/, '');
  const dotted = base.replace(/-(\d+)-(\d+)/g, '-$1.$2');
  const names = dotted === base ? [base] : [base, dotted];
  for (const prov of PREFERRED_PRICE_PROVIDERS) {
    for (const name of names) {
      const p = prices[`${prov}:${name}`]?.cache_creation;
      if (typeof p === 'number' && Number.isFinite(p)) return p;
    }
  }
  for (const [k, v] of Object.entries(prices)) {
    if (typeof v?.cache_creation !== 'number' || !Number.isFinite(v.cache_creation)) continue;
    if (names.some(n => k.endsWith(`:${n}`))) return v.cache_creation;
  }
  return null;
}

const HOOK_FAILED_TYPES = new Set(['hook_cancelled', 'hook_non_blocking_error']);

/** A bank hook run from a Claude attachment: `ok` with its duration, or failed (host timeout cancel or non-blocking error) without one. @param {Record<string, any>} r @returns {{ event: string, ok: true, ms: number } | { event: string, ok: false } | null} */
export function bankHookSample(r) {
  const a = r.attachment;
  if (r.type !== 'attachment' || !BANK_HOOK_RE.test(a?.command || '')) return null;
  const event = a.hookEvent || 'unknown';
  if (a.type === 'hook_success' && typeof a.durationMs === 'number') return { event, ok: true, ms: a.durationMs };
  if (HOOK_FAILED_TYPES.has(a.type)) return { event, ok: false };
  return null;
}

const projects = new Map();
const projectOf = (/** @type {string} */ cwd) => {
  if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); }
  return projects.get(cwd);
};
const skipTmp = (/** @type {string} */ cwd, /** @type {string} */ bank) => underTmp(cwd) && !underTmp(bank);
const readMeta = (/** @type {string} */ file) => tryJson(file.replace(/\.jsonl$/, '.meta.json'));

/** @param {Array<{ ts?: string }>} recs */
const lastWeekOf = recs => {
  const ts = recs.map(r => r.ts).filter(Boolean).sort();
  return ts.length ? isoWeek(new Date(/** @type {string} */ (ts.at(-1)))) : null;
};

/** @param {Array<Record<string, any>>} recs */
export function countClaudeCompactions(recs) {
  let n = 0;
  for (const r of recs) if (isClaudeCompactBoundary(r)) n++;
  return n;
}

/** @param {DatabaseSync} conn @returns {Map<string, number>} */
export function opencodeCompactionCounts(conn) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const r of /** @type {Array<{ sid: string, n: number }>} */ (conn.prepare(
    `SELECT session_id AS sid, count(*) AS n FROM session_message WHERE ${COMPLETED_COMPACTION_SQL} GROUP BY session_id`,
  ).all())) counts.set(r.sid, r.n);
  return counts;
}

/** @param {string} main @param {string} cwd @param {string} current @param {Record<string, { cache_creation?: number }> | null} prices */
function scanClaudeSession(main, cwd, current, prices) {
  const sid = basename(main, '.jsonl');
  const groups = /** @type {Map<string, { calls: ReturnType<typeof calls>, compactions: number, models: string[], turns: number, idleGaps: number, idleMs: number, rewriteTokens: number, rewriteUsd: number, hasAllUsd: boolean, totalCacheWrite: number }>} */ (new Map());
  const hookEvents = /** @type {Map<string, { durations: number[], failed: number }>} */ (new Map());
  let latestTs = '';

  for (const a of agentFiles(main)) {
    const meta = a.id === 'MAIN' ? null : readMeta(a.file);
    const agent = a.id === 'MAIN' ? 'main' : meta?.agentType || 'unknown';
    const recs = readJsonl(a.file);
    const fileCalls = calls(recs);
    const g = groups.get(agent) || { calls: [], compactions: 0, models: [], turns: 0, idleGaps: 0, idleMs: 0, rewriteTokens: 0, rewriteUsd: 0, hasAllUsd: true, totalCacheWrite: 0 };
    g.calls.push(...fileCalls);
    if (meta?.model) g.models.push(meta.model);

    const sorted = fileCalls.filter(c => c.ts).sort((x, y) => Date.parse(x.ts) - Date.parse(y.ts));
    const fallbackModel = sorted.filter(c => c.model).at(-1)?.model || meta?.model || null;
    g.turns += sorted.length;
    for (let i = 0; i < sorted.length; i++) {
      const cw = sorted[i].usage?.cache_creation_input_tokens || 0;
      g.totalCacheWrite += cw;
      if (i === 0) continue;
      const gap = Date.parse(sorted[i].ts) - Date.parse(sorted[i - 1].ts);
      if (gap >= IDLE_GAP_MS) {
        g.idleGaps++;
        g.idleMs += gap;
        g.rewriteTokens += cw;
        if (cw > 0) {
          const price = cacheWritePriceOf(sorted[i].model || fallbackModel, prices);
          if (price === null) g.hasAllUsd = false;
          else g.rewriteUsd += (cw * price) / 1e6;
        }
      }
    }

    for (const r of recs) {
      if (typeof r.timestamp === 'string' && r.timestamp > latestTs) latestTs = r.timestamp;
      if (isClaudeCompactBoundary(r)) g.compactions++;
      const hook = bankHookSample(r);
      if (hook) {
        const h = hookEvents.get(hook.event) ?? { durations: [], failed: 0 };
        if (hook.ok) h.durations.push(hook.ms);
        else h.failed++;
        hookEvents.set(hook.event, h);
      }
    }
    groups.set(agent, g);
  }

  const week = lastWeekOf([...groups.values()].flatMap(g => g.calls)) ?? (latestTs ? isoWeek(new Date(latestTs)) : null);
  if (!week || week >= current) return { idleRows: [], compactionRows: [], hookRows: [] };

  const idleRows = [];
  const compactionRows = [];
  const proj = cwd ? projectOf(cwd) : '';

  for (const [agent, g] of groups) {
    if (g.turns > 0) {
      const sorted = [...g.calls].filter(c => c.ts).sort((x, y) => Date.parse(x.ts) - Date.parse(y.ts));
      const model = sorted.filter(c => c.model).at(-1)?.model || g.models[0] || null;
      idleRows.push({
        kind: 'session-idle', week, platform: 'claude-code', session: sid, agent, model,
        project: proj, directory: cwd || '', turns: g.turns, idleGaps: g.idleGaps, idleMs: g.idleMs,
        rewriteTokens: g.rewriteTokens, rewriteUsd: g.hasAllUsd ? g.rewriteUsd : null, totalCacheWrite: g.totalCacheWrite,
      });
    }
    if (g.calls.length || g.compactions > 0) {
      compactionRows.push({ kind: 'compactions', week, platform: 'claude-code', session: sid, agent, count: g.compactions });
    }
  }

  const hookRows = [...hookEvents].map(([hookEvent, { durations, failed }]) => ({
    kind: 'hook-latency', week, platform: 'claude-code', session: sid, hookEvent, durations, failed,
  }));

  return { idleRows, compactionRows, hookRows };
}

/** @template {{ id: string, parent_id: string | null }} T @param {T} s @param {Map<string, T>} byId @returns {T} */
function rootOf(s, byId) {
  const seen = new Set([s.id]);
  let cur = s;
  while (cur.parent_id) {
    if (seen.has(cur.parent_id) || !byId.has(cur.parent_id)) return s;
    seen.add(cur.parent_id);
    cur = /** @type {T} */ (byId.get(cur.parent_id));
  }
  return cur;
}

/** @param {{ bank: string, current: string, db: string }} opts */
function opencodeCompactions({ bank, current, db }) {
  if (!db || !existsSync(db)) return [];
  let conn;
  try {
    conn = new DatabaseSync(db, { readOnly: true });
    const lastMsg = "(SELECT max(time_created) FROM session_message m WHERE m.session_id = s.id AND m.type IN ('user', 'assistant'))";
    const sessions = /** @type {Array<{ id: string, parent_id: string | null, directory: string | null, agent: string | null, time_created: number, time_updated: number, last_message_ms: number | null }>} */ (
      conn.prepare(`SELECT id, parent_id, directory, agent, time_created, time_updated, ${lastMsg} AS last_message_ms FROM session_v2 s`).all()
    );
    const counts = opencodeCompactionCounts(conn);

    const byId = new Map(sessions.map(s => [s.id, s]));
    const out = [];
    for (const s of sessions) {
      const dir = s.directory || '';
      if (skipTmp(dir, bank)) continue;
      const root = rootOf(s, byId);
      const lastMs = root.last_message_ms ?? root.time_updated ?? root.time_created;
      if (!lastMs) continue;
      const week = isoWeek(new Date(lastMs));
      if (week >= current) continue;
      out.push({
        kind: 'compactions', week, platform: 'opencode', session: s.id,
        parent: s.parent_id ?? null, agent: s.agent ?? null, count: counts.get(s.id) ?? 0,
      });
    }
    return out;
  } catch { return []; } finally { conn?.close(); }
}

/** @param {{ bank: string, current: string }} opts */
function signalHookRows({ bank, current }) {
  const groups = /** @type {Map<string, { platform: string, session: string, hookEvent: string, durations: number[], lastTs: string }>} */ (new Map());
  for (const r of readSignals(bank, { withFile: true, warn: () => {} })) {
    if (r.kind !== 'latency' || (r.cli !== 'opencode' && r.cli !== 'agy') || !r.event || typeof r.ms !== 'number' || !r.file) continue;
    const session = signalStem(r.file).sid;
    const key = `${r.cli}|${session}|${r.event}`;
    const g = groups.get(key) ?? { platform: r.cli, session, hookEvent: r.event, durations: [], lastTs: '' };
    g.durations.push(r.ms);
    if (r.ts > g.lastTs) g.lastTs = r.ts;
    groups.set(key, g);
  }
  return [...groups.values()].flatMap(({ lastTs, ...g }) => {
    const week = isoWeek(new Date(lastTs));
    return week < current ? [{ kind: 'hook-latency', week, ...g, failed: null }] : [];
  });
}

/** @param {{ bank?: string, now?: number, root?: string, opencodeDb?: string, modelCatalog?: string, skipSession?: (sid: string) => boolean }} [opts] */
export function scanTelemetry({ bank = BANK, now = Date.now(), root, opencodeDb = opencodeDbPath(), modelCatalog = defaultCatalogPath(), skipSession = () => false } = {}) {
  const current = isoWeek(new Date(now));
  const prices = loadPrices(modelCatalog);
  const idleRows = [], compactionRows = [], hookRows = [];
  for (const s of recentTranscripts(0, ...(root ? [root] : []))) {
    if (skipTmp(s.cwd, bank) || skipSession(basename(s.transcript_path, '.jsonl'))) continue;
    const res = scanClaudeSession(s.transcript_path, s.cwd, current, prices);
    idleRows.push(...res.idleRows);
    compactionRows.push(...res.compactionRows);
    hookRows.push(...res.hookRows);
  }
  compactionRows.push(...opencodeCompactions({ bank, current, db: opencodeDb }));
  hookRows.push(...signalHookRows({ bank, current }));
  return { idleRows, compactionRows, hookRows };
}
