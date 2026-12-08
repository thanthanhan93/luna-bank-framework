import { chatAnswerHook } from '../feature/work/question.mjs';

export default {
  needsBank: false,
  stdin: true,
  /** @param {string[]} _args @param {{ rawStdin?: string }} ctx */
  run(_args, { rawStdin = '' }) {
    try { chatAnswerHook(rawStdin); } catch (e) { console.error(`bank: question-chat: ${e instanceof Error ? e.message : String(e)}`); }
    return 0;
  },
};
