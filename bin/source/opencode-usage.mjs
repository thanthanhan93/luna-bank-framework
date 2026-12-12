// opencode usage source: cost, tokens, agent and model per session, read from opencode's own SQLite store (table session_v2). Separate from opencode.mjs, which lists sessions and exports stub records. Used by: bin/feature/audit/audit-session-cost.mjs, bin/feature/live/live-context-fill.mjs.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { opencodeDbPath } from '../infra/opencode-db.mjs';
import { hourBuckets } from '../infra/time.mjs';

const COLUMNS = 'id, parent_id, directory, agent, model, cost, tokens_input, tokens_output, tokens_cache_read, tokens_cache_write, time_created, time_updated';
const LAST_MSG = "(SELECT max(time_created) FROM session_message m WHERE m.session_id = s.id AND m.type IN ('user', 'assistant'))";

// opencode stores `model` as JSON `{"id","providerID"}`; a plain string is kept as is.
const modelName = m => { try { const o = JSON.parse(m); return o?.id ? `${o.providerID ? o.providerID + '/' : ''}${o.id}` : String(m ?? ''); } catch { return String(m ?? ''); } };

/**
 * Sum assistant messages created at or after `sinceMs`, per session: cost, tokens, first message time and hourly buckets.
 *
 * @param {import('node:sqlite').DatabaseSync} h
 * @param {number} sinceMs
 */
function windowTotals(h, sinceMs) {
  const rows = /** @type {Array<Record<string, number | string | null>>} */ (h.prepare(
    `SELECT session_id, time_created,
       json_extract(data, '$.cost') AS cost,
       json_extract(data, '$.tokens.input') AS tin,
       json_extract(data, '$.tokens.output') AS tout,
       json_extract(data, '$.tokens.cache.read') AS tcr,
       json_extract(data, '$.tokens.cache.write') AS tcw
     FROM session_message WHERE type = 'assistant' AND time_created >= ?`,
  ).all(sinceMs));
  /** @type {Map<string, { cost: number, tokens: { in: number, out: number, cacheRead: number, cacheWrite: number }, firstMs: number, events: Array<[number, number, number]> }>} */
  const bySession = new Map();
  for (const r of rows) {
    const id = String(r.session_id);
    const ms = Number(r.time_created);
    const t = bySession.get(id) || { cost: 0, tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }, firstMs: ms, events: [] };
    const tin = Number(r.tin || 0), tout = Number(r.tout || 0), tcr = Number(r.tcr || 0), tcw = Number(r.tcw || 0), cost = Number(r.cost || 0);
    t.cost += cost;
    t.tokens.in += tin;
    t.tokens.out += tout;
    t.tokens.cacheRead += tcr;
    t.tokens.cacheWrite += tcw;
    if (ms < t.firstMs) t.firstMs = ms;
    t.events.push([ms, cost, tin + tout + tcr + tcw]);
    bySession.set(id, t);
  }
  return bySession;
}

export async function sessionUsage(db = opencodeDbPath(), sinceMs = 0) {
  if (!existsSync(db)) return null;
  let h;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    h = new DatabaseSync(db, { readOnly: true });
    let rows;
    try {
      rows = h.prepare(`SELECT ${COLUMNS}, ${LAST_MSG} AS last_message_ms FROM session_v2 s`).all();
    } catch {
      rows = h.prepare(`SELECT ${COLUMNS}, NULL AS last_message_ms FROM session_v2 s`).all();
    }
    const windowed = sinceMs > 0 ? windowTotals(h, sinceMs) : null;
    return rows.map(r => {
      const updatedMs = r.time_updated ?? r.time_created;
      const w = windowed?.get(r.id);
      const base = {
        session: r.id, parent: r.parent_id ?? null, directory: r.directory ?? '', agent: r.agent ?? null, model: modelName(r.model), cost: r.cost ?? 0,
        tokens: { in: r.tokens_input ?? 0, out: r.tokens_output ?? 0, cacheRead: r.tokens_cache_read ?? 0, cacheWrite: r.tokens_cache_write ?? 0 },
        createdMs: r.time_created, updatedMs, lastMessageMs: r.last_message_ms ?? updatedMs,
        firstMs: /** @type {number | null} */ (null),
        buckets: /** @type {Array<[number, number, number]>} */ ([]),
      };
      if (!windowed) return base;
      return {
        ...base,
        cost: w?.cost ?? 0,
        tokens: w?.tokens ?? { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 },
        firstMs: w?.firstMs ?? null,
        buckets: hourBuckets(w?.events ?? []),
      };
    });
  } catch { return null; } finally { try { h?.close(); } catch {} }
}

/** SQL predicate for a compaction row that finished (`session_message.data`); a row without a status counts as completed. */
export const COMPLETED_COMPACTION_SQL = "type = 'compaction' AND coalesce(json_extract(data, '$.status'), 'completed') = 'completed'";

/**
 * Read per-call context tokens (input + cache.read + cache.write) of each session's assistant messages in order,
 * and the call index each completed compaction precedes (the first call that runs on the compacted context).
 * A message with no token total yields no call.
 *
 * @param {string} [db]
 * @param {string[]} [sessionIds]
 * @returns {Map<string, { series: number[], compactions: number[] }>}
 */
export function assistantContextSeries(db = opencodeDbPath(), sessionIds = []) {
  /** @type {Map<string, { series: number[], compactions: number[] }>} */
  const out = new Map();
  if (!db || !existsSync(db) || !sessionIds.length) return out;
  const ids = [...new Set(sessionIds.filter((s) => typeof s === 'string' && s.length > 0))];
  if (!ids.length) return out;
  let h;
  try {
    h = new DatabaseSync(db, { readOnly: true });
    const ph = ids.map(() => '?').join(', ');
    const rows = /** @type {Array<{ session_id: string, type: string, data: string }>} */ (h.prepare(
      `SELECT session_id, type, data FROM session_message WHERE session_id IN (${ph}) AND (type = 'assistant' OR (${COMPLETED_COMPACTION_SQL})) ORDER BY session_id, time_created, seq`,
    ).all(...ids));
    for (const r of rows) {
      let entry = out.get(r.session_id);
      if (r.type === 'compaction') {
        if (!entry) { entry = { series: [], compactions: [] }; out.set(r.session_id, entry); }
        entry.compactions.push(entry.series.length);
        continue;
      }
      let data;
      try { data = JSON.parse(r.data); } catch { continue; }
      const t = data?.tokens;
      if (!t || typeof t !== 'object') continue;
      const total = Number(t.input || 0) + Number(t.cache?.read || 0) + Number(t.cache?.write || 0);
      if (total <= 0) continue;
      if (!entry) { entry = { series: [], compactions: [] }; out.set(r.session_id, entry); }
      entry.series.push(total);
    }
    for (const [sid, e] of out) if (!e.series.length) out.delete(sid);
    return out;
  } catch { return out; } finally { try { h?.close(); } catch {} }
}

/**
 * Read last assistant message context tokens (input + cache.read + cache.write) per session.
 *
 * @param {string} [db]
 * @param {string[]} [sessionIds]
 * @returns {Map<string, number>}
 */
export function lastAssistantContext(db = opencodeDbPath(), sessionIds = []) {
  return new Map([...assistantContextSeries(db, sessionIds)].map(([sid, e]) => [sid, /** @type {number} */ (e.series.at(-1))]));
}
