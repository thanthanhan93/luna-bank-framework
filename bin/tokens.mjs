// Token cost estimate: the one owner of the bytes-per-token divisor and the `~Nt` tag format.
// Leaf, zero dependencies. Importers: bin/context.mjs, bin/search.mjs, bin/recent.mjs, tools/token-count.mjs.
export const tokenCost = bytes => Math.ceil(bytes / 4);
export const tokenTag = tokens => `~${tokens}t`;
export const costTag = bytes => tokenTag(tokenCost(bytes));
