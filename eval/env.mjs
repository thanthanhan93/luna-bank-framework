// Allowlisted child env for eval harnesses; delegates to eval/kit/sandbox.mjs envAllowlist.
import { envAllowlist } from './kit/sandbox.mjs';

export function evalEnv(extra = {}, src = process.env) {
  return envAllowlist({ baseEnv: src, extra });
}
