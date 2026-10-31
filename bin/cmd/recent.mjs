import { existsSync } from 'node:fs';
import { BANK, NO_BANK } from '../infra/roots.mjs';
import { recent } from '../feature/recent.mjs';

export default {
  name: 'recent',
  help: ['recent [--days N]'],
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    const a = [sub, ...rest].filter(Boolean), i = a.indexOf('--days'), n = i >= 0 ? a[i + 1] : '2';
    if (a.length !== (i >= 0 ? 2 : 0) || !/^[1-9]\d*$/.test(n ?? '')) { console.error('usage: bank.mjs recent [--days N]'); return 2; }
    if (!existsSync(BANK)) { console.error(NO_BANK); return 2; }
    try { recent(Number(n)); } catch (e) { console.error(`bank: recent: ${e.message}`); return 1; }
    return 0;
  },
};
