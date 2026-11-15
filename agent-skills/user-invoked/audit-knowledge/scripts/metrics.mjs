// Metrics from results.tsv (+ miss_cause from queries.tsv). Prints markdown tables used in report.md.
// usage: node metrics.mjs results.tsv queries.tsv
import { readFileSync } from 'node:fs';
if (!process.argv[3] || process.argv[2] === '--help') { console.error('usage: node metrics.mjs results.tsv queries.tsv'); process.exit(2); }
const tsv = f => { const [h, ...r] = readFileSync(f, 'utf8').trim().split('\n').map(l => l.split('\t')); return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i] ?? '']))); };
const res = tsv(process.argv[2]), qs = tsv(process.argv[3]);
const modes = ['hybrid', 'fts', 'sem'], f3 = x => x.toFixed(2);
const metr = (rows, m) => {
  const n = rows.length, rk = rows.map(r => Number(r[`${m}_rank`]) || 0);
  return { n, r1: rk.filter(x => x === 1).length / n, r5: rk.filter(x => x >= 1 && x <= 5).length / n, mrr: rk.reduce((s, x) => s + (x ? 1 / x : 0), 0) / n,
    p5: rows.reduce((s, r) => s + Number(r[`${m}_relevant5`]) / 5, 0) / n, degraded: rows.filter(r => r[`${m}_status`]).length };
};
const ans = res.filter(r => r.live_gold);
const table = (title, groups) => {
  console.log(`\n### ${title}\n\n| set | mode | n | recall@1 | recall@5 | MRR | precision@5 | degraded runs |\n|---|---|---|---|---|---|---|---|`);
  for (const [name, rows] of groups) if (rows.length) for (const m of modes) { const x = metr(rows, m); console.log(`| ${name} | ${m} | ${x.n} | ${f3(x.r1)} | ${f3(x.r5)} | ${f3(x.mrr)} | ${f3(x.p5)} | ${x.degraded} |`); }
};
console.log(`queries run: ${res.length} (excluded as not a knowledge need: ${qs.filter(q => q.kind === 'exclude').length}); with a live gold note: ${ans.length}; no live gold: ${res.length - ans.length} (gold invalidated only: ${res.filter(r => !r.live_gold && r.invalid_gold).length}, no note at all: ${res.filter(r => !r.live_gold && !r.invalid_gold).length})`);
console.log(`queries whose gold set includes an invalidated note: ${res.filter(r => r.invalid_gold).length}`);
table('All queries (no live gold counts as a miss)', [['all', res]]);
table('Answerable queries (live gold exists)', [['answerable', ans], ['kind=search', ans.filter(r => r.kind === 'search')], ['kind=missed', ans.filter(r => r.kind === 'missed')], ['kind=vi-user', ans.filter(r => r.kind === 'vi-user')]]);
table('Language (answerable)', [['en', ans.filter(r => r.lang === 'en')], ['vi', ans.filter(r => r.lang === 'vi')]]);
const cnt = (rows, k) => Object.entries(rows.reduce((o, r) => (o[r[k]] = (o[r[k]] || 0) + 1, o), {})).map(([v, n]) => `${v}=${n}`).join(', ');
console.log(`\n### Summary line of the gold note lets an agent pick it (judged, answerable n=${ans.length}): ${cnt(ans, 'summary_ok')}`);
console.log(`\n### Hybrid hit at rank 1 whose summary is judged yes: ${ans.filter(r => r.hybrid_rank === '1' && r.summary_ok === 'yes').length} of ${ans.filter(r => r.hybrid_rank === '1').length}`);
console.log(`\n### INDEX row for a live gold note, from the query's project (answerable n=${ans.length}): ${cnt(ans, 'index_row')}`);
const g = ans.filter(r => r.index_row !== 'row');
console.log(`  of the ${g.length} without a row: all live gold under knowledge/global = ${g.filter(r => r.live_gold.split(';').every(p => p.startsWith('global/'))).length}`);
console.log(`  INDEX row present but hybrid search missed rank 1: ${ans.filter(r => r.index_row === 'row' && r.hybrid_rank !== '1').length}; search rank 1 but no INDEX row: ${ans.filter(r => r.index_row !== 'row' && r.hybrid_rank === '1').length}`);
const causes = qs.filter(q => q.miss_cause).map(q => ({ ...q, c: q.miss_cause.split(':')[0] }));
console.log(`\n### Miss causes (hybrid rank != 1 or no live gold), n=${causes.length}: ${cnt(causes, 'c')}`);
for (const q of causes) console.log(`- ${q.c} | \`${q.query}\` | gold ${q.gold} | ${q.miss_cause}`);
