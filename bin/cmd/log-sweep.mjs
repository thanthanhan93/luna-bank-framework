import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default {
  name: 'log-sweep',
  help: ['log-sweep [--bg]'],
  needsBank: false,
  stdin: false,
  async run(args) {
    try {
      if (args.includes('--bg')) {
        const c = spawn(process.execPath, [fileURLToPath(new URL('../bank.mjs', import.meta.url)), 'log-sweep'], { detached: true, stdio: 'ignore', env: process.env });
        c.on('error', e => console.error(`bank: log-sweep: ${e.message}`));
        c.unref();
      } else {
        const { sweep } = await import('../sweep.mjs');
        sweep();
      }
    } catch (e) { console.error(`bank: log-sweep: ${e.message}`); }
    return 0;
  },
};
