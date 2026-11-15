// The time, turn, cost and token fields of a `claude -p` result event, kept in each eval result record (audit recorder R7).
const TOP = ['duration_ms', 'duration_api_ms', 'num_turns', 'total_cost_usd'];
const TOKENS = ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));

export function resultStats(ev) {
  const usage = pick(ev?.usage, TOKENS);
  return { ...pick(ev, TOP), ...(Object.keys(usage).length ? { usage } : {}) };
}
