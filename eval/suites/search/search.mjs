#!/usr/bin/env node
// Bank search eval: rg baseline vs fts / sem / hybrid on eval/suites/search/search-queries.jsonl. Usage: see eval/README.md
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BANK } from '../../../bin/infra/roots.mjs';
import { parseArgs as kitParseArgs } from '../../kit/pool.mjs';
import { createOldCheckout } from '../../../bin/infra/checkout.mjs';

const REPO = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');

export const defaultBank = () => BANK;

const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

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

// runners: { name: async (q) => [path, ...] | null (n/a) }. Returns { perQuery, summary } where summary[name][group].
export async function evaluate(queries, runners, k = 5) {
  const perQuery = [];
  for (const q of queries) {
    const row = { q: q.q, expected: q.expected, lang: q.lang, kind: q.kind, modes: {} };
    for (const [name, run] of Object.entries(runners)) {
      const got = await run(q.q);
      row.modes[name] = got ? { got: got.slice(0, k), ...score(got, q.expected, k) } : null;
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
      summary[name][g] = {
        n: pos.length, recall: mean(pos.map(m => m.recall)), hit1: mean(pos.map(m => m.hit1)), mrr: mean(pos.map(m => m.mrr)),
        answered: ms.filter(m => m.answered !== null).reduce((s, m) => s + m.answered, 0), empty: ms.length - pos.length,
      };
    }
  }
  return { perQuery, summary };
}

function rgBaseline(bank, k) {
  try { execFileSync('rg', ['--version'], { stdio: 'ignore' }); } catch { return null; }
  return async q => {
    const counts = new Map();
    for (const w of new Set(q.split(/\s+/).filter(w => w.length >= 3))) {
      let out = '';
      try { out = execFileSync('rg', ['-i', '-l', '-F', '--', w, 'knowledge'], { cwd: bank, encoding: 'utf8', maxBuffer: 1 << 26 }); } catch { /* no match */ }
      for (const p of out.split('\n').filter(Boolean)) counts.set(p, (counts.get(p) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k).map(x => x[0]);
  };
}

export const queryFiles = argv => {
  const fs = argv.flatMap((x, i) => x === '--queries' && argv[i + 1] ? [argv[i + 1]] : []);
  return fs.length ? fs : [fileURLToPath(new URL('./search-queries.jsonl', import.meta.url))];
};

const pct = x => (x * 100).toFixed(0).padStart(3);
function table(summary, groups) {
  const names = Object.keys(summary), lines = [];
  for (const g of groups) {
    lines.push(`${g}`.padEnd(16) + 'recall@k  hit@1  MRR   (n / answered-of-empty)');
    for (const n of names) {
      const s = summary[n][g];
      lines.push('  ' + n.padEnd(14) + (s ? `${pct(s.recall)}%      ${pct(s.hit1)}%   ${s.mrr.toFixed(2)}  (${s.n}${s.empty ? ` / ${s.answered} of ${s.empty}` : ''})` : 'n/a (no embeddings)'));
    }
  }
  return lines.join('\n');
}

// Runner for one mode. Per query: a warning matching "embeddings unavailable" makes sem/hybrid n/a (null) for that query only; other warnings (busy, partial embed) do not.
export const searchRunner = (search, bank, k, mode) => async q => {
  let noEmbed = false;
  const r = await search(bank, q, { k, mode, warn: m => { if (/embeddings unavailable/.test(m)) noEmbed = true; } });
  return noEmbed && mode !== 'fts' ? null : r.map(x => x.path);
};

function jsonOutPath(jf, suffix) {
  const tag = suffix ? `-${suffix}` : '';
  if (jf && !jf.startsWith('--')) {
    const ext = extname(jf);
    return ext ? `${jf.slice(0, -ext.length)}${tag}${ext}` : `${jf}${tag}`;
  }
  return join(fileURLToPath(new URL('./results/', import.meta.url)), `search-${Date.now()}${tag}.json`);
}

async function runCheckout({ repoRoot, queries, bank, k, argv, label = null, jsonSuffix = null }) {
  // old checkouts predate the LBF-178 regroup (source: LBF-178); drop the old path once origin/main holds the domain layout
  const searchRel = existsSync(join(repoRoot, 'bin/feature/bank/search.mjs')) ? 'bin/feature/bank/search.mjs' : 'bin/feature/search.mjs';
  const { search } = await import(join(repoRoot, searchRel));
  const mk = mode => searchRunner(search, bank, k, mode);
  const runners = { fts: mk('fts'), sem: mk('sem'), hybrid: mk('hybrid') };
  const rg = rgBaseline(bank, k);
  if (rg) runners.rg = rg; else console.error('eval/suites/search: rg not found; baseline skipped');
  const order = Object.keys(runners).sort((a, b) => ['rg', 'fts', 'sem', 'hybrid'].indexOf(a) - ['rg', 'fts', 'sem', 'hybrid'].indexOf(b));
  const { perQuery, summary } = await evaluate(queries, Object.fromEntries(order.map(n => [n, runners[n]])), k);
  const groups = Object.keys(summary[order[0]]);
  if (label) console.log(`\n=== ${label} ===`);
  console.log(`bank ${bank}  queries ${queries.length}  k ${k}`);
  console.log(table(summary, groups));
  const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
  const jf = flag('json', null);
  if (argv.includes('--json')) {
    const out = jsonOutPath(jf, jsonSuffix);
    mkdirSync(dirname(out), { recursive: true });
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

async function main() {
  const argv = process.argv.slice(2);
  const opt = kitParseArgs(argv);
  const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
  const k = +flag('k', 5);
  const bank = flag('bank', BANK);
  const qfiles = queryFiles(argv);
  const queries = qfiles.flatMap(f => readFileSync(f, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l)));

  const runBoth = opt.old && opt.new;
  const oldCo = opt.old ? createOldCheckout(REPO) : null;
  try {
    if (runBoth) {
      await runCheckout({ repoRoot: oldCo.path, queries, bank, k, argv, label: 'old (origin/main)', jsonSuffix: 'old' });
      await runCheckout({ repoRoot: REPO, queries, bank, k, argv, label: 'new (HEAD)', jsonSuffix: 'new' });
    } else {
      await runCheckout({ repoRoot: oldCo ? oldCo.path : REPO, queries, bank, k, argv });
    }
  } finally {
    oldCo?.remove();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
