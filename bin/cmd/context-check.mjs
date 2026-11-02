import { contextCheck } from '../feature/context-check.mjs';

export default {
  needsBank: false,
  stdin: true,
  run(_args, { rawStdin }) {
    try { contextCheck(rawStdin); } catch (e) { console.error(`bank: context-check: ${e.message}`); }
    return 0;
  },
};
