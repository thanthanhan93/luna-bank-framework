// Token-cost helpers for the eval. est = ceil(chars/4), no tokenizer. usageOf reuses parseStream (one owner of the stream-json usage parser).
import { parseStream } from './curate-roles/run.mjs';

export const est = text => Math.ceil(String(text ?? '').length / 4);

export function usageOf(ev) {
  if (!ev) return { tok_in: null, tok_out: null, usd: null, turns: null };
  const s = parseStream(JSON.stringify(ev));
  return { tok_in: s.tokens_in, tok_out: s.tokens_out, usd: s.cost, turns: s.turns };
}
