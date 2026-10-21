// bank search: FTS5 (BM25) + ollama embeddings (cosine), merged by RRF. One SQLite file: $BANK/.cache/bank.db (rebuildable, self-gitignored).
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const TOP_N = 20, RRF_K = 60, BATCH = 32, CLIP = 4000, WINDOW = 2000, MIN_CHUNK = 200, SCHEMA = 2;
export const MIN_COS = 0.43; // vector hits below this cosine are dropped; bge-m3 on real bank: positives min 0.411 p5 0.433, nonsense max 0.35-0.475
const BUDGET_MS = 5000; // total embedding time per search call; BANK_EMBED_BUDGET_MS overrides
export const embedModel = () => process.env.BANK_EMBED_MODEL || 'bge-m3';

// Default embed: ollama /api/embed, batched. Throws when unreachable, slow (timeoutMs total) or model missing.
export async function ollamaEmbed(texts, { timeoutMs = 60000, model = embedModel() } = {}) {
  const host = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const base = /^https?:\/\//.test(host) ? host : `http://${host}`;
  const end = Date.now() + timeoutMs, out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const part = texts.slice(i, i + BATCH), left = end - Date.now();
    if (left <= 0) throw new Error('embed: timeout');
    const r = await fetch(`${base}/api/embed`, { method: 'POST', signal: AbortSignal.timeout(left), body: JSON.stringify({ model, input: part.map(t => t.slice(0, CLIP)) }) });
    if (!r.ok) throw new Error(`ollama ${r.status}`);
    const e = (await r.json()).embeddings;
    if (e?.length !== part.length) throw new Error('ollama: bad embeddings reply');
    out.push(...e);
  }
  return out;
}

export function cosine(a, b) {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}

// OR of quoted terms: agent queries are bags of terms, BM25 ranks notes matching more/rarer terms first. Quoting neutralises FTS operators, `*`, `:`, parens; `jet-bq` becomes "jet" OR "bq".
export const ftsQuery = q => (String(q).match(/[\p{L}\p{N}]+/gu) || []).map(w => `"${w}"`).join(' OR ');

// RRF over ranked path lists: sum 1/(60+rank), rank from 1.
export function rrf(lists) {
  const s = new Map();
  for (const l of lists) l.forEach((p, i) => s.set(p, (s.get(p) || 0) + 1 / (RRF_K + i + 1)));
  return [...s].sort((a, b) => b[1] - a[1]).map(([path, score]) => ({ path, score }));
}

const knowledgeFiles = bank => { const d = join(bank, 'knowledge'); return existsSync(d) ? readdirSync(d, { recursive: true }).filter(f => f.endsWith('.md')).sort() : []; };
const summaryOf = t => { const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/); const s = m && m[1].match(/^summary:\s*(.*)$/m); return s ? s[1].trim().replace(/^["']|["']$/g, '') : ''; };
const vecBlob = v => new Uint8Array(Float32Array.from(v).buffer);
const blobVec = b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

// Chunks: split at markdown headings (frontmatter stays with the first), merge tiny sections, cut long ones into WINDOW-char windows.
export function chunkNote(text) {
  const secs = [];
  for (const line of text.split('\n')) {
    if (/^#{1,6}\s/.test(line) && secs.length) secs.push(line); else if (secs.length) secs[secs.length - 1] += '\n' + line; else secs.push(line);
  }
  const merged = [];
  for (const sec of secs) { if (merged.length && merged[merged.length - 1].length < MIN_CHUNK) merged[merged.length - 1] += '\n' + sec; else merged.push(sec); }
  const out = [];
  for (const m of merged) { if (m.length <= WINDOW) out.push(m); else for (let i = 0; i < m.length; i += WINDOW) out.push(m.slice(i, i + WINDOW)); }
  return out.filter(c => c.trim());
}

function open(bank) {
  mkdirSync(join(bank, '.cache'), { recursive: true }); writeFileSync(join(bank, '.cache', '.gitignore'), '*\n');
  const db = new DatabaseSync(join(bank, '.cache', 'bank.db'));
  try {
    db.exec('PRAGMA busy_timeout=5000'); db.exec('PRAGMA journal_mode=WAL');
    db.exec(`CREATE TABLE IF NOT EXISTS notes(path TEXT PRIMARY KEY, hash TEXT, summary TEXT);
      CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(path UNINDEXED, summary, body, tokenize="porter unicode61 remove_diacritics 2")`);
    if (db.prepare('PRAGMA user_version').get().user_version !== SCHEMA) { // old caches: vecs are per note, now per chunk
      db.exec('BEGIN IMMEDIATE'); db.exec('DROP TABLE IF EXISTS vecs');
      db.exec('CREATE TABLE vecs(path TEXT, chunk INTEGER, model TEXT, dim INTEGER, vec BLOB, PRIMARY KEY(path, chunk))'); db.exec(`PRAGMA user_version=${SCHEMA}`); db.exec('COMMIT');
    }
  } catch (e) { db.close(); throw e; }
  return db;
}

const tx = (db, fn) => { db.exec('BEGIN IMMEDIATE'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
const isBusy = e => /locked|busy/i.test(e.message);
const isCorrupt = e => /not a database|malformed|corrupt/i.test(e.message);

// Content-hash sync of notes + fts; one transaction per note.
function syncNotes(db, bank) {
  const have = new Map(db.prepare('SELECT path, hash FROM notes').all().map(r => [r.path, r.hash]));
  const seen = new Set();
  for (const f of knowledgeFiles(bank)) {
    const path = join('knowledge', f); seen.add(path);
    let text; try { text = readFileSync(join(bank, path), 'utf8'); } catch { continue; }
    const hash = createHash('sha1').update(text).digest('hex');
    if (have.get(path) === hash) continue;
    const summary = summaryOf(text);
    tx(db, () => { // body is the whole file, so frontmatter `source:` and `summary:` are searchable too
      db.prepare('DELETE FROM fts WHERE path=?').run(path); db.prepare('DELETE FROM vecs WHERE path=?').run(path);
      db.prepare('INSERT INTO fts(path, summary, body) VALUES(?,?,?)').run(path, summary, text);
      db.prepare('INSERT OR REPLACE INTO notes(path, hash, summary) VALUES(?,?,?)').run(path, hash, summary);
    });
  }
  for (const p of have.keys()) if (!seen.has(p)) tx(db, () => { for (const t of ['fts', 'notes', 'vecs']) db.prepare(`DELETE FROM ${t} WHERE path=?`).run(p); });
}

// Embed notes lacking vectors (all chunks of a note land in one transaction); model change drops other-model vectors first.
// Stops at the first embed failure; the rest is retried on the next call.
async function syncVecs(db, bank, embed, model) {
  tx(db, () => db.prepare('DELETE FROM vecs WHERE model<>?').run(model));
  const todo = db.prepare('SELECT path FROM notes WHERE path NOT IN (SELECT path FROM vecs)').all().map(r => r.path);
  let group = [], size = 0;
  const flush = async () => {
    if (!group.length) return;
    const vs = await embed(group.flatMap(g => g.chunks));
    if (vs?.length !== group.reduce((n, g) => n + g.chunks.length, 0)) throw new Error('embed: bad reply');
    let o = 0;
    for (const g of group) {
      const mine = vs.slice(o, o += g.chunks.length);
      tx(db, () => mine.forEach((v, c) => db.prepare('INSERT OR REPLACE INTO vecs VALUES(?,?,?,?,?)').run(g.path, c, model, v.length, vecBlob(v))));
    }
    group = []; size = 0;
  };
  for (const p of todo) {
    let text; try { text = readFileSync(join(bank, p), 'utf8'); } catch { continue; }
    const chunks = chunkNote(text); if (!chunks.length) continue;
    if (size && size + chunks.length > BATCH) await flush();
    group.push({ path: p, chunks }); size += chunks.length;
  }
  await flush();
}

class Budget extends Error {}
// Wrap embed with one shared time budget: each call gets the remaining time, and is abandoned when it runs out.
const budgeted = (embed, model, ms) => {
  const end = Date.now() + ms;
  return async texts => {
    const left = end - Date.now(); if (left <= 0) throw new Budget('embed budget spent');
    let t; const timer = new Promise((_, rej) => { t = setTimeout(() => rej(new Budget('embed budget spent')), left); });
    try { return await Promise.race([embed(texts, { timeoutMs: left, model }), timer]); } finally { clearTimeout(t); }
  };
};

async function run(bank, query, { k, mode, embed, model, warn, budgetMs }) {
  const db = open(bank);
  try {
    try { syncNotes(db, bank); } catch (e) { if (!isBusy(e)) throw e; warn(`bank: search: index busy (${e.message}); using existing index`); }
    const q = ftsQuery(query); if (!q) return { mode, hits: [] };
    const sum = new Map(db.prepare('SELECT path, summary FROM notes').all().map(r => [r.path, r.summary]));
    const fts = () => db.prepare('SELECT path, bm25(fts, 0, 5, 1) r FROM fts WHERE fts MATCH ? ORDER BY r LIMIT ?').all(q, TOP_N).map(r => ({ path: r.path, score: -r.r }));
    let sem = [];
    if (mode !== 'fts') {
      const emb = budgeted(embed, model, budgetMs);
      try {
        const [qv] = await emb([String(query)]); // query first: it counts in the budget and must not starve
        try { await syncVecs(db, bank, emb, model); }
        catch (e) { warn(`bank: search: embedding stopped (${e.message}); notes not yet embedded are retried next call`); }
        const best = new Map();
        for (const r of db.prepare('SELECT path, dim, vec FROM vecs WHERE model=?').all(model)) {
          if (r.dim !== qv.length) continue;
          const c = cosine(qv, blobVec(r.vec)); if (c > (best.get(r.path) ?? -2)) best.set(r.path, c);
        }
        sem = [...best].map(([path, score]) => ({ path, score })).filter(h => h.score >= MIN_COS).sort((a, b) => b.score - a.score).slice(0, TOP_N);
      } catch (e) { warn(`bank: search: embeddings unavailable (${e.message}); keyword only`); mode = 'fts'; }
    }
    const hits = mode === 'sem' ? sem : mode === 'fts' ? fts() : rrf([fts().map(h => h.path), sem.map(h => h.path)]);
    return { mode, hits: hits.slice(0, k).map(h => ({ path: h.path, summary: sum.get(h.path) || '', score: h.score })) };
  } finally { db.close(); }
}

// searchFull(bankDir, query, { k=5, mode='hybrid'|'fts'|'sem', embed=ollamaEmbed, model, warn, budgetMs }) -> { mode (actual, after fallback), hits: [{path, summary, score}] }
// embed(texts: string[], { timeoutMs, model }) -> Promise<number[][]>. If it throws, falls back to FTS only and calls warn(message).
export async function searchFull(bank, query, { k = 5, mode = 'hybrid', embed = ollamaEmbed, model = embedModel(), warn = m => console.error(m), budgetMs = +process.env.BANK_EMBED_BUDGET_MS || BUDGET_MS } = {}) {
  const o = { k, mode, embed, model, warn, budgetMs };
  try { return await run(bank, query, o); }
  catch (e) {
    if (!isCorrupt(e)) throw e;
    warn('bank: search: cache corrupt; rebuilding');
    for (const f of ['bank.db', 'bank.db-wal', 'bank.db-shm']) rmSync(join(bank, '.cache', f), { force: true });
    return run(bank, query, o);
  }
}
export const search = async (bank, query, opts) => (await searchFull(bank, query, opts)).hits;
