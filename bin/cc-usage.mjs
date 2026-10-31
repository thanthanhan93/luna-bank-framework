// Claude Code usage rules, one owner: transcript layout (projects dir, subagent dir), per-message usage dedup, `claude -p` json result usage, agent labels.
// Leaf, node: builtins only. Importers: bin/stub-claude.mjs, bin/cost-ingest.mjs, bin/curate-bg-agent.mjs, bin/cost-report.mjs, tools/session-audit.mjs.
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';

export const projectsDir = (env = process.env) => join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude'), 'projects');
// Subagent (Agent/Task) transcripts live beside the main one: <stem>/subagents/agent-<id>.jsonl (+ agent-<id>.meta.json with agentType).
export const subagentDir = transcript => join(dirname(transcript), basename(transcript).replace(/\.jsonl$/, ''), 'subagents');

// One API message is written as several records (one per content block) that repeat its usage; streamed records grow.
// So: one entry per message.id, max of each counter. `i` = index of the message's first record.
export function usageByMessage(records, keep = () => true) {
  const by = new Map();
  records.forEach((r, i) => {
    const m = r?.message;
    if (m?.role !== 'assistant' || !m.id || !m.usage || !keep(r)) return;
    const u = m.usage;
    let e = by.get(m.id);
    if (!e) by.set(m.id, e = { model: m.model || '?', input: 0, cw: 0, cr: 0, out: 0, i });
    e.input = Math.max(e.input, u.input_tokens || 0);
    e.cw = Math.max(e.cw, u.cache_creation_input_tokens || 0);
    e.cr = Math.max(e.cr, u.cache_read_input_tokens || 0);
    e.out = Math.max(e.out, u.output_tokens || 0);
  });
  return by;
}

// `claude -p --output-format json` result -> tokens, usd and the model that cost the most (modelUsage keys).
export function resultUsage(r) {
  const u = r?.usage || {}, mu = Object.entries(r?.modelUsage || {});
  const model = mu.length ? mu.sort((a, b) => (b[1]?.costUSD || 0) - (a[1]?.costUSD || 0))[0][0] : '?';
  return { model, input: u.input_tokens || 0, cw: u.cache_creation_input_tokens || 0, cr: u.cache_read_input_tokens || 0, out: u.output_tokens || 0, usd: typeof r?.total_cost_usd === 'number' ? r.total_cost_usd : null };
}

// Plugin agents carry a `<plugin>:` prefix; `luna-bank:critic` and `critic` are the same reviewer.
export const agentLabel = t => t ? String(t).replace(/^[\w.-]+:/, '') : '?';

// Model family: `claude-haiku-5-5` (transcripts, 9router) and `haiku` (the `--model` a background call requests) are one family, for
// the report's model rows and the fallback price.
// Variants (`claude-opus-5-5-low`, `claude-opus-4-6-thinking`) and other vendors stay as written: their prices differ.
export const modelFamily = m => (String(m || '?').match(/^(?:claude-(opus|sonnet|haiku)-\d+-\d+(?:-\d{8})?|(opus|sonnet|haiku))$/) || []).slice(1).find(Boolean) || String(m || '?');
