// Session transcript waste and phase signals. Used by: bin/source/session-analysis.mjs, tools/session-analysis/session-analysis.mjs, bin/feature/audit-session-cost.mjs, bin/feature/audit-session-telemetry.mjs.
import { cfg } from '../infra/config.mjs';

const REWRITE_MIN = Number(process.env.SA_REWRITE_MIN || 40000);
const RERUN_WINDOW = Number(process.env.SA_RERUN_WINDOW || 5);
export const HIGH_CTX = cfg('context.high_ctx_tokens');
const CHARS_PER_TOKEN = 4;
const WAIT_CMD = /^\s*(?:sleep\b|ls\b|\/bin\/ls\b|git (?:status|log|fetch)\b|gh(?:-axi)? (?:pr|run) (?:view|checks|list)\b|wc\b|cat\b|tail\b|head\b)/;

const ctxOf = u => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);

// One model call per message id. A message is written as several chunks; only the last
// carries the final output_tokens, so the last chunk wins (input and cache fields are equal on all).
export function calls(records) {
  const seen = new Map();
  for (const e of records) {
    if (e.type !== 'assistant' || !e.message?.usage) continue;
    seen.set(e.message.id || e.uuid, { ts: e.timestamp, model: e.message.model, usage: e.message.usage });
  }
  return [...seen.values()];
}

function toolUses(records) {
  const out = [];
  for (const e of records) if (e.type === 'assistant') for (const c of e.message?.content || []) if (c.type === 'tool_use') out.push(c);
  return out;
}

export function reruns(uses) {
  let recent = [], edited = false, n = 0;
  for (const c of uses) {
    if (c.name === 'Edit' || c.name === 'Write' || c.name === 'NotebookEdit') { edited = true; continue; }
    if (c.name !== 'Bash') continue;
    const cmd = String(c.input?.command || '').trim();
    const body = cmd.replace(/^cd [^\n&;]*(?:&&|;|\n)\s*/, '');
    if (!edited && recent.includes(cmd) && !WAIT_CMD.test(body)) n++;
    recent = [cmd, ...recent].slice(0, RERUN_WINDOW);
    edited = false;
  }
  return n;
}

export function rereads(uses) {
  const per = {};
  for (const c of uses) if (c.name === 'Read' && c.input?.file_path) per[c.input.file_path] = (per[c.input.file_path] || 0) + 1;
  const reads = Object.values(per).reduce((a, b) => a + b, 0);
  const [topFile, topCount] = Object.entries(per).sort((a, b) => b[1] - a[1])[0] || [null, 0];
  return { reads, files: Object.keys(per).length, topFile, topCount };
}

export function toolErrors(records) {
  let n = 0;
  for (const e of records) if (e.type === 'user' && Array.isArray(e.message?.content))
    for (const c of e.message.content) if (c.type === 'tool_result' && c.is_error) n++;
  return n;
}

export function stoppedIds(records) {
  return toolUses(records).filter(c => c.name === 'TaskStop' && c.input?.task_id).map(c => String(c.input.task_id));
}

export function compacts(records) {
  return records.filter(e => e.compactMetadata).length;
}

export function agentOutput(records) {
  const ids = new Set(toolUses(records).filter(c => c.name === 'Agent' || c.name === 'Task').map(c => c.id));
  let n = 0, chars = 0;
  for (const e of records) if (e.type === 'user' && Array.isArray(e.message?.content))
    for (const c of e.message.content) if (c.type === 'tool_result' && ids.has(c.tool_use_id)) {
      n++;
      const v = c.content;
      chars += typeof v === 'string' ? v.length : Array.isArray(v) ? v.reduce((s, x) => s + (typeof x.text === 'string' ? x.text.length : 0), 0) : 0;
    }
  return { reports: n, tokens: Math.round(chars / CHARS_PER_TOKEN) };
}

export function analyse(records) {
  const cs = calls(records);
  const uses = toolUses(records);
  let cumulative = 0, cacheRead = 0, rewrites = 0, rewriteTokens = 0, maxCtx = 0, output = 0, highCalls = 0, highTokens = 0;
  const models = {};
  for (const c of cs) {
    const ctx = ctxOf(c.usage);
    cumulative += ctx;
    cacheRead += c.usage.cache_read_input_tokens || 0;
    output += c.usage.output_tokens || 0;
    if (ctx > maxCtx) maxCtx = ctx;
    if (ctx > HIGH_CTX) { highCalls++; highTokens += ctx; }
    const cw = c.usage.cache_creation_input_tokens || 0;
    if (cw > REWRITE_MIN) { rewrites++; rewriteTokens += cw; }
    models[c.model] = (models[c.model] || 0) + 1;
  }
  return {
    calls: cs.length,
    cumulative,
    maxCtx,
    output,
    cacheHit: cumulative ? cacheRead / cumulative : 0,
    rewrites,
    rewriteTokens,
    rereads: rereads(uses),
    reruns: reruns(uses),
    toolCalls: uses.length,
    toolErrors: toolErrors(records),
    highCalls,
    highTokens,
    compacts: compacts(records),
    agentOutput: agentOutput(records),
    transcriptModels: models,
    firstPrompt: firstPrompt(records),
  };
}

export function phaseOf(meta) {
  if (!meta) return 'main';
  const t = String(meta.agentType || ''), d = String(meta.description || '');
  if (/plan|option/i.test(d)) return 'plan';
  if (/implementer/.test(t) || /^(implement|fix)\b/i.test(d)) return 'implement';
  if (/review/i.test(d)) return 'review';
  if (/probe|smoke|verify|test/i.test(d)) return 'verify';
  return 'other';
}

export function byPhase(agents) {
  const g = {};
  for (const a of agents) {
    const p = (g[a.phase] ??= { phase: a.phase, agents: 0, cost: 0, topCost: 0, maxCtx: 0, highCalls: 0, toolErrors: 0, toolCalls: 0, topReread: 0 });
    p.agents++;
    p.cost += a.router.cost;
    p.topCost = Math.max(p.topCost, a.router.cost);
    p.maxCtx = Math.max(p.maxCtx, a.maxCtx);
    p.highCalls += a.highCalls;
    p.toolErrors += a.toolErrors;
    p.toolCalls += a.toolCalls;
    p.topReread = Math.max(p.topReread, a.rereads.topCount);
  }
  return Object.values(g).sort((a, b) => b.cost - a.cost);
}

function firstPrompt(records) {
  for (const e of records) {
    if (e.type !== 'user') continue;
    const c = e.message?.content;
    const t = typeof c === 'string' ? c : Array.isArray(c) ? c.find(x => x.type === 'text')?.text : null;
    if (t) return t.replace(/\s+/g, ' ').slice(0, 80);
  }
  return '';
}
