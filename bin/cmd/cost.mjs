import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isBg, BG_ENV } from '../util.mjs';

export default {
  name: 'cost',
  help: ['cost [--days N] [--project p] [--html [--out <file>]] [--json] [--ingest [--bg]] [--no-ingest]'],
  needsBank: 2,
  stdin: false,
  async run(args) {
    const a = args.filter(Boolean);
    if (a.includes('--bg')) {
      if (isBg()) return 0;
      if (a.join(' ') !== '--ingest --bg' && a.join(' ') !== '--bg --ingest') { console.error('usage: bank.mjs cost --ingest --bg'); return 2; }
      try {
        const c = spawn(process.execPath, [fileURLToPath(new URL('../bank.mjs', import.meta.url)), 'cost', '--ingest'], { detached: true, stdio: 'ignore', env: { ...process.env, [BG_ENV]: '1' } });
        c.on('error', e => console.error(`bank cost --bg: ${e.message}`));
        c.unref();
      } catch (e) { console.error(`bank cost --bg: ${e.message}`); }
      await new Promise(r => setTimeout(r, 50));
      return 0;
    }
    return await (await import('../cost-report.mjs')).cost(a);
  },
};
