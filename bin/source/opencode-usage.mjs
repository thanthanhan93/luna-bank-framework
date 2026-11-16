// opencode usage source: cost, tokens, agent and model per session, read from opencode's own SQLite store (table session_v2). Separate from opencode.mjs, which lists sessions and exports stub records.
// Used by: bin/feature/audit-session-cost.mjs.
import { existsSync } from 'node:fs';
import { opencodeDbPath } from '../infra/opencode-db.mjs';

const COLUMNS = 'id, parent_id, directory, agent, model, cost, tokens_input, tokens_output, tokens_cache_read, tokens_cache_write, time_created, time_updated';

// opencode stores `model` as JSON `{"id","providerID"}`; a plain string is kept as is.
const modelName = m => { try { const o = JSON.parse(m); return o?.id ? `${o.providerID ? o.providerID + '/' : ''}${o.id}` : String(m ?? ''); } catch { return String(m ?? ''); } };

// Every session (parent and child) as { session, parent, directory, agent, model, cost, tokens {in, out, cacheRead, cacheWrite}, createdMs, updatedMs }.
// null when the store or table is absent or unreadable (fail-open), so the caller can tell "no data" from "no sessions".
export async function sessionUsage(db = opencodeDbPath()) {
  if (!existsSync(db)) return null;
  let h;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    h = new DatabaseSync(db, { readOnly: true });
    return h.prepare(`SELECT ${COLUMNS} FROM session_v2`).all().map(r => ({
      session: r.id, parent: r.parent_id ?? null, directory: r.directory ?? '', agent: r.agent ?? null, model: modelName(r.model), cost: r.cost ?? 0,
      tokens: { in: r.tokens_input ?? 0, out: r.tokens_output ?? 0, cacheRead: r.tokens_cache_read ?? 0, cacheWrite: r.tokens_cache_write ?? 0 }, createdMs: r.time_created, updatedMs: r.time_updated ?? r.time_created,
    }));
  } catch { return null; } finally { try { h?.close(); } catch { /* ignore */ } }
}
