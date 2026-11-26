// Filter extracted searches to real lookups and sample with a fixed seed, spread by week.
// usage: node sample-searches.mjs raw.tsv N seed
import { readFileSync } from 'node:fs';
if (!process.argv[2] || process.argv[2] === '--help') { console.error('usage: node sample-searches.mjs raw.tsv [N] [seed]'); process.exit(2); }
const [file, N = 30, seed = 42] = process.argv.slice(2);
const rows = readFileSync(file, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'))
  .map(([project, session, line, date, command, query]) => ({ project, session, line, date, command, query }));
const clean = q => q.replace(/\s*2>.*$/, '').replace(/\s*>\s*\S+.*$/, '').replace(/\s*--(fts-only|sem-only|json)\b/g, '').replace(/\s*--k\s+\d+/g, '').replace(/\\$/, '').replace(/^['"]|['"]$/g, '').trim();
// dev/test shapes: shell vars, --index, placeholders, doc text captured by regex, sandbox banks, loops, smoke redirects, BANK= overrides
const dev = r => /\$|--index|--help|<terms|`|\(new\)|^started|^\+|^\d+$|^hello$|^per claim|^cache \.cache|^proposal, backlog|^bank$/.test(r.q)
  || /BANK=|MEMORY_BANK=|for \w+ in|while |mktemp|\/tmp\/|smoke|sandbox/.test(r.command) || r.q.length < 2 || !r.date;
const seen = new Set(); const cand = [];
for (const r of rows) { r.q = clean(r.query); if (dev(r)) continue; const k = r.q.toLowerCase(); if (seen.has(k)) continue; seen.add(k); cand.push(r); }
// mulberry32
let s = Number(seed) >>> 0; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const wk = d => { const t = Date.parse(d); return Math.floor(t / 6048e5); };
const byWeek = new Map(); for (const r of cand) { const w = wk(r.date); if (!byWeek.has(w)) byWeek.set(w, []); byWeek.get(w).push(r); }
for (const l of byWeek.values()) for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
// round-robin over weeks (and projects first within week)
const weeks = [...byWeek.keys()].sort(); const pick = [];
while (pick.length < N && weeks.some(w => byWeek.get(w).length)) for (const w of weeks) { const l = byWeek.get(w); if (l.length && pick.length < N) { const i = l.findIndex(r => !pick.some(p => p.project === r.project)); pick.push(l.splice(i >= 0 ? i : 0, 1)[0]); } }
console.error(`candidates=${cand.length} weeks=${weeks.length} picked=${pick.length}`);
console.log('query\tproject\tsession\tline\tdate');
for (const r of pick) console.log([r.q, r.project, r.session, r.line, r.date].join('\t'));
