// Token-cost helpers for the eval. est = ceil(chars/4), no tokenizer. usageOf reuses parseStream (one owner of the stream-json usage parser).
import { parseStream } from './curate-roles/run.mjs';

export const est = text => Math.ceil(String(text ?? '').length / 4);

export function usageOf(ev) {
  if (!ev) return { tok_in: null, tok_out: null, usd: null, turns: null };
  const s = parseStream(JSON.stringify(ev));
  return { tok_in: s.tokens_in, tok_out: s.tokens_out, usd: s.cost, turns: s.turns };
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

export const PROTOCOL_DIR = new URL('../protocol', import.meta.url).pathname;
const SEARCH_RE = /bank\.mjs\\?"?\s+search/;
const RETRIEVAL_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Bash']);

// gold path named in s: bank-relative suffix, so a match starts at string start or after a non-name char (/, quote, space).
const goldIn = (s, gold) => gold.find(g => { for (let i = s.indexOf(g); i >= 0; i = s.indexOf(g, i + 1)) if (i === 0 || !/[\w.-]/.test(s[i - 1])) return true; return false; });
const lines = t => String(t ?? '').split('\n');

// Retrieval units {tok, useful, named} from the INDEX text and the tool pairs; useful/total tokens of INDEX + knowledge retrieval.
export function usefulOf({ pairs, index }, gold) {
  const units = []; // {tok, useful, named}
  let scope = '';
  for (const line of lines(index)) {
    if (!line) continue;
    const h = /^## (.+)$/.exec(line);
    if (h) scope = h[1].trim();
    const row = /^- ([^:\s]+):/.exec(line);
    const useful = !!row && !line.startsWith('- knowledge/') && gold.includes(`knowledge/${scope}/${row[1]}.md`);
    units.push({ tok: est(line), useful, named: false });
  }
  const seen = new Set();
  for (const p of pairs ?? []) {
    if (!RETRIEVAL_TOOLS.has(p.name)) continue;
    const input = p.input ?? {};
    const js = JSON.stringify(input);
    const where = String(input.file_path ?? input.path ?? input.command ?? '');
    if (where.includes('/protocol/') || where.includes(PROTOCOL_DIR) || js.includes('/protocol/')) continue;
    const cmd = String(input.command ?? '');
    const isSearch = p.name === 'Bash' && (SEARCH_RE.test(cmd) || SEARCH_RE.test(js));
    const goldHit = goldIn(js.replace(/\\\//g, '/'), gold);
    if (!(js.includes('knowledge') || isSearch || js.includes('/docs/') || goldHit)) continue;
    const text = p.text ?? '';
    const whole = file => { // one whole-text unit; useful only on first read of a gold file
      const g = goldIn(file, gold);
      units.push({ tok: est(text), useful: !!g && !seen.has(g), named: !!g });
      if (g) seen.add(g);
    };
    if (p.name === 'Read') whole(String(input.file_path ?? ''));
    else if (p.name === 'Glob') units.push({ tok: est(text), useful: false, named: false });
    else if (p.name === 'Grep' || (p.name === 'Bash' && !isSearch && /\b(rg|grep)\b/.test(cmd))) {
      for (const l of lines(text)) { if (!l) continue; const g = goldIn(l, gold); units.push({ tok: est(l), useful: !!g, named: !!g }); }
    } else if (isSearch) {
      let block = null;
      const flush = () => { if (block) { const g = goldIn(block[0], gold); units.push({ tok: est(block.join('\n')), useful: !!g, named: !!g }); } block = null; };
      for (const l of lines(text)) {
        if (l.startsWith('# mode:')) { flush(); units.push({ tok: est(l), useful: false, named: false }); }
        else if (l && !/^\s/.test(l)) { flush(); block = [l]; }
        else if (block) block.push(l);
        else if (l) units.push({ tok: est(l), useful: false, named: false });
      }
      flush();
    } else if (p.name === 'Bash' && /\b(cat|head)\b/.test(cmd) && goldIn(cmd, gold)) whole(cmd);
    else units.push({ tok: est(text), useful: false, named: false });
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
  return { ...usageOf(result), ...usefulOf({ pairs, index }, gold ?? []), unmatched };
}

export function fmtCost(c) {
  if (!c) return 'cost=n/a';
  const useful = c.useful_pct == null ? 'n/a' : `${Math.round(c.useful_pct * 100)}%`;
  const usd = c.usd == null ? 'n/a' : c.usd.toFixed(3);
  return `in=${c.tok_in} out=${c.tok_out} usd=${usd} turns=${c.turns} ret=${c.ret_tok} useful=${useful} reached=${c.reached ?? 'n/a'}`;
}
