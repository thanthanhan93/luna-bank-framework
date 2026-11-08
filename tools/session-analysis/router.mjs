// 9router join: real cost and served model per transcript call.
// Key: timestamp within JOIN_MS and equal output tokens. Prompt tokens are not a key:
// non-Claude providers report about 2k more prompt tokens than the transcript usage.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const ROUTER_DB = process.env.SA_ROUTER_DB || join(homedir(), '.9router/db/data.sqlite');
export const JOIN_MS = Number(process.env.SA_JOIN_MS || 3000);

// Rows in [from-JOIN_MS, to+JOIN_MS]; null when the DB is absent or unreadable (fail-open: cost columns stay empty).
export async function loadRows(fromIso, toIso, db = ROUTER_DB) {
  if (!existsSync(db)) return null;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const h = new DatabaseSync(db, { readOnly: true });
    const lo = new Date(Date.parse(fromIso) - JOIN_MS).toISOString();
    const hi = new Date(Date.parse(toIso) + JOIN_MS).toISOString();
    const rows = h.prepare('select timestamp, provider, model, promptTokens, completionTokens, cost, tokens from usageHistory where timestamp between ? and ? order by timestamp').all(lo, hi);
    h.close();
    return rows.map(r => ({ t: Date.parse(r.timestamp), served: `${r.provider}/${r.model}`, out: r.completionTokens, cost: r.cost, prompt: r.promptTokens || 0, cached: cachedOf(r.tokens), used: false }));
  } catch {
    return null;
  }
}

// cached_tokens from the row's tokens JSON; 0 when absent or unparsable.
export function cachedOf(tokens) {
  try { return Number(JSON.parse(tokens || '{}').cached_tokens) || 0; } catch { return 0; }
}

// Match each call to the nearest unused row with equal output tokens inside JOIN_MS.
// Returns { cost, served: {name: n}, matched, unmatched, prompt, cached, cacheHit }; cacheHit = cached / prompt over matched rows, null when none matched.
export function join9(calls, rows) {
  const res = { cost: 0, served: {}, matched: 0, unmatched: 0, prompt: 0, cached: 0, cacheHit: null };
  if (!rows) { res.unmatched = calls.length; return res; }
  for (const c of calls) {
    const t = Date.parse(c.ts), out = c.usage.output_tokens || 0;
    let best = null;
    for (const r of rows) {
      if (r.used || r.out !== out) continue;
      const d = Math.abs(r.t - t);
      if (d <= JOIN_MS && (!best || d < best.d)) best = { r, d };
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
