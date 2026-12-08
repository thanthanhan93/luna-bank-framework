// opencode usage source: cost, tokens, agent and model per session, read from opencode's own SQLite store (table session_v2). Separate from opencode.mjs, which lists sessions and exports stub records. Used by: bin/feature/audit/audit-session-cost.mjs, bin/feature/live/live-context-fill.mjs.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

const COLUMNS = 'id, parent_id, directory, agent, model, cost, tokens_input, tokens_output, tokens_cache_read, tokens_cache_write, time_created, time_updated';
const LAST_MSG = "(SELECT max(time_created) FROM session_message m WHERE m.session_id = s.id AND m.type IN ('user', 'assistant'))";

// opencode stores `model` as JSON `{"id","providerID"}`; a plain string is kept as is.
const modelName = m => { try { const o = JSON.parse(m); return o?.id ? `${o.providerID ? o.providerID + '/' : ''}${o.id}` : String(m ?? ''); } catch { return String(m ?? ''); } };

export async function sessionUsage(db = opencodeDbPath()) {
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
    return rows.map(r => {
      const updatedMs = r.time_updated ?? r.time_created;
      return {
        session: r.id, parent: r.parent_id ?? null, directory: r.directory ?? '', agent: r.agent ?? null, model: modelName(r.model), cost: r.cost ?? 0,
        tokens: { in: r.tokens_input ?? 0, out: r.tokens_output ?? 0, cacheRead: r.tokens_cache_read ?? 0, cacheWrite: r.tokens_cache_write ?? 0 },
        createdMs: r.time_created, updatedMs, lastMessageMs: r.last_message_ms ?? updatedMs,
      };
    });
  } catch { return null; } finally { try { h?.close(); } catch {} }
}

/**
 * Read last assistant message context tokens (input + cache.read + cache.write) per session.
 *
 * @param {string} [db]
 * @param {string[]} [sessionIds]
 * @returns {Map<string, number>}
 */
export function lastAssistantContext(db = opencodeDbPath(), sessionIds = []) {
  /** @type {Map<string, number>} */
  const out = new Map();
  if (!db || !existsSync(db) || !sessionIds.length) return out;
  const ids = [...new Set(sessionIds.filter((s) => typeof s === 'string' && s.length > 0))];
  if (!ids.length) return out;
  let h;
  try {
    h = new DatabaseSync(db, { readOnly: true });
    const ph = ids.map(() => '?').join(', ');
    const rows = /** @type {Array<{ session_id: string, data: string }>} */ (h.prepare(
      `SELECT session_id, data FROM session_message WHERE type = 'assistant' AND session_id IN (${ph}) ORDER BY time_created DESC, seq DESC`,
    ).all(...ids));
    for (const r of rows) {
      if (out.has(r.session_id)) continue;
      let data;
      try { data = JSON.parse(r.data); } catch { continue; }
      const t = data?.tokens;
      if (!t || typeof t !== 'object') continue;
      const total = Number(t.input || 0) + Number(t.cache?.read || 0) + Number(t.cache?.write || 0);
      if (total > 0) out.set(r.session_id, total);
    }
    return out;
  } catch { return out; } finally { try { h?.close(); } catch {} }
}
