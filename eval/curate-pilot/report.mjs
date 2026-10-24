#!/usr/bin/env node
// Aggregate judge outputs into /tmp/curate-pilot/report.md. Usage: node report.mjs [--arms P0,P1,..] [--only substr,..] [--gt path]
// --only: restrict every table to logs whose name contains one of the substrings (same semantics as run.mjs). A second table always covers the logs judged in ALL selected arms (common logs), so arms compare on identical logs.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const HERE = new URL('.', import.meta.url).pathname, RUNS = '/tmp/curate-pilot/runs';
const gi = process.argv.indexOf('--gt');
const GT_PATH = gi > 0 ? process.argv[gi + 1] : join(process.env.MEMORY_BANK || join(homedir(), 'bank'), 'work/luna-bank-framework/docs/2026-10-24-curate-pilot-ground-truth.json');
if (!existsSync(GT_PATH)) { console.error(`ground truth not found: ${GT_PATH} (pass --gt <path>; it lives in the bank under work/luna-bank-framework/docs/, not in this repo)`); process.exit(2); }
const gt = JSON.parse(readFileSync(GT_PATH, 'utf8'));
const i = process.argv.indexOf('--arms');
const oi = process.argv.indexOf('--only'), only = oi > 0 ? process.argv[oi + 1].split(',') : null;
const inOnly = l => !only || only.some(o => l.includes(o));
const arms = i > 0 ? process.argv[i + 1].split(',') : ['P0', 'P1', 'P2', 'P3', 'P2b', 'P3s', 'P5'].filter(a => existsSync(join(RUNS, a)));
const rd = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(join(d, f), 'utf8'))) : [];
const status = Object.fromEntries(Object.entries(gt).flatMap(([l, ps]) => ps.map(p => [`${l}#${p.id}`, p.audit_status])));
const judgedOf = (arm, set) => rd(join(RUNS, arm, 'judge')).filter(j => inOnly(j.log) && (!set || set.has(j.log)));
function compute(set) {
const rows = [];
for (const arm of arms) {
  const judged = judgedOf(arm, set), calls = rd(join(RUNS, arm, 'calls')).filter(c => !set || !c.logs || c.logs.some(l => set.has(l)));
  const m = { MP: { covered: 0, partial: 0, missed: 0, n: 0 }, C: { covered: 0, partial: 0, missed: 0, n: 0 } };
  let wrong = 0, extra = 0, bad = 0;
  for (const j of judged) {
    if (!j.result) { bad++; continue; }
    wrong += j.result.wrong_label || 0; extra += j.result.extra || 0;
    for (const p of j.result.points || []) {
      const st = status[`${j.log}#${p.id}`]; if (!st) continue;
      const g = st === 'COVERED' ? m.C : m.MP, v = ['covered', 'partial', 'missed'].includes(p.verdict) ? p.verdict : 'missed';
      g[v]++; g.n++;
    }
  }
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  const jc = sum(judged, 'cost');
  rows.push({ arm, logs: judged.length, bad, m, wrong, extra, calls: calls.length, perr: calls.filter(c => c.parse_error || c.is_error).length,
    tin: sum(calls, 'tokens_in'), tout: sum(calls, 'tokens_out'), cost: sum(calls, 'cost'), jcost: jc, wall: sum(calls, 'wall_ms') / 1000, jtok: sum(judged, 'tokens_in') + sum(judged, 'tokens_out') });
}
return rows;
}
const f = n => n.toLocaleString('en-US'), usd = n => `$${n.toFixed(2)}`;
const hdr = '| arm | logs judged | M+P: missed | M+P: partial | M+P: covered | C: missed | C: partial | C: covered | wrong labels | extras | calls (err) | tokens in | tokens out | arm cost | judge cost | arm time s |\n|' + '---|'.repeat(16) + '\n';
const table = rows => hdr + rows.map(r => `| ${r.arm} | ${r.logs}${r.bad ? ` (${r.bad} unparsed)` : ''} | ${r.m.MP.missed}/${r.m.MP.n} | ${r.m.MP.partial} | ${r.m.MP.covered} | ${r.m.C.missed}/${r.m.C.n} | ${r.m.C.partial} | ${r.m.C.covered} | ${r.wrong} | ${r.extra} | ${r.calls} (${r.perr}) | ${f(r.tin)} | ${f(r.tout)} | ${usd(r.cost)} | ${usd(r.jcost)} | ${r.wall.toFixed(0)} |`).join('\n') + '\n';
let out = `# Curate pilot report\n\nGT: ${Object.values(status).filter(s => s === 'MISSED').length} MISSED, ${Object.values(status).filter(s => s === 'PARTIAL').length} PARTIAL, ${Object.values(status).filter(s => s === 'COVERED').length} COVERED points over ${Object.keys(gt).length} logs. Missed+Partial = audit MISSED and PARTIAL points; Covered = audit COVERED points (regression check).${only ? ` Filter --only ${only.join(',')}.` : ''}\n\n## All judged logs per arm\n\n` + table(compute(null));
const sets = arms.map(a => new Set(judgedOf(a, null).filter(j => j.result).map(j => j.log)));
const common = new Set([...sets[0] || []].filter(l => sets.every(x => x.has(l))));
out += `\n## Common logs (judged and parsed in every arm: ${common.size})\n\n${[...common].sort().join(', ') || '(none)'}\n\nArm cost/tokens/time here count every call that touched a common log, so an N=3 call is counted whole.\n\n` + table(compute(common));
out += '\nTokens in include cache reads and writes. Time = sum of call durations (not wall clock when run with --jobs). Judge tokens not shown in the table.\n';
writeFileSync('/tmp/curate-pilot/report.md', out); console.log(out);
