import { existsSync } from 'node:fs';
import { BANK } from '../paths.mjs';

export default {
  name: 'search',
  help: [
    'search <terms...> [--k N] [--fts-only|--sem-only (falls back to FTS when ollama is down)] [--json] (plain columns: path, via, cos=|bm25=, summary; `# no matches` when empty)',
    'search --index (full index, no embed budget; usage error exits 0, unexpected error exits 2)',
  ],
  needsBank: false,
  stdin: false,
  async run([sub, ...rest]) {
    const a = [sub, ...rest].filter(x => x !== undefined), ki = a.indexOf('--k');
    let k = 5;
    if (ki >= 0) { const v = a[ki + 1]; if (/^\d+$/.test(v ?? '') && +v >= 1) k = +v; else console.error(`bank: search: --k needs an integer >= 1 (got ${v ?? 'nothing'}); using 5`); }
    const q = a.filter((x, i) => !x.startsWith('--') && !(ki >= 0 && i === ki + 1)).join(' ');
    const mode = a.includes('--fts-only') ? 'fts' : a.includes('--sem-only') ? 'sem' : 'hybrid';
    if (!existsSync(BANK)) { const { NO_BANK } = await import('../registry.mjs'); console.error(NO_BANK); return 2; }
    try {
      const { searchFull, indexAll, formatPlain, hasTerms } = await import('../search.mjs');
      if (a.includes('--index')) { const r = await indexAll(BANK); console.log(`indexed ${r.notes} notes, ${r.chunks} chunks embedded`); return 0; }
      if (!hasTerms(q)) { console.error('usage: bank.mjs search <terms...> [--k N] [--fts-only|--sem-only] [--json] | search --index (exit 0 on usage error, 2 on unexpected error)'); return 0; } // like log-close: usage error exits 0
      const r = await searchFull(BANK, q, { k, mode });
      if (a.includes('--json')) console.log(JSON.stringify({ mode: r.mode, status: r.status, results: r.hits }));
      else console.log(formatPlain(r));
    } catch (e) { console.error(`bank: search: ${e.message}`); return 2; }
    return 0;
  },
};
