// agy usage source: tokens, model, agent and user inputs per session, read from antigravity-cli brain transcripts and conversation_summaries.db. Used by: bin/feature/audit/audit-session-cost.mjs, bin/feature/audit/collect/orca-run.mjs, bin/feature/live/live-context-fill.mjs.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cfg } from '../infra/config.mjs';
import { memoByStat, statKey } from '../infra/fs.mjs';
import { hourBuckets } from '../infra/time.mjs';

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

function stepCost(s, top, table) {
  const p = priceFor(s.model || top, table);
  return p ? (s.in * p.input + s.cacheRead * p.cached + s.out * p.output) / 1e6 : null;
}

function estimateCost(steps, top, table) {
  let total = 0;
  for (const s of steps) {
    const c = stepCost(s, top, table);
    if (c === null) return null;
    total += c;
  }
  return total;
}

function parseTranscript(raw) {
  const steps = [];
  let lastMs = null;
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    let ms = null;
    if (step.created_at) {
      const t = Date.parse(step.created_at);
      if (Number.isFinite(t)) {
        ms = t;
        if (lastMs === null || t > lastMs) lastMs = t;
      }
    }
    steps.push({
      ms,
      model: typeof step.model === 'string' && step.model ? step.model : '',
      in: Number(step.input_tokens || 0),
      out: Number(step.output_tokens || 0),
      cacheRead: Number(step.cache_read_tokens || 0),
    });
  }
  if (lastMs === null) return null;
  return { steps, lastMs };
}

/** @type {Map<string, { mtimeMs: number, size: number, parsed: ReturnType<typeof parseTranscript> }>} */
const parsedByFile = new Map();

async function readTranscript(file, table, sinceMs) {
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
  const inWindow = t.steps.filter(s => (s.ms === null ? sinceMs <= 0 : s.ms >= sinceMs));
  const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
  const models = new Map();
  let firstMs = null;
  const priced = [];
  for (const s of inWindow) {
    if (s.ms !== null && (firstMs === null || s.ms < firstMs)) firstMs = s.ms;
    if (s.model) models.set(s.model, (models.get(s.model) || 0) + 1);
    tokens.in += s.in;
    tokens.out += s.out;
    tokens.cacheRead += s.cacheRead;
    if (s.in > 0 || s.out > 0 || s.cacheRead > 0) priced.push(s);
  }
  const model = topModel(models);
  /** @type {Array<[number, number, number]>} */
  const events = [];
  for (const s of priced) {
    if (s.ms !== null) events.push([s.ms, stepCost(s, model, table) ?? 0, s.in + s.out + s.cacheRead]);
  }
  return { model, cost: estimateCost(priced, model, table), costEstimated: true, tokens, firstMs, lastMs: t.lastMs, buckets: hourBuckets(events) };
}

/** @type {Map<string, { key: string, value: any }>} */
const summariesCache = new Map();

async function readSummaries(dbPath) {
  const files = [dbPath, `${dbPath}-wal`, `${dbPath}-shm`];
  const key = files.map(statKey).join('|');
  const hit = summariesCache.get(dbPath);
  if (hit && hit.key === key) return hit.value;
  const rows = await copyAndReadSummaries(dbPath);
  if (rows) summariesCache.set(dbPath, { key, value: rows });
  return rows;
}

async function copyAndReadSummaries(dbPath) {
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

export async function sessionUsage(dir = agyDir(), sinceMs = 0) {
  const dbPath = join(dir, 'conversation_summaries.db');
  if (!existsSync(dir) || !existsSync(dbPath)) return null;
  const rows = await readSummaries(dbPath);
  if (!rows) return null;
  const table = priceTable();
  const out = [];
  for (const r of rows) {
    const t = await readTranscript(join(dir, 'brain', r.conversation_id, '.system_generated', 'logs', 'transcript_full.jsonl'), table, sinceMs);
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
      firstMs: t.firstMs,
      lastMs: t.lastMs,
      buckets: t.buckets,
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

/** @type {Map<string, { key: string, value: number[] }>} */
const stepSeriesCache = new Map();

/** @param {string} file @returns {number[]} */
function stepContextSeriesOf(file) {
  let raw = '';
  try { raw = readFileSync(file, 'utf8'); } catch { return []; }
  /** @type {number[]} */
  const series = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    let step;
    try { step = JSON.parse(line); } catch { continue; }
    const total = Number(step?.input_tokens || 0) + Number(step?.cache_read_tokens || 0);
    if (total > 0) series.push(total);
  }
  return series;
}

/**
 * Read per-step context tokens (input_tokens + cache_read_tokens) per agy session, one entry per step with tokens.
 * agy transcripts carry no compaction record.
 *
 * @param {string[]} sessionIds
 * @param {string} [dir]
 * @returns {Map<string, number[]>}
 */
export function stepContextSeries(sessionIds, dir = agyDir()) {
  /** @type {Map<string, number[]>} */
  const out = new Map();
  if (!dir || !existsSync(dir)) return out;
  for (const id of new Set(sessionIds)) {
    if (typeof id !== 'string' || !AGY_SESSION_ID_RE.test(id)) continue;
    const file = join(dir, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl');
    if (!existsSync(file)) continue;
    const series = memoByStat(stepSeriesCache, file, [file], () => stepContextSeriesOf(file), { max: cfg('serve.stat_memo_small_max_count') });
    if (series.length) out.set(id, series);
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
  return new Map([...stepContextSeries(sessionIds, dir)].map(([sid, series]) => [sid, /** @type {number} */ (series.at(-1))]));
}
