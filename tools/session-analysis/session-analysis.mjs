#!/usr/bin/env node
// CLI: the 9 cost and waste signals for one or more Claude Code sessions, per agent.
// usage: node tools/session-analysis/session-analysis.mjs <session-id|transcript.jsonl>... [--json] [--projects <dir>]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { analyse, calls, stoppedIds, phaseOf, byPhase, HIGH_CTX } from './signals.mjs';
import { loadRows, join9 } from './router.mjs';

const USAGE = 'usage: node tools/session-analysis/session-analysis.mjs <session-id|transcript.jsonl>... [--json] [--projects <dir>]';

export function readJsonl(file) {
  const out = [];
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (!l) continue;
    try { out.push(JSON.parse(l)); } catch { /* partial last line of a live session */ }
  }
  return out;
}

// Session id or path to its main transcript; searches every project dir under ~/.claude/projects.
export function resolve(arg, projects) {
  if (arg.endsWith('.jsonl') && existsSync(arg)) return arg;
  for (const d of readdirSync(projects)) {
    const f = join(projects, d, `${arg}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

// Main file plus subagents/agent-*.jsonl; agent id = file name without the agent- prefix.
export function agentFiles(main) {
  const dir = join(dirname(main), basename(main, '.jsonl'), 'subagents');
  const subs = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => ({ id: f.replace(/^agent-|\.jsonl$/g, ''), file: join(dir, f) })) : [];
  return [{ id: 'MAIN', file: main }, ...subs];
}

// Subagent meta.json beside its transcript: agentType, description, model. Missing on older sessions.
function readMeta(file) {
  const m = file.replace(/\.jsonl$/, '.meta.json');
  try { return JSON.parse(readFileSync(m, 'utf8')); } catch { return null; }
}

export async function analyseSession(main) {
  const agents = agentFiles(main).map(a => {
    const recs = readJsonl(a.file);
    const meta = a.id === 'MAIN' ? null : readMeta(a.file);
    return { id: a.id, type: meta?.agentType || (a.id === 'MAIN' ? 'main' : '?'), description: meta?.description || '', phase: phaseOf(meta), recs, list: calls(recs), ...analyse(recs) };
  });
  const all = agents.flatMap(a => a.list).map(c => c.ts).filter(Boolean).sort();
  const rows = all.length ? await loadRows(all[0], all[all.length - 1]) : null;
  for (const a of agents) Object.assign(a, { router: join9(a.list, rows) });
  const stopped = new Set(agents.flatMap(a => stoppedIds(a.recs)));
  for (const a of agents) { a.abandoned = stopped.has(a.id); delete a.recs; delete a.list; }
  return { session: basename(main, '.jsonl'), routerDb: rows !== null, phases: byPhase(agents), agents };
}

const M = n => (n / 1e6).toFixed(1) + 'M';
const k = n => Math.round(n / 1e3) + 'k';
const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m.split('/').pop()}:${n}`).join(' ');

export function render(s) {
  const L = [];
  const sum = s.agents.reduce((t, a) => ({ cost: t.cost + a.router.cost, cum: t.cum + a.cumulative, rw: t.rw + a.rewriteTokens, err: t.err + a.toolErrors, rerun: t.rerun + a.reruns, ab: t.ab + (a.abandoned ? 1 : 0), un: t.un + a.router.unmatched }), { cost: 0, cum: 0, rw: 0, err: 0, rerun: 0, ab: 0, un: 0 });
  L.push(`## ${s.session}`);
  L.push(`total: cost $${sum.cost.toFixed(2)}${s.routerDb ? '' : ' (no 9router DB)'} | cumulative ${M(sum.cum)} | cache rewrites ${M(sum.rw)} | reruns ${sum.rerun} | tool errors ${sum.err} | abandoned agents ${sum.ab} | unmatched calls ${sum.un}`);
  L.push('');
  L.push('| phase | agents | cost | % | top agent | max ctx | calls >' + k(HIGH_CTX) + ' | errors | top re-read |');
  L.push('|-|-|-|-|-|-|-|-|-|');
  for (const p of s.phases) {
    const pct = sum.cost ? Math.round(p.cost / sum.cost * 100) : 0;
    const er = p.toolCalls ? ` (${(p.toolErrors / p.toolCalls * 100).toFixed(1)}%)` : '';
    L.push(`| ${p.phase} | ${p.agents} | $${p.cost.toFixed(2)} | ${pct}% | $${p.topCost.toFixed(2)} | ${k(p.maxCtx)} | ${p.highCalls} | ${p.toolErrors}${er} | ${p.topReread > 3 ? 'x' + p.topReread : '-'} |`);
  }
  L.push('');
  L.push('| agent | cost | calls | cumulative | max ctx | high ctx | compacts | agent reports | cache hit | rewrites | reads/files (top) | reruns | errors | abandoned | served | phase | task |');
  L.push('|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|');
  const rows = [...s.agents].filter(a => a.calls > 0 || a.abandoned).sort((a, b) => b.router.cost - a.router.cost || b.cumulative - a.cumulative);
  for (const a of rows) {
    const rr = a.rereads;
    L.push(`| ${a.id.slice(0, 8)} | $${a.router.cost.toFixed(2)} | ${a.calls} | ${M(a.cumulative)} | ${k(a.maxCtx)} | ${a.highCalls ? `${a.highCalls} (${M(a.highTokens)})` : ''} | ${a.compacts || ''} | ${a.agentOutput.reports ? `${a.agentOutput.reports} (${k(a.agentOutput.tokens)})` : ''} | ${a.router.cacheHit === null ? '-' : (a.router.cacheHit * 100).toFixed(0) + '%'} | ${a.rewrites} | ${rr.reads}/${rr.files}${rr.topCount > 3 ? ` (${basename(rr.topFile)} x${rr.topCount})` : ''} | ${a.reruns} | ${a.toolErrors} | ${a.abandoned ? 'yes' : ''} | ${top(a.router.served) || top(a.transcriptModels)} | ${a.phase} | ${(a.description || a.firstPrompt).slice(0, 50).replace(/\|/g, '/')} |`);
  }
  return L.join('\n');
}

async function main(argv) {
  const json = argv.includes('--json');
  const pi = argv.indexOf('--projects');
  const projects = pi >= 0 ? argv[pi + 1] : join(homedir(), '.claude/projects');
  const ids = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--projects');
  if (!ids.length) { console.error(USAGE); process.exit(2); }
  const out = [];
  for (const id of ids) {
    const f = resolve(id, projects);
    if (!f) { console.error(`not found: ${id}`); process.exitCode = 1; continue; }
    out.push(await analyseSession(f));
  }
  console.log(json ? JSON.stringify(out, null, 2) : out.map(render).join('\n\n'));
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
