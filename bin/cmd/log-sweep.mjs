import { runSweep, sweepInBackground } from '../feature/session/log-sweep.mjs';

export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    if (args.includes('--bg')) {
      await sweepInBackground();
      return 0;
    }
    try { await runSweep(); } catch (e) { console.error(`bank: log-sweep: ${e.message}`); }
    return 0;
  },
};
