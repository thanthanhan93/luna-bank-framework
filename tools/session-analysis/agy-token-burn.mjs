#!/usr/bin/env node
// Per-model token burn of Antigravity (agy) workers, read from the agy conversation DBs.
// usage: node tools/session-analysis/agy-token-burn.mjs [--since YYYY-MM-DD] [--dir <conversations>]
//
// Each conversation DB (`~/.gemini/antigravity-cli/conversations/<cascade-id>.db`) holds one
// worker session: `gen_metadata` carries one protobuf blob per model generation, and the
// `trajectory_metadata_blob` names the worktree. The token fields are protobuf varints, so
// ASCII extraction misses them; a varint walk recovers per-generation request context and
// output. Field mapping is decoded heuristically (no public schema), so totals are approximate.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const USAGE = 'usage: node tools/session-analysis/agy-token-burn.mjs [--since YYYY-MM-DD] [--dir <conversations>]';

// Default store of the agy CLI; env override follows the session-analysis SA_* convention.
const DEFAULT_DIR = join(homedir(), '.gemini/antigravity-cli/conversations');

// A protobuf field of wire type 0 (varint) or 2 (length-delimited) is visited in field order;
// unknown wire types end the walk. Depths are bounded so garbage cannot recurse forever.
export function walkFields(buf, cb, path = '', depth = 0) {
  if (depth > 8 || !buf || buf.length < 2) return;
  let i = 0;
  while (i < buf.length) {
    let key = 0, shift = 0, b;
    do { if (i >= buf.length) return; b = buf[i++]; key += (b & 0x7f) * Math.pow(2, shift); shift += 7; } while (b & 0x80);
    const field = key >> 3, wire = key & 7;
    if (wire === 0) {
      let v = 0, s2 = 0;
      do { if (i >= buf.length) return; b = buf[i++]; v += (b & 0x7f) * Math.pow(2, s2); s2 += 7; } while (b & 0x80);
      cb(path + field, v);
    } else if (wire === 2) {
      let len = 0, s2 = 0;
      do { if (i >= buf.length) return; b = buf[i++]; len += (b & 0x7f) * Math.pow(2, s2); s2 += 7; } while (b & 0x80);
      if (i + len > buf.length) return;
      walkFields(buf.subarray(i, i + len), cb, path + 'x.', depth + 1);
      i += len;
    } else if (wire === 5) i += 4;
    else if (wire === 1) i += 8;
    else return;
  }
}

const varint = (buf, i) => {
  let v = 0, shift = 0, b;
  do { if (i >= buf.length) return null; b = buf[i++]; v += (b & 0x7f) * Math.pow(2, shift); shift += 7; } while (b & 0x80);
  return v;
};

// Wire bytes for a length-delimited field: key (a full varint; fields above 15 need two
// bytes), length, payload.
function tagged(field, payload) {
  const key = Buffer.from(varintEncode((field << 3) | 2));
  const len = Buffer.from(varintEncode(payload.length));
  return Buffer.concat([key, len, Buffer.from(payload)]);
}

function varintEncode(v) {
  const out = [];
  do { let b = v & 0x7f; v = Math.floor(v / 128); if (v) b |= 0x80; out.push(b); } while (v);
  return out;
}

// Encode one gen_metadata blob the way the CLI does: an outer field 1 group holding a model
// string (field 34), a usage group (field 36) with context (field 1) and output (field 2).
function varintField(field, v) {
  return Buffer.concat([Buffer.from(varintEncode((field << 3) | 0)), Buffer.from(varintEncode(v))]);
}

export function genBlob(model, contextTokens, outputTokens) {
  const modelField = tagged(34, Buffer.from(model));
  const usage = tagged(36, Buffer.concat([
    varintField(1, contextTokens),
    varintField(2, outputTokens),
  ]));
  return Buffer.concat([tagged(1, modelField), usage]);
}

// One generation: model name from the blob's ASCII, request context = the largest field-1
// varint (grows monotonically across a session), output = the first field-2 varint.
// Paths match the exact field number (`/\.[12]$/`), so field 22 (a config limit in
// config-only rows, e.g. 1048576) is not mistaken for field 2.
export function decodeGeneration(buf) {
  let model = null, context = 0, output = 0;
  const text = buf.toString('latin1');
  const m = text.match(/gemini-4-([a-z]+)/);
  if (m) model = m[1];
  walkFields(buf, (k, v) => {
    if (v <= 500 || v >= 5e6) return;
    if (/\.[1]$/.test(k)) context = Math.max(context, v);
    if (/\.[2]$/.test(k) && !output) output = v;
  });
  return { model, context, output };
}

export function worktreeOf(blob) {
  const m = blob.toString('latin1').match(/worktrees\/([a-z0-9-]+)/);
  return m ? m[1] : '';
}

// Aggregate one conversation DB: per model, generations, prompt and output token sums.
export function dbBurn(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const per = new Map();
    for (const r of db.prepare('select data from gen_metadata order by idx').all()) {
      const g = decodeGeneration(Buffer.from(r.data));
      // config-only rows (limit values, no usage group) decode with output 0: not a generation
      if (!g.model || !g.output) continue;
      const a = per.get(g.model) || { gens: 0, prompt: 0, output: 0 };
      a.gens++; a.prompt += g.context; a.output += g.output;
      per.set(g.model, a);
    }
    return per;
  } finally { db.close(); }
}

export function burn(dir, since) {
  const out = new Map();
  let dbs = 0;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.db'))) {
    const p = join(dir, f);
    if (since && statSync(p).mtime < since) continue;
    let per; try { per = dbBurn(p); } catch { continue; } // fail-open: unreadable DB counts as zero
    dbs++;
    for (const [model, a] of per) {
      const t = out.get(model) || { gens: 0, prompt: 0, output: 0, dbs: new Set() };
      t.gens += a.gens; t.prompt += a.prompt; t.output += a.output; t.dbs.add(f);
      out.set(model, t);
    }
  }
  return { dbs, per: out };
}

export function render({ dbs, per }) {
  const L = [`DBs scanned: ${dbs}`, 'model      gens   ~prompt tokens   ~output tokens   DBs'];
  let tg = 0, tp = 0, to = 0;
  for (const [m, a] of [...per.entries()].sort((x, y) => y[1].prompt - x[1].prompt)) {
    tg += a.gens; tp += a.prompt; to += a.output;
    L.push(`${m.padEnd(10)} ${String(a.gens).padStart(4)}  ${String(a.prompt).padStart(14)}  ${String(a.output).padStart(14)}   ${a.dbs.size}`);
  }
  L.push(`${'TOTAL'.padEnd(10)} ${String(tg).padStart(4)}  ${String(tp).padStart(14)}  ${String(to).padStart(14)}`);
  L.push('semantics: prompt = field-1 max per gen (request context), output = field-2 first per gen; heuristically decoded, no public schema.');
  return L.join('\n');
}

async function main(argv) {
  const since = argv.includes('--since') ? new Date(argv[argv.indexOf('--since') + 1]) : null;
  const di = argv.indexOf('--dir');
  const dir = di >= 0 ? argv[di + 1] : (process.env.SA_AGY_CONVERSATIONS || DEFAULT_DIR);
  if (!argv.length || argv.includes('--help')) { console.error(USAGE); process.exit(2); }
  console.log(render(burn(dir, since && since < new Date(0) ? null : since)));
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
