import { pullMain } from '../feature/pull-main.mjs';

export default {
  needsBank: false,
  stdin: true,
  run(_args, { rawStdin }) {
    try { pullMain(rawStdin); } catch (e) { console.error(`bank: pull-main: ${e.message}`); }
    return 0;
  },
};
