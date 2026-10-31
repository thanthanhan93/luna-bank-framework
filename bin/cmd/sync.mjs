import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { syncBank } from '../sync.mjs';
import { isBg } from '../util.mjs';

export default {
  name: 'sync',
  help: ['sync [--msg <file>] [--bg]'],
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    if (isBg()) return 0;
    const a = [sub, ...rest], mi = a.indexOf('--msg');
    if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); return 1; }
    if (a.includes('--bg')) {
      try {
        const c = spawn(process.execPath, [fileURLToPath(new URL('../bank.mjs', import.meta.url)), 'sync', ...(mi >= 0 ? ['--msg', a[mi + 1]] : [])], { detached: true, stdio: 'ignore', env: process.env });
        c.on('error', e => console.error(`bank sync --bg: ${e.message}`));
        c.unref();
      } catch (e) { console.error(`bank sync --bg: ${e.message}`); }
      await new Promise(r => setTimeout(r, 50));
      return 0;
    } else return await syncBank(mi >= 0 ? a[mi + 1] : '');
  },
};
