// 9router usage rules, one owner: the db path, the `usageHistory` read, the request-to-message join and the per-day rate.
// Leaf: node: builtins, time.mjs and cc-usage.mjs. Importers: bin/cost-ingest.mjs, bin/cost-report.mjs, tools/session-audit.mjs (routerDb).
// 9router is optional: a missing or unreadable db reads as no requests, and USD shows n/a.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { today } from './time.mjs';
import { modelFamily } from './cc-usage.mjs';

export const routerDb = (env = process.env) => join(env.HOME || homedir(), '.9router', 'db', 'data.sqlite');
export const JOIN_MS = 120000, NEAR_MS = 30000, JOIN_PROMPT = 2500, RATE_DAYS = 7;

// Requests since `sinceIso`: {ms, model, p, c, cost}. p = promptTokens (includes cache reads and writes), c = completionTokens.
export async function readRouter(file, sinceIso = '') {
  if (!file || !existsSync(file)) return null;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db.prepare('SELECT timestamp t, model, promptTokens p, completionTokens c, cost FROM usageHistory WHERE timestamp >= ? ORDER BY timestamp').all(sinceIso)
        .map(r => ({ ms: Date.parse(r.t), model: r.model, p: r.p || 0, c: r.c || 0, cost: r.cost || 0 }));
    } finally { db.close(); }
  } catch { return null; }
}

// Index for joinRouter: completionTokens -> requests.
export function byOutput(reqs) {
  const m = new Map();
  for (const r of reqs || []) (m.get(r.c) || m.set(r.c, []).get(r.c)).push(r);
  return m;
}

// The 9router request of one transcript message, or null: same completion tokens and an exact prompt within JOIN_MS, or a prompt
// within JOIN_PROMPT (Gemini: the transcript counts 2,000 more) within NEAR_MS; the exact prompt wins, then the smallest gap, then
// the nearest time. `taken` (a Set the caller keeps per transcript) stops two messages of one transcript taking one request; across
// transcripts the join is stateless, so an incremental re-parse of one file joins the same way it did before.
export function joinRouter(msg, idx, taken = new Set()) {
  let best = null, bk = null;
  for (const r of idx.get(msg.out) || []) {
    const dt = Math.abs(r.ms - msg.ms), dp = Math.abs(r.p - msg.prompt);
    if (dt > (dp ? NEAR_MS : JOIN_MS) || dp > JOIN_PROMPT || taken.has(r)) continue;
    const k = [dp, dt];
    if (!bk || k[0] < bk[0] || (k[0] === bk[0] && k[1] < bk[1])) { best = r; bk = k; }
  }
  if (best) taken.add(best);
  return best;
}

// Family a fallback rate is pooled over: modelFamily(), plus `gemini-<version>-<name>-<variant>` without its variant, so transcript names
// (`gemini-3.8-flash-n`, `gemini-4-argon-trial`) meet 9router names (`gemini-3.8-flash-medium`, `gemini-4-argon-high`).
export const priceFamily = m => /^gemini-[^-]+-[^-]+-[a-z]+$/.test(m || '') ? m.replace(/-[a-z]+$/, '') : modelFamily(m);

// USD per token of one model family on one day, pooled over the RATE_DAYS days ending that day; null when there was no traffic.
// days: [{day, model, cost, tokens}] (usd-day rows); family as priceFamily() returns it.
export function rateOf(days, family, day, fam = priceFamily) {
  const lo = new Date(day + 'T00:00:00'); lo.setDate(lo.getDate() - (RATE_DAYS - 1));
  const from = today(lo);
  let cost = 0, tok = 0;
  for (const d of days) if (d.day >= from && d.day <= day && fam(d.model) === family) { cost += d.cost; tok += d.tokens; }
  return tok ? cost / tok : null;
}
