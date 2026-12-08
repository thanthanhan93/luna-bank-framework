// CLI descriptor for tool-event: records finished tool calls and errors fail-open. Used by: bin/registry.mjs.
import { toolEventHook } from '../feature/work/tool-event.mjs';

export default {
  needsBank: false,
  stdin: true,
  /** @param {string[]} args @param {{ rawStdin?: string }} ctx */
  run(args, { rawStdin = '' }) {
    try { toolEventHook(args, rawStdin); } catch {}
    return 0;
  },
};
