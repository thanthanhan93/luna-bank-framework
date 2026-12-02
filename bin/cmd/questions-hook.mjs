import { questionsHook } from '../feature/questions-hook.mjs';

export default {
  needsBank: false,
  stdin: true,
  /** @param {string[]} _args @param {{ rawStdin: string }} ctx */
  run(_args, { rawStdin }) {
    try { questionsHook(rawStdin); } catch (e) { console.error(`bank: questions-hook: ${e instanceof Error ? e.message : String(e)}`); }
    return 0;
  },
};
