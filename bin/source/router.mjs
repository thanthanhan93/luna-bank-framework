// 9router SQLite usageHistory reader and transcript-to-router joiner. Used by: bin/source/session-analysis.mjs, bin/feature/audit-session-cost.mjs, bin/feature/live-session-cost.mjs.
// Key: timestamp within JOIN_MS and equal output tokens. Prompt tokens are not a key:
// non-Claude providers report about 2k more prompt tokens than the transcript usage.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../infra/config.mjs';

export const routerDir = () => cfg('paths.router_dir') || join(homedir(), '.9router');
const defaultRouterDb = () => cfg('paths.router_db') || join(routerDir(), 'db', 'data.sqlite');

export async function loadRows(fromIso, toIso, db = defaultRouterDb()) {
  if (!existsSync(db)) return null;
  const joinMs = cfg('timeouts.router_join_ms');
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const h = new DatabaseSync(db, { readOnly: true });
    const lo = new Date(Date.parse(fromIso) - joinMs).toISOString();
    const hi = new Date(Date.parse(toIso) + joinMs).toISOString();
    const rows = h.prepare('select timestamp, provider, model, promptTokens, completionTokens, cost, tokens from usageHistory where timestamp between ? and ? order by timestamp').all(lo, hi);
    h.close();
    return rows.map(r => ({ t: Date.parse(/** @type {string} */ (r.timestamp)), served: `${r.provider}/${r.model}`, out: r.completionTokens, cost: r.cost, prompt: r.promptTokens || 0, cached: cachedOf(r.tokens), used: false }));
  } catch {
    return null;
  }
}

export function cachedOf(tokens) {
  try { return Number(JSON.parse(tokens || '{}').cached_tokens) || 0; } catch { return 0; }
}

/** @type {WeakMap<object[], { count: number, byOut: Map<unknown, any[]> }>} */
const rowsByOut = new WeakMap();

/** @param {any[]} rows */
function indexByOut(rows) {
  const hit = rowsByOut.get(rows);
  if (hit && hit.count === rows.length) return hit.byOut;
  const byOut = new Map();
  for (const r of rows) {
    const list = byOut.get(r.out);
    if (list) list.push(r);
    else byOut.set(r.out, [r]);
  }
  rowsByOut.set(rows, { count: rows.length, byOut });
  return byOut;
}

export function join9(calls, rows) {
  const res = { cost: 0, served: {}, matched: 0, unmatched: 0, prompt: 0, cached: 0, cacheHit: null };
  if (!rows) { res.unmatched = calls.length; return res; }
  const joinMs = cfg('timeouts.router_join_ms');
  for (const c of calls) {
    const t = Date.parse(c.ts), out = c.usage.output_tokens || 0;
    let best = null;
    for (const r of indexByOut(rows).get(out) ?? []) {
      if (r.used) continue;
      const d = Math.abs(r.t - t);
      if (d <= joinMs && (!best || d < best.d)) best = { r, d };
    }
    if (!best) { res.unmatched++; continue; }
    best.r.used = true;
    res.matched++;
    res.cost += best.r.cost || 0;
    res.served[best.r.served] = (res.served[best.r.served] || 0) + 1;
    res.prompt += best.r.prompt || 0;
    res.cached += best.r.cached || 0;
  }
  if (res.prompt) res.cacheHit = res.cached / res.prompt;
  return res;
}
