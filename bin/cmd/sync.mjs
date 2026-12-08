import { syncBank, syncInBackground } from '../feature/bank/sync.mjs';

export default {
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    const a = [sub, ...rest], mi = a.indexOf('--msg');
    if (mi >= 0 && !a[mi + 1]) { console.error('bank sync: cannot read --msg file: missing path'); return 1; }
    if (a.includes('--bg')) {
      await syncInBackground(mi >= 0 ? a[mi + 1] : '');
      return 0;
    } else return (await syncBank(mi >= 0 ? a[mi + 1] : '')).code;
  },
};
