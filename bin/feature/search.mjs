// bank search: FTS5 (BM25) + ollama embeddings (cosine), merged by RRF. One SQLite file: $BANK/.cache/bank.db (rebuildable, self-gitignored).
import { readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { parse, FM_RE, bodyOf } from '../infra/frontmatter.mjs'; // same frontmatter parser as `context index`
import { knowledgeFiles, isInvalid, stripInvalidFacts } from '../entity/note.mjs';
export { knowledgeFiles }; // moved to the note entity; search tests import it from here
import { cacheRoot, dbPath, ensureCache } from '../entity/cache.mjs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { cfg } from '../infra/config.mjs';

const TOP_N = 20, RRF_K = 60, BATCH = 32, WINDOW = 2000, MIN_CHUNK = 200;
export const MIN_COS = 0.43; // noise filter for semantic-only hits; a note matched by FTS is never dropped by it. NOT a no-match guard: on the real bank bge-m3 positives p5 0.433 vs negatives p90 0.481, so it cannot separate them.
const embedModel = () => cfg('paths.embed_model');

// Default embed: ollama /api/embed, batched. Throws when unreachable, slow (timeoutMs total) or model missing.
async function ollamaEmbed(texts, { timeoutMs, model = embedModel() } = {}) {
  const host = cfg('paths.ollama_host').replace(/\/$/, '');
  const base = /^https?:\/\//.test(host) ? host : `http://${host}`;
  const h = (() => { try { return new URL(base).hostname; } catch { return ''; } })();
  if (!(h === 'localhost' || h === '[::1]' || /^127(\.\d{1,3}){3}$/.test(h))) throw Object.assign(new Error('OLLAMA_HOST not loopback'), { code: 'NOT_LOOPBACK' }); // ADR 0036: note text never leaves the machine
  const end = Date.now() + timeoutMs, out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const part = texts.slice(i, i + BATCH), left = end - Date.now();
    if (left <= 0) throw new Error('embed: timeout');
    const r = await fetch(`${base}/api/embed`, { method: 'POST', signal: AbortSignal.timeout(left), body: JSON.stringify({ model, input: part }) });
    if (!r.ok) throw new Error(`ollama ${r.status}`);
    const e = (await r.json()).embeddings;
    if (e?.length !== part.length) throw new Error('ollama: bad embeddings reply');
    out.push(...e);
  }
  return out;
}

function cosine(a, b) {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}

// OR of quoted terms: agent queries are bags of terms, BM25 ranks notes matching more/rarer terms first. Quoting neutralises FTS operators, `*`, `:`, parens; `jet-bq` becomes "jet" OR "bq".
// Mixed query (words with non-ASCII letters, plus ASCII words): a lowercase ASCII word that fits Vietnamese syllable shape counts as Vietnamese; OR only the remaining (English) words, the Vietnamese function words match too much. All words Vietnamese: return VI_ONLY (hybrid skips the FTS list; FTS-only ORs every word).
export const VI_ONLY = 'vi-only';
const SYLLABLE = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdghklmnprstvx])?(uye|uya|ieu|uoi|uou|oai|oay|oeo|uay|ia|ie|ua|uo|ai|ao|au|ay|eo|eu|iu|oa|oe|oi|ui|uy|ue|[aeiouy])(ch|ng|nh|c|m|n|p|t)?$/;
const TECH = new Set('git ui map api tag log app bot cli bin top pin hit chat sem'.split(' ')); // always English even when syllable-shaped
const wordsOf = q => String(q).match(/[\p{L}\p{N}]+/gu) || [], nonAscii = w => /[^\x00-\x7f]/.test(w);
const orAll = ws => ws.map(w => `"${w}"`).join(' OR ');
export const ftsQuery = q => {
  const ws = wordsOf(q), vi = ws.some(nonAscii);
  const en = ws.filter(w => !nonAscii(w) && !(vi && w === w.toLowerCase() && !TECH.has(w) && SYLLABLE.test(w)));
  if (en.length) return orAll(en.length < ws.length ? en : ws);
  return vi ? VI_ONLY : orAll(ws);
};

// False when the query has no usable term: empty, or only FTS operator words (AND OR NOT NEAR).
export const hasTerms = q => (String(q).match(/[\p{L}\p{N}]+/gu) || []).some(w => !/^(AND|OR|NOT|NEAR)$/.test(w));

// RRF over ranked path lists: sum 1/(60+rank), rank from 1.
export function rrf(lists) {
  const s = new Map();
  for (const l of lists) l.forEach((p, i) => s.set(p, (s.get(p) || 0) + 1 / (RRF_K + i + 1)));
  return [...s].sort((a, b) => b[1] - a[1]).map(([path, score]) => ({ path, score }));
}

const summaryOf = t => { const m = t.match(FM_RE); const s = m && m[1].match(/^summary:\s*(.*)$/m); return s ? s[1].trim().replace(/^["']|["']$/g, '') : ''; };
const oneLine = (s, n = 140) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const headOf = c => oneLine(bodyOf(c).split('\n').find(l => l.trim()) || '');
// Snippet from the body (frontmatter stripped): window around the first query word, else the first body line.
function snippetOf(bank, path, query) {
  let body; try { body = bodyOf(stripInvalidFacts(readFileSync(join(bank, path), 'utf8'))); } catch { return ''; }
  const low = body.toLowerCase();
  const at = Math.min(...(String(query).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).map(w => low.indexOf(w)).filter(i => i >= 0), Infinity);
  return at === Infinity ? headOf(body) : oneLine(body.slice(Math.max(0, at - 50)));
}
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

const isBusy = e => /locked|busy/i.test(e.message);
// Corrupt file or a stale dev schema (missing table/column): both are fixed by deleting the cache and rebuilding once.
const isCorrupt = e => /not a database|malformed|corrupt|no such (column|table)|no column named/i.test(e.message);
const NO_WRITE = /unable to open|readonly|read-only|EACCES|EPERM|EROFS|permission|disk I\/O/i;

const schema = db => db.exec(`CREATE TABLE IF NOT EXISTS notes(path TEXT PRIMARY KEY, hash TEXT, summary TEXT);
  CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(path UNINDEXED, summary, body, tokenize="porter unicode61 remove_diacritics 2");
  CREATE TABLE IF NOT EXISTS vecs(path TEXT, chunk INTEGER, model TEXT, dim INTEGER, vec BLOB, head TEXT, PRIMARY KEY(path, chunk))`);

// Opens the cache; when it cannot be written (read-only dir/file) uses an in-memory index for this call.
// First-open races (WAL switch, schema create on a fresh file) can return "locked" without honouring busy_timeout, so busy errors are retried for up to ~5 s.
function open(bank, warn) {
  for (let i = 0; ; i++) {
    try { return open1(bank, warn); }
    catch (e) { if (!isBusy(e) || i >= 50) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, cfg('timeouts.search_busy_retry_ms')); }
  }
}
function open1(bank, warn) {
  let db;
  try {
    ensureCache(bank, { swallow: true }); // a write failure is checked below
    db = new DatabaseSync(dbPath(bank));
    db.exec(`PRAGMA busy_timeout=${cfg('timeouts.sqlite_busy_ms')}`); db.exec('PRAGMA journal_mode=WAL'); schema(db);
    db.exec('BEGIN IMMEDIATE'); db.exec('COMMIT'); // write probe
  } catch (e) {
    try { db?.close(); } catch { /* ignore */ }
    if (isCorrupt(e) || isBusy(e) || !NO_WRITE.test(e.message)) throw e;
    warn(`bank: search: cache not writable (${e.message}); using an in-memory index for this call`);
    db = new DatabaseSync(':memory:'); schema(db);
  }
  return db;
}

const tx = (db, fn) => { db.exec('BEGIN IMMEDIATE'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

// Content-hash sync of notes + fts; one transaction per note.
function syncNotes(db, bank) {
  const have = new Map(db.prepare('SELECT path, hash FROM notes').all().map(r => [r.path, r.hash]));
  const seen = new Set();
  for (const f of knowledgeFiles(bank)) {
    const path = join('knowledge', f);
    let text; try { text = readFileSync(join(bank, path), 'utf8'); } catch { continue; }
    if (isInvalid(parse(text).fm)) continue; // invalidated: not indexed, and dropped below if it was
    const rawBody = bodyOf(text).trim();
    const indexedText = stripInvalidFacts(text);
    const liveBody = bodyOf(indexedText).replace(/^#{1,6}\s.*$/gm, '').trim();
    if (rawBody && !liveBody) continue; // all facts invalidated: exclude from FTS, notes, and vecs
    seen.add(path);
    const hash = createHash('sha1').update(text).digest('hex');
    if (have.get(path) === hash) continue;
    const summary = summaryOf(text);
    tx(db, () => { // body is the whole file, so frontmatter `source:` and `summary:` are searchable too
      db.prepare('DELETE FROM fts WHERE path=?').run(path); db.prepare('DELETE FROM vecs WHERE path=?').run(path);
      db.prepare('INSERT INTO fts(path, summary, body) VALUES(?,?,?)').run(path, summary, indexedText);
      db.prepare('INSERT OR REPLACE INTO notes(path, hash, summary) VALUES(?,?,?)').run(path, hash, summary);
    });
  }
  for (const p of have.keys()) if (!seen.has(p)) tx(db, () => { for (const t of ['fts', 'notes', 'vecs']) db.prepare(`DELETE FROM ${t} WHERE path=?`).run(p); });
}

// Embed notes lacking vectors (all chunks of a note land in one transaction); model change drops other-model vectors first.
// Stops at the first embed failure; the rest is retried on the next call.
// Notes whose chunks are all empty (whitespace only) get no vectors; their paths are added to `empty` so they do not count as "not embedded".
async function syncVecs(db, bank, embed, model, empty = new Set()) {
  const stored = db.prepare('SELECT dim FROM vecs WHERE model=? LIMIT 1').get(model)?.dim;
  tx(db, () => db.prepare('DELETE FROM vecs WHERE model<>?').run(model));
  const todo = db.prepare('SELECT path FROM notes WHERE path NOT IN (SELECT path FROM vecs)').all().map(r => r.path);
  let group = [], size = 0;
  const flush = async () => {
    if (!group.length) return;
    const vs = await embed(group.flatMap(g => g.chunks));
    const dim = stored ?? vs[0].length;
    if (vs.some(v => v.length !== dim)) throw new Error('embed: dimension mismatch');
    let o = 0;
    for (const g of group) {
      const mine = vs.slice(o, o += g.chunks.length);
      tx(db, () => mine.forEach((v, c) => db.prepare('INSERT OR REPLACE INTO vecs(path, chunk, model, dim, vec, head) VALUES(?,?,?,?,?,?)').run(g.path, c, model, v.length, vecBlob(v), headOf(g.chunks[c]))));
    }
    group = []; size = 0;
  };
  for (const p of todo) {
    let text; try { text = readFileSync(join(bank, p), 'utf8'); } catch { continue; }
    const chunks = chunkNote(stripInvalidFacts(text)); if (!chunks.length) { empty.add(p); continue; }
    if (size && size + chunks.length > BATCH) await flush();
    group.push({ path: p, chunks }); size += chunks.length;
  }
  await flush();
}

// Rejects non-array replies, wrong count, and null / empty / non-finite vectors.
const checked = embed => async (texts, o) => {
  const vs = await embed(texts, o);
  if (!Array.isArray(vs) || vs.length !== texts.length || vs.some(v => !(Array.isArray(v) || ArrayBuffer.isView(v)) || !v.length || Array.prototype.some.call(v, x => typeof x !== 'number' || !Number.isFinite(x)))) throw new Error('embed: invalid vectors');
  if (vs.length && vs.some(v => v.length !== vs[0].length)) throw new Error('embed: dimension mismatch');
  return vs;
};

const budgetError = () => Object.assign(new Error('embed budget spent'), { code: 'BUDGET' });
// Wrap embed with one shared time budget: each call gets the remaining time, and is abandoned when it runs out.
const budgeted = (embed, model, ms) => {
  const end = Date.now() + ms;
  return async texts => {
    const left = end - Date.now(); if (left <= 0) throw budgetError();
    let t; const timer = new Promise((_, rej) => { t = setTimeout(() => rej(budgetError()), left); });
    try { return await Promise.race([embed(texts, { timeoutMs: left, model }), timer]); } finally { clearTimeout(t); }
  };
};

async function run(bank, query, { k, mode, embed, model, warn, budgetMs }) {
  const db = open(bank, warn);
  try {
    try { syncNotes(db, bank); } catch (e) { if (!isBusy(e)) throw e; warn(`bank: search: index busy (${e.message}); using existing index`); }
    const fq = ftsQuery(query); if (!fq || !hasTerms(query)) return { mode, status: '', hits: [] };
    const q = fq === VI_ONLY ? orAll(wordsOf(query)) : fq;
    const summaries = new Map(db.prepare('SELECT path, summary FROM notes').all().map(r => [r.path, r.summary]));
    let sem = null, status = ''; const empty = new Set();
    if (mode !== 'fts') {
      const emb = budgeted(checked(embed), model, budgetMs);
      try {
        const [qv] = await emb([String(query)]); // query first: it counts in the budget and must not starve
        const storedDim = db.prepare('SELECT dim FROM vecs WHERE model=? LIMIT 1').get(model)?.dim;
        if (storedDim !== undefined && qv.length !== storedDim) throw new Error('embed: dimension mismatch');
        try { await syncVecs(db, bank, emb, model, empty); }
        catch (e) { if (isCorrupt(e) || /dimension mismatch/.test(e.message)) throw e; warn(`bank: search: embedding stopped (${e.message}); notes not yet embedded are retried next call`); }
        sem = new Map();
        for (const r of db.prepare('SELECT path, dim, vec, head FROM vecs WHERE model=?').all(model)) {
          if (r.dim !== qv.length) throw new Error('embed: dimension mismatch');
          const cos = cosine(qv, blobVec(r.vec)); if (cos > (sem.get(r.path)?.cos ?? -2)) sem.set(r.path, { cos, head: r.head });
        }
        const missing = db.prepare('SELECT path FROM notes WHERE path NOT IN (SELECT path FROM vecs WHERE model=?)').all(model).filter(r => !empty.has(r.path)).length;
        if (missing) status = `${mode} (partial index: ${missing} notes not embedded)`;
      } catch (e) {
        if (isCorrupt(e)) throw e;
        warn(`bank: search: embeddings unavailable (${e.message}); keyword only`); mode = 'fts'; sem = null; status = `fts-only (${e.code === 'NOT_LOOPBACK' ? e.message : `embeddings unavailable: ${e.message}`})`;
      }
    }
    const skipFts = fq === VI_ONLY && mode === 'hybrid' && sem;
    const fmap = new Map(mode === 'sem' || skipFts ? [] : db.prepare("SELECT path, bm25(fts, 0, 5, 1) r, 0 s FROM fts WHERE fts MATCH ? ORDER BY r LIMIT ?").all(q, TOP_N).map(r => [r.path, { bm25: -r.r, snippet: '' }]));
    // semantic list: the cosine floor only filters hits that FTS did not match
    const semList = sem ? [...sem].filter(([p, v]) => v.cos >= MIN_COS).sort((a, b) => b[1].cos - a[1].cos).slice(0, TOP_N).map(x => x[0]) : [];
    const inSem = new Set(semList);
    const ranked = mode === 'sem' ? semList.map(path => ({ path, score: sem.get(path).cos }))
      : mode === 'fts' ? [...fmap].map(([path, v]) => ({ path, score: v.bm25 }))
      : rrf([[...fmap.keys()], semList]);
    const hits = ranked.slice(0, k).map(h => {
      const f = fmap.get(h.path), v = sem?.get(h.path);
      const o = { path: h.path, via: f && inSem.has(h.path) ? 'fts+sem' : f ? 'fts' : 'sem', score: h.score, summary: oneLine(summaries.get(h.path), 1e4) };
      if (v) o.cos = v.cos;
      if (f) o.bm25 = f.bm25;
      o.snippet = f ? snippetOf(bank, h.path, query) : oneLine(v?.head);
      return o;
    });
    return { mode, status, hits };
  } finally { db.close(); }
}

// Corrupt or stale-schema cache: delete and retry once.
async function withRebuild(bank, warn, fn) {
  try { return await fn(); }
  catch (e) {
    if (!isCorrupt(e)) throw e;
    warn('bank: search: cache corrupt or outdated; rebuilding');
    for (const f of ['bank.db', 'bank.db-wal', 'bank.db-shm']) rmSync(join(cacheRoot(bank), f), { force: true });
    return fn();
  }
}

// searchFull(bankDir, query, { k=5, mode='hybrid'|'fts'|'sem', embed=ollamaEmbed, model, warn, budgetMs })
//   -> { mode (actual, after fallback), status ('' normally; 'fts-only (reason)' or 'hybrid (partial index: N notes not embedded)' when degraded), hits: [{path, via:'fts'|'sem'|'fts+sem', score, summary, snippet, cos?, bm25?}] }
// cos = best chunk cosine (when semantic ran); bm25 = BM25 score, higher is better (when FTS matched).
// embed(texts: string[], { timeoutMs, model }) -> Promise<number[][]>. If it throws or returns invalid vectors, falls back to FTS only and calls warn(message).
export async function searchFull(bank, query, { k = 5, mode = 'hybrid', embed = ollamaEmbed, model = embedModel(), warn = m => console.error(m), budgetMs = cfg('timeouts.embed_budget_ms') } = {}) {
  const o = { k, mode, embed, model, warn, budgetMs };
  return withRebuild(bank, warn, () => run(bank, query, o));
}
export const search = async (bank, query, opts) => (await searchFull(bank, query, opts)).hits;

// Full index with no embed budget (`bank search --index`). Embedding failure warns; FTS stays indexed.
export async function indexAll(bank, { embed = ollamaEmbed, model = embedModel(), warn = m => console.error(m) } = {}) {
  return withRebuild(bank, warn, async () => {
    const db = open(bank, warn);
    try {
      syncNotes(db, bank);
      const emb = checked(embed);
      try { await syncVecs(db, bank, t => emb(t, { timeoutMs: cfg('timeouts.embed_index_ms'), model }), model); }
      catch (e) { if (isCorrupt(e)) throw e; warn(`bank: search: embedding stopped (${e.message}); rerun --index to retry`); }
      return { notes: db.prepare('SELECT count(*) n FROM notes').get().n, chunks: db.prepare('SELECT count(*) n FROM vecs WHERE model=?').get(model).n };
    } finally { db.close(); }
  });
}

// Plain output: optional `# mode: ...` line, then per hit `path<TAB>via<TAB>strength<TAB>summary` and an indented `  > snippet`.
// strength = `cos=0.612` (best-chunk cosine) when via includes sem, else `bm25=4.31`. `# no matches` when empty. RRF score only in --json.
const strength = h => h.via.includes('sem') && h.cos !== undefined ? `cos=${h.cos.toFixed(3)}` : `bm25=${Math.abs(h.bm25).toFixed(2)}`;
export const formatPlain = ({ status, hits }) => [
  ...(status ? [`# mode: ${status}`] : []),
  ...(hits.length ? hits.flatMap(h => [`${h.path}\t${h.via}\t${strength(h)}\t${h.summary}`, `  > ${h.snippet}`]) : ['# no matches']),
].join('\n');

// `bank search ...`: argument parse, bank check, output and error mapping. Returns the exit code; a usage error exits 0, an unexpected error 2.
export async function searchMain([sub, ...rest]) {
  const a = [sub, ...rest].filter(x => x !== undefined), ki = a.indexOf('--k');
  let k = 5;
  if (ki >= 0) { const v = a[ki + 1]; if (/^\d+$/.test(v ?? '') && +v >= 1) k = +v; else console.error(`bank: search: --k needs an integer >= 1 (got ${v ?? 'nothing'}); using 5`); }
  const q = a.filter((x, i) => !x.startsWith('--') && !(ki >= 0 && i === ki + 1)).join(' ');
  const mode = a.includes('--fts-only') ? 'fts' : a.includes('--sem-only') ? 'sem' : 'hybrid';
  if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
  try {
    if (a.includes('--index')) { const r = await indexAll(BANK); console.log(`indexed ${r.notes} notes, ${r.chunks} chunks embedded`); return 0; }
    if (!hasTerms(q)) { console.error('usage: bank.mjs search <terms...> [--k N] [--fts-only|--sem-only] [--json] | search --index (exit 0 on usage error, 2 on unexpected error)'); return 0; } // like log-close: usage error exits 0
    const r = await searchFull(BANK, q, { k, mode });
    if (a.includes('--json')) console.log(JSON.stringify({ mode: r.mode, status: r.status, results: r.hits }));
    else console.log(formatPlain(r));
  } catch (e) { console.error(`bank: search: ${e.message}`); return 2; }
  return 0;
}
