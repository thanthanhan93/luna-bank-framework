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
