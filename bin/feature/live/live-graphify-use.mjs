// Live graphify vs grep usage and guard block follow-up reader across roles. Used by: bin/feature/live/live-rules.mjs.
import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { DAY_MS } from '../../infra/config.mjs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readSessionRoles } from '../../entity/role-map.mjs';
import { agyDir } from '../../infra/roots.mjs';
import { agySessionIndex } from '../../source/agy.mjs';
import { claudeProjectsDir, recentTranscripts, subagentTranscripts } from '../../source/claude.mjs';
import { opencodeSessionIndex, recentSessions as opencodeRecentSessions } from '../../source/opencode.mjs';
import { normalizeSession } from '../audit/role-normalize.mjs';
import { mapRoleSessions, resolveTranscript } from '../audit/role-sessions.mjs';
import { collectGraphifyEvents } from '../../source/graphify-use.mjs';

/** @typedef {{ mtimeMs: number, size: number, list: import('../../source/graphify-use.mjs').GraphifyUseEvent[] }} CachedEvents */

/** @type {Map<string, CachedEvents>} */
const defaultEventCache = new Map();

/** @param {string} win @param {number} now */
export function rulesWindowBounds(win, now) {
  const days = win === '1m' ? 30 : win === '2w' ? 14 : win === '7d' ? 7 : 1;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const curStart = d.getTime() - (days - 1) * DAY_MS;
  const prevStart = curStart - days * DAY_MS;
  return { curStart, prevStart, days };
}

/** @param {ReturnType<typeof recentTranscripts>} rows */
function claudeIndexFromRows(rows) {
  /** @type {Map<string, string>} */
  const byId = new Map();
  for (const t of rows) {
    const fileId = basename(t.transcript_path, '.jsonl');
    if (fileId && !byId.has(fileId)) byId.set(fileId, t.transcript_path);
  }
  for (const t of rows) {
    if (t.session_id) byId.set(t.session_id, t.transcript_path);
  }
  return byId;
}

/**
 * Read graphify vs graph-node grep usage and guard block follow-up counts by role for `win` and its previous period.
 *
 * @param {{
 *   bank?: string,
 *   win?: string,
 *   now?: number,
 *   claudeRoot?: string,
 *   opencodeDb?: string,
 *   agyRoot?: string,
 *   mapSessions?: typeof mapRoleSessions,
 *   normalize?: typeof normalizeSession,
 *   stat?: typeof statSync,
 *   cache?: Map<string, CachedEvents>,
 * }} [opts]
 */
export function readGraphifyUse({
  bank = BANK,
  win = 'today',
  now = Date.now(),
  claudeRoot = claudeProjectsDir(),
  opencodeDb = opencodeDbPath(),
  agyRoot = agyDir(),
  mapSessions = mapRoleSessions,
  normalize = normalizeSession,
  stat = statSync,
  cache = defaultEventCache,
} = {}) {
  const normWin = win === '7d' || win === '2w' || win === '1m' ? win : 'today';
  const { curStart, prevStart } = rulesWindowBounds(normWin, now);

  const claudeRows = recentTranscripts(prevStart, claudeRoot);
  const idx = {
    claude: claudeIndexFromRows(claudeRows),
    oc: opencodeSessionIndex(opencodeDb),
    agy: agySessionIndex(agyRoot),
  };

  /** @type {Map<string, { role: string, cli: string, sessionId: string, transcriptPath: string | null }>} */
  const sessions = new Map();

  let mainEntries = /** @type {ReturnType<typeof mapRoleSessions>} */ ([]);
  try { mainEntries = mapSessions(bank, { claudeRoot, opencodeDb, agyRoot, idx }); } catch {}
  for (const e of mainEntries) {
    if (!e?.sessionId || sessions.has(e.sessionId)) continue;
    sessions.set(e.sessionId, {
      role: e.role || 'user',
      cli: e.cli,
      sessionId: e.sessionId,
      transcriptPath: e.transcriptPath ?? null,
    });
  }

  for (const [sid, role] of readSessionRoles(bank)) {
    if (sessions.has(sid)) continue;
    const resolved = resolveTranscript(sid, idx);
    sessions.set(sid, {
      role: role || 'user',
      cli: resolved.cli,
      sessionId: sid,
      transcriptPath: resolved.transcriptPath,
    });
  }

  for (const t of claudeRows) {
    if (!t.session_id || sessions.has(t.session_id)) continue;
    sessions.set(t.session_id, {
      role: 'user',
      cli: 'claude',
      sessionId: t.session_id,
      transcriptPath: t.transcript_path,
    });
  }

  for (const [sid, transcriptPath] of idx.agy.transcripts) {
    if (sessions.has(sid)) continue;
    sessions.set(sid, { role: 'user', cli: 'agy', sessionId: sid, transcriptPath });
  }

  for (const e of [...sessions.values()]) {
    if (e.cli !== 'claude' || !e.transcriptPath) continue;
    for (const subPath of subagentTranscripts(e.transcriptPath)) {
      const subId = `${e.sessionId}::subagent::${subPath}`;
      if (!sessions.has(subId)) {
        sessions.set(subId, {
          role: 'subagent',
          cli: 'claude',
          sessionId: subId,
          transcriptPath: subPath,
        });
      }
    }
  }

  const graphCache = new Map();
  const graphEnv = process.env.BANK_GRAPHIFY_GRAPH_FILE || '';
  /** @type {Map<string, { graphify: number, grep: number }>} */
  const byRole = new Map();
  const total = { graphify: 0, grep: 0 };
  const blocks = { total: 0, followed: 0 };
  const prev = { graphify: 0, grep: 0, blocks: 0, followed: 0 };
  const skipped = { opencode: 0 };
  const ocInWindow = new Set(opencodeRecentSessions(curStart, opencodeDb).map(r => r.session_id));

  for (const entry of sessions.values()) {
    if (entry.cli === 'opencode') {
      if (ocInWindow.has(entry.sessionId)) skipped.opencode++;
      continue;
    }
    if (!entry.transcriptPath) continue;
    const st = stat(entry.transcriptPath, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.mtimeMs < prevStart) continue;

    const cacheKey = `${entry.transcriptPath}\0${graphEnv}`;
    let cached = cache.get(cacheKey);
    if (!cached || cached.mtimeMs !== st.mtimeMs || cached.size !== st.size) {
      const session = normalize(entry);
      const list = session ? collectGraphifyEvents(session.toolCalls, { graphCache }) : [];
      cached = { mtimeMs: st.mtimeMs, size: st.size, list };
      cache.set(cacheKey, cached);
    }

    let roleBucket = byRole.get(entry.role);
    for (const ev of cached.list) {
      const ms = ev.at ? Date.parse(ev.at) : NaN;
      if (!Number.isFinite(ms) || ms < prevStart || ms > now) continue;
      if (ms >= curStart) {
        if (!roleBucket) {
          roleBucket = { graphify: 0, grep: 0 };
          byRole.set(entry.role, roleBucket);
        }
        if (ev.kind === 'graphify') { roleBucket.graphify++; total.graphify++; }
        else if (ev.kind === 'grep') { roleBucket.grep++; total.grep++; }
        else if (ev.kind === 'block') { blocks.total++; }
        else if (ev.kind === 'followed') { blocks.followed++; }
      } else {
        if (ev.kind === 'graphify') prev.graphify++;
        else if (ev.kind === 'grep') prev.grep++;
        else if (ev.kind === 'block') prev.blocks++;
        else if (ev.kind === 'followed') prev.followed++;
      }
    }
  }

  const roles = [...byRole.entries()]
    .filter(([, v]) => v.graphify > 0 || v.grep > 0)
    .map(([role, v]) => ({ role, ...v }))
    .sort((a, b) => (b.graphify + b.grep) - (a.graphify + a.grep) || a.role.localeCompare(b.role));

  return { roles, total, blocks, prev, skipped };
}
