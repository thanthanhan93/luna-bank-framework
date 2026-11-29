// Allowlisted child env for eval harnesses; strips terminal/Orca vars while preserving 9router and timeout config.
import { cfg } from '../bin/infra/config.mjs';

const ALLOW = ['PATH', 'HOME', 'TMPDIR', 'CLAUDE_CONFIG_DIR', 'MEMORY_BANK'];

export function evalEnv(extra = {}, src = process.env) {
  const out = {};
  for (const k of ALLOW) {
    if (src[k] !== undefined) out[k] = src[k];
  }
  for (const [k, v] of Object.entries(src)) {
    if ((k.startsWith('ANTHROPIC_') || k.startsWith('FAKE_CLAUDE_')) && v !== undefined) out[k] = v;
  }
  const agentTimeoutMs = cfg('curate.agent_timeout_ms', src);
  out.CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS = String(agentTimeoutMs / 10);
  out.API_TIMEOUT_MS = String(agentTimeoutMs / 6);
  if (src.NINEROUTER_URL) {
    out.ANTHROPIC_BASE_URL = src.NINEROUTER_URL;
    out.ANTHROPIC_DEFAULT_HAIKU_MODEL = cfg('external.router_haiku_model', src);
    out.ANTHROPIC_DEFAULT_SONNET_MODEL = cfg('external.router_sonnet_model', src);
    out.ANTHROPIC_DEFAULT_OPUS_MODEL = cfg('external.router_opus_model', src);
  }
  if (src.NINEROUTER_KEY) out.ANTHROPIC_API_KEY = src.NINEROUTER_KEY;
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) out[k] = v;
    else delete out[k];
  }
  return out;
}
