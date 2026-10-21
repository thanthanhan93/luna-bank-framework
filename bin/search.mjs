// bank search: FTS5 (BM25) + ollama embeddings (cosine), merged by RRF. One SQLite file: $BANK/.cache/bank.db (rebuildable, self-gitignored).
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const TOP_N = 20, RRF_K = 60, BATCH = 32, CLIP = 4000;
export const embedModel = () => process.env.BANK_EMBED_MODEL || 'bge-m3';

// Default embed: ollama /api/embed, batched. Throws when unreachable, slow or model missing.
export async function ollamaEmbed(texts, model = embedModel()) {
  const host = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const base = /^https?:\/\//.test(host) ? host : `http://${host}`;
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const part = texts.slice(i, i + BATCH);
    const r = await fetch(`${base}/api/embed`, { method: 'POST', signal: AbortSignal.timeout(60000), body: JSON.stringify({ model, input: part.map(t => t.slice(0, CLIP)) }) });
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

function open(bank) {
  mkdirSync(join(bank, '.cache'), { recursive: true }); writeFileSync(join(bank, '.cache', '.gitignore'), '*\n');
  const db = new DatabaseSync(join(bank, '.cache', 'bank.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS notes(path TEXT PRIMARY KEY, hash TEXT, summary TEXT);
    CREATE TABLE IF NOT EXISTS vecs(path TEXT PRIMARY KEY, model TEXT, dim INTEGER, vec BLOB);
    CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(path UNINDEXED, summary, body, tokenize="porter unicode61 remove_diacritics 2")`);
  return db;
}

const tx = (db, fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

// Content-hash sync of notes + fts; one transaction per note. Returns path -> text for changed notes only.
function syncNotes(db, bank) {
  const have = new Map(db.prepare('SELECT path, hash FROM notes').all().map(r => [r.path, r.hash]));
  const changed = new Map(), seen = new Set();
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
    changed.set(path, text);
  }
  for (const p of have.keys()) if (!seen.has(p)) tx(db, () => { for (const t of ['fts', 'notes', 'vecs']) db.prepare(`DELETE FROM ${t} WHERE path=?`).run(p); });
  return changed;
}

// Embed notes lacking a vector for `model`; model change drops all other-model vectors first.
async function syncVecs(db, bank, embed, model) {
  db.prepare('DELETE FROM vecs WHERE model<>?').run(model);
  const todo = db.prepare('SELECT path FROM notes WHERE path NOT IN (SELECT path FROM vecs)').all().map(r => r.path);
  for (let i = 0; i < todo.length; i += BATCH) {
    const part = todo.slice(i, i + BATCH);
    const vs = await embed(part.map(p => readFileSync(join(bank, p), 'utf8')));
    if (vs?.length !== part.length) throw new Error('embed: bad reply');
    part.forEach((p, j) => tx(db, () => db.prepare('INSERT OR REPLACE INTO vecs VALUES(?,?,?,?)').run(p, model, vs[j].length, vecBlob(vs[j]))));
  }
}

// search(bankDir, query, { k=5, mode='hybrid'|'fts'|'sem', embed=ollamaEmbed, model, warn }) -> [{path, summary, score}]
// embed(texts: string[]) -> Promise<number[][]>. If it throws, falls back to FTS only and calls warn(message).
export async function search(bank, query, { k = 5, mode = 'hybrid', embed = ollamaEmbed, model = embedModel(), warn = m => console.error(m) } = {}) {
  const db = open(bank);
  try {
    syncNotes(db, bank);
    const q = ftsQuery(query); if (!q) return [];
    const sum = new Map(db.prepare('SELECT path, summary FROM notes').all().map(r => [r.path, r.summary]));
    const fts = () => db.prepare('SELECT path, bm25(fts, 0, 5, 1) r FROM fts WHERE fts MATCH ? ORDER BY r LIMIT ?').all(q, TOP_N).map(r => ({ path: r.path, score: -r.r }));
    let sem = [];
    if (mode !== 'fts') {
      try {
        await syncVecs(db, bank, embed, model);
        const [qv] = await embed([String(query)]);
        sem = db.prepare('SELECT path, dim, vec FROM vecs WHERE model=?').all(model).filter(r => r.dim === qv.length)
          .map(r => ({ path: r.path, score: cosine(qv, blobVec(r.vec)) })).sort((a, b) => b.score - a.score).slice(0, TOP_N);
      } catch (e) { warn(`bank: search: embeddings unavailable (${e.message}); keyword only`); mode = 'fts'; }
    }
    const hits = mode === 'sem' ? sem : mode === 'fts' ? fts() : rrf([fts().map(h => h.path), sem.map(h => h.path)]);
    return hits.slice(0, k).map(h => ({ path: h.path, summary: sum.get(h.path) || '', score: h.score }));
  } finally { db.close(); }
}
