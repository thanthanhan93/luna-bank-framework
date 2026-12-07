// Audit history rows for session-idle, compactions, and hook-latency. Used by: bin/feature/audit/collect/session-idle.mjs, bin/feature/audit/collect/compactions.mjs, bin/feature/audit/collect/hook-latency.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BANK } from '../infra/roots.mjs';
import { underTmp } from '../infra/fs.mjs';
import { tryJson } from '../infra/util.mjs';
import { project, resolveDir } from '../infra/git.mjs';
import { isoWeek } from '../entity/audit-history.mjs';
import { recentTranscripts } from '../source/claude.mjs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';
import { agentFiles, readJsonl } from '../../tools/session-analysis/session-analysis.mjs';
import { calls } from '../../tools/session-analysis/signals.mjs';

export const IDLE_GAP_MS = 5 * 60_000;
const BANK_HOOK_RE = /bank\.mjs|luna-bank/;

const projects = new Map();
const projectOf = (/** @type {string} */ cwd) => {
  if (!projects.has(cwd)) { const d = resolveDir(cwd); projects.set(cwd, d ? project(d) : ''); }
  return projects.get(cwd);
};
const skipTmp = (/** @type {string} */ cwd, /** @type {string} */ bank) => underTmp(cwd) && !underTmp(bank);
const readMeta = (/** @type {string} */ file) => {
  let raw = '';
  try { raw = readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'); } catch { return null; }
  return tryJson(raw);
};

/** @param {Array<{ ts?: string }>} recs */
const lastWeekOf = recs => {
  const ts = recs.map(r => r.ts).filter(Boolean).sort();
  return ts.length ? isoWeek(new Date(/** @type {string} */ (ts.at(-1)))) : null;
};

/** @param {string} main @param {string} cwd @param {string} current */
function scanClaudeSession(main, cwd, current) {
  const sid = basename(main, '.jsonl');
  const groups = /** @type {Map<string, { calls: ReturnType<typeof calls>, compactions: number, models: string[] }>} */ (new Map());
  const hookEvents = /** @type {Map<string, number[]>} */ (new Map());
  let latestTs = '';

  for (const a of agentFiles(main)) {
    const meta = a.id === 'MAIN' ? null : readMeta(a.file);
    const agent = a.id === 'MAIN' ? 'main' : meta?.agentType || 'unknown';
    const recs = readJsonl(a.file);
    const g = groups.get(agent) || { calls: [], compactions: 0, models: [] };
    g.calls.push(...calls(recs));
    if (meta?.model) g.models.push(meta.model);

    for (const r of recs) {
      if (typeof r.timestamp === 'string' && r.timestamp > latestTs) latestTs = r.timestamp;
      if (r.type === 'system' && r.subtype === 'compact_boundary') g.compactions++;
      if (r.type === 'attachment' && r.attachment?.type === 'hook_success' && typeof r.attachment.durationMs === 'number') {
        if (!BANK_HOOK_RE.test(r.attachment.command || '')) continue;
        const ev = r.attachment.hookEvent || 'unknown';
        const list = hookEvents.get(ev);
        if (list) list.push(r.attachment.durationMs);
        else hookEvents.set(ev, [r.attachment.durationMs]);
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
    if (g.calls.length) {
      const sorted = [...g.calls].filter(c => c.ts).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
      let idleGaps = 0, idleMs = 0, rewriteTokens = 0, totalCacheWrite = 0;
      for (let i = 0; i < sorted.length; i++) {
        const cw = sorted[i].usage?.cache_creation_input_tokens || 0;
        totalCacheWrite += cw;
        if (i === 0) continue;
        const gap = Date.parse(sorted[i].ts) - Date.parse(sorted[i - 1].ts);
        if (gap >= IDLE_GAP_MS) { idleGaps++; idleMs += gap; rewriteTokens += cw; }
      }
      const model = sorted.filter(c => c.model).at(-1)?.model || g.models[0] || null;
      idleRows.push({
        kind: 'session-idle', week, platform: 'claude-code', session: sid, agent, model,
        project: proj, directory: cwd || '', turns: sorted.length, idleGaps, idleMs, rewriteTokens, totalCacheWrite,
      });
    }
    if (g.calls.length || g.compactions > 0) {
      compactionRows.push({ kind: 'compactions', week, platform: 'claude-code', session: sid, agent, count: g.compactions });
    }
  }

  const hookRows = [...hookEvents].map(([hookEvent, durations]) => ({
    kind: 'hook-latency', week, platform: 'claude-code', session: sid, hookEvent, durations,
  }));

  return { idleRows, compactionRows, hookRows };
}

/** @param {{ bank: string, current: string, db: string }} opts */
function opencodeCompactions({ bank, current, db }) {
  if (!db || !existsSync(db)) return [];
  let conn;
  try {
    conn = new DatabaseSync(db, { readOnly: true });
    const sessions = /** @type {Array<{ id: string, parent_id: string | null, directory: string | null, time_updated: number }>} */ (
      conn.prepare('SELECT id, parent_id, directory, time_updated FROM session').all()
    );
    const counts = new Map();
    for (const r of /** @type {Array<{ sid: string, n: number }>} */ (conn.prepare(
      "SELECT session_id AS sid, count(*) AS n FROM message WHERE json_extract(data, '$.mode') = 'compaction' OR json_extract(data, '$.summary') = 1 GROUP BY session_id",
    ).all())) counts.set(r.sid, (counts.get(r.sid) ?? 0) + r.n);
    for (const r of /** @type {Array<{ sid: string, n: number }>} */ (conn.prepare(
      "SELECT session_id AS sid, count(*) AS n FROM part WHERE json_extract(data, '$.type') = 'compaction' GROUP BY session_id",
    ).all())) counts.set(r.sid, (counts.get(r.sid) ?? 0) + r.n);
    const agentBySid = new Map();
    for (const r of /** @type {Array<{ sid: string, agent: string | null }>} */ (conn.prepare(
      "SELECT session_id AS sid, json_extract(data, '$.agent') AS agent FROM message WHERE json_extract(data, '$.agent') IS NOT NULL GROUP BY session_id",
    ).all())) agentBySid.set(r.sid, r.agent);

    const out = [];
    for (const s of sessions) {
      const dir = s.directory || '';
      if (skipTmp(dir, bank) || !s.time_updated) continue;
      const week = isoWeek(new Date(s.time_updated));
      if (week >= current) continue;
      out.push({
        kind: 'compactions', week, platform: 'opencode', session: s.id,
        parent: s.parent_id ?? null, agent: agentBySid.get(s.id) ?? null, count: counts.get(s.id) ?? 0,
      });
    }
    return out;
  } catch { return []; } finally { conn?.close(); }
}

/** @param {{ bank?: string, now?: number, root?: string, opencodeDb?: string }} [opts] */
export function scanTelemetry({ bank = BANK, now = Date.now(), root, opencodeDb = opencodeDbPath() } = {}) {
  const current = isoWeek(new Date(now));
  const idleRows = [], compactionRows = [], hookRows = [];
  for (const s of recentTranscripts(0, ...(root ? [root] : []))) {
    if (skipTmp(s.cwd, bank)) continue;
    const res = scanClaudeSession(s.transcript_path, s.cwd, current);
    idleRows.push(...res.idleRows);
    compactionRows.push(...res.compactionRows);
    hookRows.push(...res.hookRows);
  }
  compactionRows.push(...opencodeCompactions({ bank, current, db: opencodeDb }));
  return { idleRows, compactionRows, hookRows };
}
