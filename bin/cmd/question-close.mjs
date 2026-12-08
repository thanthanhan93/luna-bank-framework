import { closeSessionHook } from '../feature/work/question.mjs';

export default {
  needsBank: false,
  stdin: true,
  /** @param {string[]} _args @param {{ rawStdin?: string }} ctx */
  run(_args, { rawStdin = '' }) {
    try { closeSessionHook(rawStdin); } catch (e) { console.error(`bank: question-close: ${e instanceof Error ? e.message : String(e)}`); }
    return 0;
  },
};
