// Token-cost helpers for the eval. est = ceil(chars/4), no tokenizer. resultUsage is the one owner of the stream-json result-event usage fields (curate-roles/run.mjs and curate-pilot/run.mjs import it; bin/guards.mjs keeps its own context-size sum because bin/ must not import from eval/).
import { PROTOCOL_DIR } from './repo.mjs';

export const est = text => Math.ceil(String(text ?? '').length / 4);
const lines = t => String(t ?? '').split('\n');

// Size of a text: bytes and est. meanSize: rounded mean of both over many texts (zeros for none).
export const size = s => ({ bytes: Buffer.byteLength(s), est: est(s) });
export const meanSize = texts => {
  const z = texts.map(size), mean = f => z.length ? Math.round(z.reduce((a, r) => a + r[f], 0) / z.length) : 0;
  return { bytes: mean('bytes'), est: mean('est') };
};

// Usage fields of a stream-json `result` event (null/absent event -> zero tokens, null cost, is_error true).
export function resultUsage(res) {
  const u = res?.usage || {};
  return { usage: u, cost: res?.total_cost_usd ?? null, duration_ms: res?.duration_ms ?? null, turns: res?.num_turns ?? null,
    tokens_in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), tokens_out: u.output_tokens || 0,
    is_error: res ? !!res.is_error : true, permission_denials: res?.permission_denials ?? [] };
}

const textOf = c => Array.isArray(c) ? c.filter(b => b?.type === 'text').map(b => b.text ?? '').join('\n') : String(c ?? '');

// Pair each assistant tool_use with its tool_result (any event's message.content[]); a tool_use without a result counts in unmatched.
export function pairResults(events) {
  const blocks = ev => Array.isArray(ev?.message?.content) ? ev.message.content : [];
  const results = new Map();
  for (const ev of events) for (const b of blocks(ev)) if (b?.type === 'tool_result') results.set(b.tool_use_id, b);
  const pairs = []; let unmatched = 0;
  for (const ev of events) {
    if (ev?.type !== 'assistant') continue;
    for (const b of blocks(ev)) {
      if (b?.type !== 'tool_use') continue;
      const r = results.get(b.id);
      if (r) pairs.push({ id: b.id, name: b.name, input: b.input, text: textOf(r.content) });
      else unmatched++;
    }
  }
  return { pairs, unmatched };
}

const SEARCH_RE = /bank\.mjs"?\s+search/;
const RETRIEVAL_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Bash']);

// gold path named in s: bank-relative suffix. A match starts at string start or after a non-name char (/, quote, space) and ends at string end or before a non-name char (`a.md:3:`, quote, space), not before [\w-] or `.`+word (a.md.bak, a.md2, a.md-old).
const goldIn = (s, gold) => gold.find(g => {
  for (let i = s.indexOf(g); i >= 0; i = s.indexOf(g, i + 1)) {
    const e = i + g.length, next = s[e] ?? '';
    if ((i === 0 || !/[\w.-]/.test(s[i - 1])) && !/[\w-]/.test(next) && !(next === '.' && /\w/.test(s[e + 1] ?? ''))) return true;
  }
  return false;
});

// The one Unit constructor: tok = est(text); useful = counts as useful tokens; named = names a gold file (reaching it).
const unit = (text, useful = false, named = false) => ({ tok: est(text), useful, named });
const goldUnit = (text, gold, probe = text) => { const g = goldIn(probe, gold); return unit(text, !!g, !!g); };

// INDEX text -> one entry per non-empty line {line, isRow, collapsed, scope, notes}. Rows are `- name: summary` under `## scope`, or a collapsed `- knowledge/<scope>: N notes (a, b)` line (notes cut at a clipped `…`).
export function parseIndex(text) {
  let scope = '';
  return lines(text).filter(Boolean).map(line => {
    const h = /^## (.+)$/.exec(line);
    if (h) scope = h[1].trim();
    const col = /^- knowledge\/([^:\s]+): \d+ notes \((.*)$/.exec(line);
    if (col) { const names = col[2].replace(/\)$/, '').split(', '); return { line, isRow: true, collapsed: true, scope: col[1], notes: line.endsWith('…') ? names.slice(0, -1) : names }; }
    const row = /^- ([^:\s]+):/.exec(line);
    return { line, isRow: !!row, collapsed: false, scope, notes: row ? [row[1]] : [] };
  });
}

// `bank search` plain output -> { status: '#' lines, stray: indented lines before any hit, hits: [{head: path line, text: path line + its indented snippet lines}] }.
export function parseSearchHits(text) {
  const status = [], stray = [], hits = []; let open = null;
  for (const l of lines(text)) {
    if (!l) continue;
    if (l.startsWith('#')) { status.push(l); open = null; }
    else if (/^\s/.test(l)) { if (open) open.text += '\n' + l; else stray.push(l); }
    else hits.push(open = { head: l, text: l });
  }
  return { status, stray, hits };
}

// One unit per search hit; useful when the hit's path line names a gold file.
export const usefulOfHits = (hits, gold) => hits.map(h => goldUnit(h.text, gold, h.head));

// Cost of one search result: tok = est of the full output text the agent reads; useful_tok = tokens of the hit blocks that name a gold file (0 when no gold).
export const hitCost = (hits, text, gold) => ({ tok: est(text), useful_tok: gold.length ? usefulOfHits(hits, gold).reduce((a, u) => a + (u.useful ? u.tok : 0), 0) : 0 });

// What one retrieval tool call is: read (Read, or cat/head of a gold file) | search (bank search) | grep (Grep, rg, grep) | other.
function kindOf(name, cmd, gold) {
  if (name === 'Read') return 'read';
  if (name === 'Grep') return 'grep';
  if (name !== 'Bash') return 'other';
  if (SEARCH_RE.test(cmd)) return 'search';
  if (/(?:^|[|&;])\s*(?:rg|grep)\b/.test(cmd)) return 'grep';
  return /\b(cat|head)\b/.test(cmd) && goldIn(cmd, gold) ? 'read' : 'other';
}

// Retrieval units {tok, useful, named} from the INDEX text and the tool pairs; useful/total tokens of INDEX + knowledge retrieval.
export function usefulOf({ pairs, index }, gold) {
  const units = [];
  for (const e of parseIndex(index)) units.push(unit(e.line, e.isRow && !e.collapsed && gold.includes(`knowledge/${e.scope}/${e.notes[0]}.md`)));
  const seen = new Set();
  for (const p of pairs ?? []) {
    if (!RETRIEVAL_TOOLS.has(p.name)) continue;
    const input = p.input ?? {};
    const cmd = String(input.command ?? '');
    if (String(input.file_path ?? input.path ?? cmd).includes(PROTOCOL_DIR)) continue; // the framework's own protocol files, not bank retrieval
    const kind = kindOf(p.name, cmd, gold), js = JSON.stringify(input);
    if (!(js.includes('knowledge') || kind === 'search' || js.includes('/docs/') || goldIn(js.replace(/\\\//g, '/'), gold))) continue;
    const text = p.text ?? '';
    if (kind === 'read') { // one whole-text unit; useful only on first read of a gold file
      const g = goldIn(p.name === 'Read' ? String(input.file_path ?? '') : cmd, gold);
      units.push(unit(text, !!g && !seen.has(g), !!g));
      if (g) seen.add(g);
    } else if (kind === 'grep') for (const l of lines(text)) { if (l) units.push(goldUnit(l, gold)); }
    else if (kind === 'search') {
      const { status, stray, hits } = parseSearchHits(text);
      for (const l of [...status, ...stray]) units.push(unit(l));
      units.push(...usefulOfHits(hits, gold));
    } else units.push(unit(text));
  }
  const ret_tok = units.reduce((a, u) => a + u.tok, 0);
  const useful_tok = units.reduce((a, u) => a + (u.useful ? u.tok : 0), 0);
  if (!gold.length) return { ret_tok, useful_tok, useful_pct: null, reached: null };
  // index-row usefulness is not reaching: only Read/cat/search/rg units that name a gold file
  const reached = pairs?.length && units.some(u => u.named) ? 1 : 0;
  return { ret_tok, useful_tok, useful_pct: ret_tok ? useful_tok / ret_tok : 0, reached };
}

// Cost of one run: usage of the last result event + retrieval tokens (INDEX + knowledge tool results) vs gold.
export function costOf({ events, index, gold }) {
  const result = [...events].reverse().find(e => e?.type === 'result');
  const { pairs, unmatched } = pairResults(events);
  const u = result ? resultUsage(result) : null; // public key names tok_in/tok_out/usd/turns; all null without a result event
  const usage = { tok_in: u?.tokens_in ?? null, tok_out: u?.tokens_out ?? null, usd: u?.cost ?? null, turns: u?.turns ?? null };
  return { ...usage, ...usefulOf({ pairs, index }, gold ?? []), unmatched };
}

export function fmtCost(c) {
  if (!c) return 'cost=n/a';
  const na = v => v ?? 'n/a';
  const useful = c.useful_pct == null ? 'n/a' : `${Math.round(c.useful_pct * 100)}%`;
  const usd = c.usd == null ? 'n/a' : c.usd.toFixed(3);
  return `in=${na(c.tok_in)} out=${na(c.tok_out)} usd=${usd} turns=${na(c.turns)} ret=${c.ret_tok} useful=${useful} reached=${na(c.reached)}${c.unmatched > 0 ? ` unmatched=${c.unmatched}` : ''}`;
}
