import { pullMain, pullMainNow } from '../feature/pull-main.mjs';

export default {
  needsBank: false,
  stdin: true,
  run(args, { rawStdin }) {
    if (args.includes('--now')) {
      try {
        const out = pullMainNow(process.cwd());
        if (out) console.log(out);
      } catch (e) { console.error(`bank: pull-main: ${e.message}`); }
      return 0;
    }
    try { pullMain(rawStdin); } catch (e) { console.error(`bank: pull-main: ${e.message}`); }
    return 0;
  },
};

