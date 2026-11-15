// Pool candidate notes per query for gold judging: top-10 of each search mode + rg term-overlap over ALL notes (incl. invalidated).
// usage: node pool.mjs queries.tsv > pool.txt
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
if (!process.argv[2] || process.argv[2] === '--help') { console.error('usage: node pool.mjs queries.tsv'); process.exit(2); }
const BANK = process.env.MEMORY_BANK || join(process.env.HOME, 'bank'), CLI = fileURLToPath(new URL('../../../../bin/bank.mjs', import.meta.url));
const notes = []; (function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.md')) notes.push(p); } })(join(BANK, 'knowledge'));
const text = new Map(notes.map(p => [p.slice(BANK.length + 1), readFileSync(p, 'utf8')]));
const summ = t => (t.match(/^summary:\s*(.*)$/m) || [, ''])[1].slice(0, 130);
const inval = t => /^invalid_at:\s*\S/m.test(t.split(/^---$/m)[1] || '');
const STOP = new Set('the a of and to for in on with is cho của và là gì xem'.split(' '));
const qs = readFileSync(process.argv[2], 'utf8').trim().split('\n').slice(1).map(l => l.split('\t')[0]);
for (const q of qs) {
  const cand = new Map();
  for (const m of ['', '--fts-only', '--sem-only']) {
    const r = JSON.parse(execFileSync('node', [CLI, 'search', ...q.split(/\s+/), '--k', '10', '--json', ...(m ? [m] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    r.results.forEach((h, i) => { const c = cand.get(h.path) || {}; c[m || 'hyb'] = i + 1; cand.set(h.path, c); });
  }
  const terms = q.toLowerCase().split(/[\s/]+/).filter(w => w.length > 2 && !STOP.has(w));
  const scored = [...text].map(([p, t]) => [p, terms.filter(w => (p + t).toLowerCase().includes(w)).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  for (const [p, n] of scored) { const c = cand.get(p) || {}; c.rg = n; cand.set(p, c); }
  console.log(`\n### ${q}`);
  for (const [p, c] of cand) { const t = text.get(p) || ''; console.log(`${inval(t) ? 'INVALID ' : ''}${p.replace('knowledge/', '')} ${JSON.stringify(c)} | ${summ(t)}`); }
}
