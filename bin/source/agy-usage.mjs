// agy usage source: tokens, model, agent and user inputs per session, read from antigravity-cli brain transcripts and conversation_summaries.db. Used by: bin/feature/audit/audit-session-cost.mjs, bin/feature/audit/collect/orca-run.mjs, bin/feature/live/live-context-fill.mjs.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cfg } from '../infra/config.mjs';

export const agyDir = () => cfg('paths.agy_dir') || join(homedir(), '.gemini', 'antigravity-cli');

function parseDirectory(urisJson) {
  try {
    const uris = JSON.parse(urisJson);
    const first = Array.isArray(uris) ? uris[0] : null;
    if (typeof first !== 'string' || !first) return '';
    return first.startsWith('file://') ? fileURLToPath(first) : first;
  } catch { return ''; }
}

function topModel(counts) {
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

function priceTable() {
  try {
    const parsed = JSON.parse(cfg('audit.agy_price_table'));
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function priceFor(model, table) {
  if (!model) return null;
  return table.find(entry => typeof entry?.pattern === 'string' && matchesGlob(model, entry.pattern)) ?? null;
}

function estimateCost(steps, top, table) {
  let total = 0;
  for (const s of steps) {
    const p = priceFor(s.model || top, table);
    if (!p) return null;
    total += (s.in * p.input + s.cacheRead * p.cached + s.out * p.output) / 1e6;
  }
  return total;
}

function parseTranscript(raw) {
  const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
  const models = new Map();
  const steps = [];
  let lastMs = null;
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    if (step.created_at) {
      const ms = Date.parse(step.created_at);
      if (Number.isFinite(ms) && (lastMs === null || ms > lastMs)) lastMs = ms;
    }
    const model = typeof step.model === 'string' && step.model ? step.model : '';
    if (model) models.set(model, (models.get(model) || 0) + 1);
    const input = Number(step.input_tokens || 0);
    const output = Number(step.output_tokens || 0);
    const cacheRead = Number(step.cache_read_tokens || 0);
    tokens.in += input;
    tokens.out += output;
    tokens.cacheRead += cacheRead;
    if (input > 0 || output > 0 || cacheRead > 0) steps.push({ model, in: input, out: output, cacheRead });
  }
  if (lastMs === null) return null;
  return { model: topModel(models), tokens, steps, lastMs };
}

/** @type {Map<string, { mtimeMs: number, size: number, parsed: ReturnType<typeof parseTranscript> }>} */
const parsedByFile = new Map();

async function readTranscript(file, table) {
  let st;
  try { st = await stat(file); } catch { return null; }
  let hit = parsedByFile.get(file);
  if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
    let raw;
    try { raw = await readFile(file, 'utf8'); } catch { return null; }
    hit = { mtimeMs: st.mtimeMs, size: st.size, parsed: parseTranscript(raw) };
    parsedByFile.set(file, hit);
  }
  const t = hit.parsed;
  if (!t) return null;
  return { model: t.model, cost: estimateCost(t.steps, t.model, table), costEstimated: true, tokens: { ...t.tokens }, lastMs: t.lastMs };
}

async function readSummaries(dbPath) {
  const copyDir = mkdtempSync(join(tmpdir(), 'agy-usage-'));
  const copyDb = join(copyDir, 'conversation_summaries.db');
  let h;
  try {
    copyFileSync(dbPath, copyDb);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, copyDb + suffix);
    }
    const { DatabaseSync } = await import('node:sqlite');
    h = new DatabaseSync(copyDb, { readOnly: true });
    return h.prepare('SELECT conversation_id, workspace_uris, parent_conversation_id, agent_name FROM conversation_summaries').all();
  } catch { return null; } finally {
    try { h?.close(); } catch {}
    try { rmSync(copyDir, { recursive: true, force: true }); } catch {}
  }
}

export async function sessionUsage(dir = agyDir()) {
  const dbPath = join(dir, 'conversation_summaries.db');
  if (!existsSync(dir) || !existsSync(dbPath)) return null;
  const rows = await readSummaries(dbPath);
  if (!rows) return null;
  const table = priceTable();
  const out = [];
  for (const r of rows) {
    const t = await readTranscript(join(dir, 'brain', r.conversation_id, '.system_generated', 'logs', 'transcript_full.jsonl'), table);
    if (!t) continue;
    out.push({
      session: r.conversation_id,
      parent: r.parent_conversation_id || null,
      directory: parseDirectory(r.workspace_uris),
      agent: r.agent_name || null,
      model: t.model,
      cost: t.cost,
      costEstimated: t.costEstimated,
      tokens: t.tokens,
      lastMs: t.lastMs,
    });
  }
  return out;
}

const AGY_SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

export function userMessagesBySession(sessionIds, dir = agyDir()) {
  const out = new Map();
  if (!dir || !existsSync(dir)) return out;
  for (const id of new Set(sessionIds)) {
    if (typeof id !== 'string' || !AGY_SESSION_ID_RE.test(id)) continue;
    const logsDir = join(dir, 'brain', id, '.system_generated', 'logs');
    const file = existsSync(join(logsDir, 'transcript.jsonl')) ? join(logsDir, 'transcript.jsonl') : join(logsDir, 'transcript_full.jsonl');
    if (!existsSync(file)) continue;
    let raw = '';
    try { raw = readFileSync(file, 'utf8'); } catch { continue; }
    const msgs = [];
    for (const line of raw.split('\n')) {
      if (!line.includes('USER_INPUT')) continue;
      let step;
      try { step = JSON.parse(line); } catch { continue; }
      if (step?.type !== 'USER_INPUT') continue;
      const ms = Date.parse(step.created_at);
      if (Number.isFinite(ms)) msgs.push({ ms, text: String(step.content ?? '') });
    }
    out.set(id, msgs);
  }
  return out;
}

/**
 * Read last step context tokens (input_tokens + cache_read_tokens) per agy session.
 *
 * @param {string[]} sessionIds
 * @param {string} [dir]
 * @returns {Map<string, number>}
 */
export function lastStepContext(sessionIds, dir = agyDir()) {
  /** @type {Map<string, number>} */
  const out = new Map();
  if (!dir || !existsSync(dir)) return out;
  for (const id of new Set(sessionIds)) {
    if (typeof id !== 'string' || !AGY_SESSION_ID_RE.test(id)) continue;
    const file = join(dir, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl');
    if (!existsSync(file)) continue;
    let raw = '';
    try { raw = readFileSync(file, 'utf8'); } catch { continue; }
    let lastTokens = 0;
    for (const line of raw.split('\n')) {
      if (!line) continue;
      let step;
      try { step = JSON.parse(line); } catch { continue; }
      const total = Number(step?.input_tokens || 0) + Number(step?.cache_read_tokens || 0);
      if (total > 0) lastTokens = total;
    }
    if (lastTokens > 0) out.set(id, lastTokens);
  }
  return out;
}
