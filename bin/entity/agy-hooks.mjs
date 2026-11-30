// agy hook entry: the one owner of the named entry `bank setup` writes into agy's global hooks.json and `bank uninstall` removes (adapters/agy/README.md).
import { join } from 'node:path';

export const AGY_HOOK_KEY = 'luna-bank';
/** @param {string} home */
export const agyHooksFile = home => join(home, '.gemini', 'config', 'hooks.json');

// Flat handler lists for untargeted events, matcher groups for tool events (agy docs hooks.md "Supported Event Types").
export function agyHookSpec() {
  const handler = { type: 'command', command: 'node "${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/adapters/agy/bank.mjs"' };
  const tool = [{ matcher: '*', hooks: [handler] }];
  return { SessionStart: [handler], PreInvocation: [handler], Stop: [handler], PreToolUse: tool, PostToolUse: tool };
}
