import { runSweep, sweepInBackground } from '../feature/log-sweep.mjs';

// `log-sweep [--bg]`: records sessions whose end hook never ran. Always exit 0, no stdout. --bg re-spawns itself detached and returns at once (hot path: SessionStart hook, adapters).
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
