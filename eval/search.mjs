#!/usr/bin/env node
// Bank search eval: rg baseline vs fts / sem / hybrid on eval/search-queries.jsonl. Usage: see README.md
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK } from '../bin/paths.mjs';
import { flagFrom } from './repo.mjs';
import { est, usefulOfHits } from './tokens.mjs';
import { formatPlain, searchFull } from '../bin/search.mjs';

export const defaultBank = () => BANK;

const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

// Score one ranked list against expected paths.
export function score(got, expected, k) {
  const top = got.slice(0, k);
  const ranks = expected.map(e => top.indexOf(e)).filter(i => i >= 0);
  return {
    recall: expected.length ? ranks.length / expected.length : null,
    hit1: expected.length ? (top[0] !== undefined && expected.includes(top[0]) ? 1 : 0) : null,
    mrr: expected.length ? (ranks.length ? 1 / (Math.min(...ranks) + 1) : 0) : null,
    answered: expected.length ? null : (top.length ? 1 : 0),
  };
}

// runners: { name: async (q) => { paths, hits: Hit[]|null, status: string|null } | null (n/a) }. Returns { perQuery, summary } where summary[name][group].
export async function evaluate(queries, runners, k = 5) {
  const perQuery = [];
  for (const q of queries) {
    const row = { q: q.q, expected: q.expected, lang: q.lang, kind: q.kind, modes: {} };
    for (const [name, run] of Object.entries(runners)) {
      const r = await run(q.q);
      if (!r) { row.modes[name] = null; continue; }
      let tok = null, useful_tok = null;
      if (r.hits) {
        tok = est(formatPlain({ status: r.status, hits: r.hits })); // what the agent reads: the full formatted output
        const blocks = r.hits.map(h => ({ head: h.path, text: formatPlain({ hits: [h] }) })); // one block per hit, straight from the result (no parse of the text)
        useful_tok = q.expected.length ? usefulOfHits(blocks, q.expected).reduce((a, u) => a + (u.useful ? u.tok : 0), 0) : 0;
      }
      row.modes[name] = { got: r.paths.slice(0, k), ...score(r.paths, q.expected, k), tok, useful_tok };
    }
    perQuery.push(row);
  }
  const groups = { all: () => true };
  for (const kind of new Set(queries.map(q => q.kind).filter(Boolean))) groups[`kind:${kind}`] = r => r.kind === kind;
  for (const lang of new Set(queries.map(q => q.lang).filter(Boolean))) groups[`lang:${lang}`] = r => r.lang === lang;
  const summary = {};
  for (const name of Object.keys(runners)) {
    summary[name] = {};
    for (const [g, f] of Object.entries(groups)) {
      const ms = perQuery.filter(f).map(r => r.modes[name]);
      if (ms.some(m => !m)) { summary[name][g] = null; continue; }
      const pos = ms.filter(m => m.recall !== null);
      const costed = ms.every(m => m.tok !== null);
      const sumTok = costed ? ms.reduce((a, m) => a + m.tok, 0) : null;
      summary[name][g] = {
        n: pos.length, recall: mean(pos.map(m => m.recall)), hit1: mean(pos.map(m => m.hit1)), mrr: mean(pos.map(m => m.mrr)),
        answered: ms.filter(m => m.answered !== null).reduce((s, m) => s + m.answered, 0), empty: ms.length - pos.length,
        tok: costed ? mean(ms.map(m => m.tok)) : null,
        useful: costed ? (sumTok ? ms.reduce((a, m) => a + m.useful_tok, 0) / sumTok : 0) : null,
      };
    }
  }
  return { perQuery, summary };
}

// What agents do today: files under knowledge/ ranked by number of query words matched by `rg -i -l -F`.
function rgBaseline(bank, k) {
  try { execFileSync('rg', ['--version'], { stdio: 'ignore' }); } catch { return null; }
  return async q => {
    const counts = new Map();
    for (const w of new Set(q.split(/\s+/).filter(w => w.length >= 3))) {
      let out = '';
      try { out = execFileSync('rg', ['-i', '-l', '-F', '--', w, 'knowledge'], { cwd: bank, encoding: 'utf8', maxBuffer: 1 << 26 }); } catch { /* no match */ }
      for (const p of out.split('\n').filter(Boolean)) counts.set(p, (counts.get(p) || 0) + 1);
    }
    return { paths: [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k).map(x => x[0]), hits: null, status: null };
  };
}

// Values of every `--queries FILE` (repeatable); default file when none.
export const queryFiles = argv => {
  const fs = argv.flatMap((x, i) => x === '--queries' && argv[i + 1] ? [argv[i + 1]] : []);
  return fs.length ? fs : [fileURLToPath(new URL('./search-queries.jsonl', import.meta.url))];
};

const pct = x => (x * 100).toFixed(0).padStart(3);
function table(summary, groups) {
  const names = Object.keys(summary), lines = [];
  for (const g of groups) {
    lines.push(`${g}`.padEnd(16) + 'recall@k  hit@1  MRR  tok/q  useful%  (n / answered-of-empty)');
    for (const n of names) {
      const s = summary[n][g];
      lines.push('  ' + n.padEnd(14) + (s ? `${pct(s.recall)}%      ${pct(s.hit1)}%   ${s.mrr.toFixed(2)}  ${(s.tok === null ? 'n/a' : s.tok.toFixed(0)).padStart(5)}  ${(s.useful === null ? 'n/a' : `${pct(s.useful)}%`).padStart(7)}  (${s.n}${s.empty ? ` / ${s.answered} of ${s.empty}` : ''})` : 'n/a (no embeddings)'));
    }
  }
  return lines.join('\n');
}

// Runner for one mode. Per query: a warning matching "embeddings unavailable" makes sem/hybrid n/a (null) for that query only; other warnings (busy, partial embed) do not.
export const searchRunner = (search, bank, k, mode) => async q => {
  let noEmbed = false;
  const r = await search(bank, q, { k, mode, warn: m => { if (/embeddings unavailable/.test(m)) noEmbed = true; } });
  return noEmbed && mode !== 'fts' ? null : { paths: r.hits.map(h => h.path), hits: r.hits, status: r.status };
};

async function main() {
  const argv = process.argv.slice(2);
  const flag = flagFrom(argv);
  const k = +flag('k', 5);
  const bank = flag('bank', BANK);
  const qfiles = queryFiles(argv);
  const queries = qfiles.flatMap(f => readFileSync(f, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l)));
  const mk = mode => searchRunner(searchFull, bank, k, mode);
  const runners = { fts: mk('fts'), sem: mk('sem'), hybrid: mk('hybrid') };
  const rg = rgBaseline(bank, k);
  if (rg) runners.rg = rg; else console.error('eval/search: rg not found; baseline skipped');
  const order = Object.keys(runners).sort((a, b) => ['rg', 'fts', 'sem', 'hybrid'].indexOf(a) - ['rg', 'fts', 'sem', 'hybrid'].indexOf(b));
  const { perQuery, summary } = await evaluate(queries, Object.fromEntries(order.map(n => [n, runners[n]])), k);
  const groups = Object.keys(summary[order[0]]);
  console.log(`bank ${bank}  queries ${queries.length}  k ${k}`);
  console.log(table(summary, groups));
  const jf = flag('json', null);
  if (argv.includes('--json')) {
    const out = jf && !jf.startsWith('--') ? jf : join(fileURLToPath(new URL('./results/', import.meta.url)), `search-${Date.now()}.json`);
    writeFileSync(out, JSON.stringify({ k, bank, summary, perQuery }, null, 1)); console.log(`wrote ${out}`);
  }
  if (argv.includes('--fails')) {
    console.log('\nhybrid misses:');
    for (const r of perQuery) {
      const m = r.modes.hybrid;
      if (m && r.expected.length && r.expected.some(e => !m.got.includes(e))) {
        console.log(`- ${r.q}\n    expected: ${r.expected.join(', ')}\n    got top3: ${m.got.slice(0, 3).join(', ')}`);
      }
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
