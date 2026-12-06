const TOP = ['duration_ms', 'duration_api_ms', 'num_turns', 'total_cost_usd'];
const TOKENS = ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));

/**
 * @param {Record<string, unknown> | null | undefined} ev
 * @returns {{ duration_ms?: number, duration_api_ms?: number, num_turns?: number, total_cost_usd?: number, usage?: Record<string, number> }}
 */
export function resultStats(ev) {
  const usage = pick(ev?.usage, TOKENS);
  return { ...pick(ev, TOP), ...(Object.keys(usage).length ? { usage } : {}) };
}
