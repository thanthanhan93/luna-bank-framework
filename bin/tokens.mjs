// Token cost estimate: the one owner of the bytes-per-token divisor and the `~Nt` tag format.
// Leaf, zero dependencies.
export const tokenCost = bytes => Math.ceil(bytes / 4);
export const tokenTag = tokens => `~${tokens}t`;
export const costTag = bytes => tokenTag(tokenCost(bytes));
export const optTag = bytes => (Number.isFinite(bytes) ? ` ${costTag(bytes)}` : ''); // optional tag: ' ~Nt', or '' when the size is unknown
