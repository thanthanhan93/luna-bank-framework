import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runSweep } from '../feature/log-sweep.mjs';

// `log-sweep [--bg]`: records sessions whose end hook never ran. Always exit 0, no stdout. --bg re-spawns itself detached and returns at once (hot path: SessionStart hook, adapters).
export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    if (args.includes('--bg')) {
      try {
        const c = spawn(process.execPath, [fileURLToPath(new URL('../bank.mjs', import.meta.url)), 'log-sweep'], { detached: true, stdio: 'ignore', env: process.env });
        c.on('error', e => console.error(`bank: log-sweep: ${e.message}`));
        c.unref();
      } catch (e) { console.error(`bank: log-sweep: ${e.message}`); }
      return 0;
    }
    try { await runSweep(); } catch (e) { console.error(`bank: log-sweep: ${e.message}`); }
    return 0;
  },
};
