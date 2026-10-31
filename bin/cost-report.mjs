// `bank cost`: ingest, then the ledger (bin/cost-ledger.mjs) aggregated per window and project into tables, rendered as text,
// JSON or one self-contained HTML page. Domain module; imports node: builtins, paths.mjs, time.mjs, logs.mjs, frontmatter.mjs,
// cc-usage.mjs, cost-ledger.mjs, cost-ingest.mjs. One owner of the table shapes and cell formatting: text and HTML print the cells `tables()` returns.
import { join } from 'node:path';
import { writeFileSync, statSync } from 'node:fs';
import { BANK, dirs, mds, load2 } from './paths.mjs';
import { today } from './time.mjs';
import { logs } from './logs.mjs';
import { parse } from './frontmatter.mjs';
import { modelFamily } from './cc-usage.mjs';
import { readLedger, ledgerFile, dashboardFile, ensureCostDir } from './cost-ledger.mjs';
import { ingest } from './cost-ingest.mjs';

export const ALL = '(all)';
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const tokOf = r => (r.in || 0) + (r.cw || 0) + (r.cr || 0) + (r.out || 0);
const group = (a, key) => { const m = new Map(); for (const x of a) { const k = key(x); (m.get(k) || m.set(k, []).get(k)).push(x); } return m; };

// Window start (local day) of the last `days` days, today included.
export const fromDay = (days, now = new Date()) => { const d = new Date(now); d.setDate(d.getDate() - (days - 1)); return today(d); };

// Ledger rows of the window, with the project of a curate run's usage rows taken from its run dir (a manual run's subagents
// may run from another cwd); usage naming a run with no run dir in this bank (a smoke test's scratch bank) is no run.
// usd-day rows have no project: they are all 9router traffic on this machine.
export function windowRows(rows, from) {
  const runProject = new Map(rows.filter(r => r.k === 'curate').map(r => [r.run, r.project || '?']));
  const link = r => r.k !== 'usage' || !r.run ? r : runProject.has(r.run) ? { ...r, project: runProject.get(r.run) === '?' ? r.project : runProject.get(r.run) }
    : { ...r, run: '', agent: r.agent === 'orchestrator' ? 'main' : r.agent };
  return rows.filter(r => r.k !== 'none' && /^\d/.test(r.day || '') && r.day >= from).map(link);
}

const money = u => ({ usd: sum(u, r => r.usd), est: sum(u, r => r.usdEst), unpriced: sum(u, r => r.unpriced) });

// Numbers of one scope (all projects, or one): every table reads this, never the rows. Models are grouped by modelFamily(), so a
// background `haiku` row and a transcript `claude-haiku-5-5` row are one model.
const earliestDay = rows => rows.filter(r => r.k === 'usd-day').reduce((a, r) => !a || r.day < a ? r.day : a, '');

// earliest: first 9router day of the whole ledger (the window may start later); defaults to the given rows.
export function aggregate(rows, project = ALL, earliest = earliestDay(rows)) {
  const mine = project === ALL ? rows : rows.filter(r => r.project === project);
  const usage = mine.filter(r => r.k === 'usage').map(r => ({ ...r, model: modelFamily(r.model) })), ret = mine.filter(r => r.k === 'retrieval'), cur = mine.filter(r => r.k === 'curate');
  const router = rows.filter(r => r.k === 'usd-day');
  const usageSum = u => ({ msgs: sum(u, r => r.msgs), joined: sum(u, r => r.joined), tok: sum(u, tokOf), in: sum(u, r => r.in), cw: sum(u, r => r.cw), cr: sum(u, r => r.cr), out: sum(u, r => r.out), ...money(u) });
  const runs = cur.map(c => {
    const u = usage.filter(r => r.run === c.run), agents = u.filter(r => r.agent !== 'orchestrator'), m = money(agents);
    const roles = [...group(u, r => r.agent + '|' + r.model)].map(([k, g]) => {
      const [agent, model] = k.split('|');
      return { agent, model, calls: sum(g, r => r.calls) || null, ...usageSum(g), unknown: sum(g, r => r.unknown), budgetBound: sum(g, r => r.budgetBound) };
    });
    const notes = (c.notesNew || 0) + (c.notesUpdated || 0), total = m.usd + m.est;
    return { ...c, roles, seen: agents.length > 0, agentsTok: sum(agents, tokOf), agentsUsd: total, orchTok: sum(u.filter(r => r.agent === 'orchestrator'), tokOf),
      unknown: sum(u, r => r.unknown), budgetBound: sum(u, r => r.budgetBound), usdPerNote: notes && agents.length ? total / notes : null, usdPerRule: c.rulesApplied && agents.length ? total / c.rulesApplied : null };
  }).sort((a, b) => (b.run > a.run) - (b.run < a.run));
  const byAgentModel = [...group(usage, r => r.agent + '|' + r.model)].map(([k, g]) => { const [agent, model] = k.split('|'); return { agent, model, ...usageSum(g) }; });
  const byModel = [...group(usage.filter(r => !r.bg), r => r.model)].map(([model, g]) => ({ model, ...usageSum(g) }));
  const routerByDay = group(router, r => r.day), usageByDay = group(usage, r => r.day), retByDay = group(ret, r => r.day);
  const days = [...new Set([...usageByDay.keys(), ...retByDay.keys(), ...routerByDay.keys()])].sort().reverse();
  const allUsageByDay = group(rows.filter(r => r.k === 'usage'), r => r.day);
  const byDay = days.map(day => {
    const u = usageByDay.get(day) || [], rc = sum(routerByDay.get(day) || [], r => r.cost);
    return { day, ...usageSum(u), curateUsd: sum(u.filter(r => r.run), r => (r.usd || 0) + (r.usdEst || 0)), retrievalTok: sum(retByDay.get(day) || [], r => r.tok),
      routerUsd: rc, joinedShare: rc ? sum(allUsageByDay.get(day) || [], r => r.usd) / rc : null };
  });
  const retrieval = [...group(ret, r => r.surface)].map(([surface, g]) => ({ surface, n: sum(g, r => r.n), tok: sum(g, r => r.tok), carried: sum(g, r => r.carried), shown: sum(g, r => r.shown), readThrough: sum(g, r => r.readThrough) }));
  const routerByModel = [...group(router, r => r.model)].map(([model, g]) => ({ model, requests: sum(g, r => r.requests), tokens: sum(g, r => r.tokens), cost: sum(g, r => r.cost) }));
  const curateUsage = usage.filter(r => r.run);
  return {
    project, priced: !!earliest, earliestPriced: earliest,
    totals: [['all', usage], ['curate runs', curateUsage], ['other sessions', usage.filter(r => !r.run)]].map(([scope, u]) => ({ scope, ...usageSum(u) })),
    sessions: new Set(usage.filter(r => r.session).map(r => r.session)).size,
    runs, byAgentModel, byModel, byDay, retrieval, routerByModel,
  };
}

// Valid knowledge notes, rules and uncurated logs and stubs per scope, from the bank files (read only).
export function snapshot(bank = BANK) {
  const projects = [...new Set(['knowledge', 'rules', 'work'].flatMap(l => dirs(join(bank, l))))].sort();
  return projects.map(p => {
    const notes = mds(join(bank, 'knowledge', p)).filter(f => !parse(load2(join(bank, 'knowledge', p, f))).fm?.invalid_at).length;
    let lg = { real: [], stubs: 0 }; try { lg = logs(p, bank); } catch { /* unreadable */ }
    return { project: p, notes, rules: mds(join(bank, 'rules', p)).length, logs: lg.real.length, stubs: lg.stubs };
  }).filter(s => s.notes || s.rules || s.logs || s.stubs);
}

// Cell formatting, one owner: {t: text, v: sort value}.
const fTok = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n || 0));
const fUsd = n => n == null ? 'n/a' : n >= 1 ? '$' + n.toFixed(2) : '$' + n.toFixed(3);
const fPct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
const c = (t, v = t) => ({ t: String(t), v });
const tok = n => c(fTok(n || 0), n || 0), int = n => n == null ? c('-', -1) : c(n, n), txt = s => c(s ?? '-', s ?? '');
const pct = (a, b) => c(fPct(a, b), b ? a / b : -1);

// The dashboard tables of one aggregate: [{id, title, note, cols, rows: [[{t, v}]]}].
export function tables(A, snap = []) {
  const usd = (u, e) => A.priced ? c(fUsd(u + e), u + e) : c('n/a', -1);
  const estShare = (u, e) => A.priced ? pct(e, u + e) : c('-', -1);
  const T = [];
  T.push({ id: 'totals', title: 'Totals', note: `USD = real (joined to a 9router request) + est. (7-day family rate); unpriced tokens have neither. curate runs = agents + orchestrator.${A.priced ? ` 9router priced from ${A.earliestPriced}.` : ' No 9router db: USD n/a.'} ${A.sessions} sessions.`,
    cols: ['scope', 'msgs', 'tokens', 'USD', 'est. share', 'unpriced tok', 'joined msgs'],
    rows: A.totals.map(t => [txt(t.scope), int(t.msgs), tok(t.tok), usd(t.usd, t.est), estShare(t.usd, t.est), tok(t.unpriced), pct(t.joined, t.msgs)]) });
  T.push({ id: 'runs', title: 'Curate runs: outcomes and cost', note: 'USD excludes the orchestrator (its window may hold other work). unknown = calls with no result; bound = their --max-budget-usd. - = file missing, or no usage found (a background run before agents.jsonl, or transcripts cleaned); partial = older or stopped run.',
    cols: ['run', 'project', 'mode', 'units', 'logs', 'stubs', 'facts', 'lessons', 'drops', 'notes new', 'updated', 'skipped', 'drafts', 'applied', 'rules', 'declined', 'vetoed', 'committed', 'agents tok', 'USD', 'unknown (bound)', 'USD/note', 'USD/rule', 'orch tok'],
    rows: A.runs.map(r => [txt(r.run), txt(r.project), txt(r.mode + (r.partial ? ' partial' : '')), int(r.units), int(r.logs), int(r.stubs), int(r.facts), int(r.lessons), int(r.drops), int(r.notesNew), int(r.notesUpdated), int(r.notesSkipped), int(r.drafts), int(r.applied), int(r.rulesApplied), int(r.declined), int(r.vetoed), txt(r.committed ? 'yes' : 'no'),
      r.seen ? tok(r.agentsTok) : c('-', -1), !r.seen ? c('-', -1) : A.priced ? c(fUsd(r.agentsUsd), r.agentsUsd) : c('n/a', -1), !r.seen ? c('-', -1) : c(r.unknown ? `${r.unknown} (<=${fUsd(r.budgetBound)})` : '0', r.budgetBound), r.usdPerNote == null || !A.priced ? c('-', -1) : c(fUsd(r.usdPerNote), r.usdPerNote), r.usdPerRule == null || !A.priced ? c('-', -1) : c(fUsd(r.usdPerRule), r.usdPerRule), tok(r.orchTok)]) });
  T.push({ id: 'roles', title: 'Curate runs: by agent and model', note: 'calls = background calls (agents.jsonl); manual runs show messages only.',
    cols: ['run', 'agent', 'model', 'calls', 'msgs', 'tokens', 'USD', 'est. share', 'unknown (bound)'],
    rows: A.runs.flatMap(r => r.roles.map(x => [txt(r.run), txt(x.agent), txt(x.model), int(x.calls), int(x.msgs), tok(x.tok), usd(x.usd, x.est), estShare(x.usd, x.est), c(x.unknown ? `${x.unknown} (<=${fUsd(x.budgetBound)})` : '0', x.budgetBound)])) });
  T.push({ id: 'agents', title: 'Agent x model', note: 'agent: main session, orchestrator (inside a curate window) or the subagent type (critics merged).',
    cols: ['agent', 'model', 'msgs', 'in', 'cache write', 'cache read', 'out', 'USD', 'est. share', 'unpriced tok'],
    rows: A.byAgentModel.sort((a, b) => b.usd + b.est - a.usd - a.est || b.tok - a.tok).map(x => [txt(x.agent), txt(x.model), int(x.msgs), tok(x.in), tok(x.cw), tok(x.cr), tok(x.out), usd(x.usd, x.est), estShare(x.usd, x.est), tok(x.unpriced)]) });
  T.push({ id: 'models', title: 'Models: 9router match', note: 'joined = transcript messages matched to one 9router request; the rest are estimated or unpriced.',
    cols: ['model', 'msgs', 'joined', 'match', 'tokens', 'USD', 'est. share'],
    rows: A.byModel.sort((a, b) => b.msgs - a.msgs).map(x => [txt(x.model), int(x.msgs), int(x.joined), pct(x.joined, x.msgs), tok(x.tok), usd(x.usd, x.est), estShare(x.usd, x.est)]) });
  T.push({ id: 'days', title: 'By day', note: 'curate USD = agents + orchestrator. 9router USD is all traffic on this machine; joined share = transcript USD joined that day / 9router USD that day.',
    cols: ['day', 'msgs', 'tokens', 'USD', 'est. share', 'curate USD', 'retrieval tok', '9router USD', 'joined share'],
    rows: A.byDay.map(d => [txt(d.day), int(d.msgs), tok(d.tok), usd(d.usd, d.est), estShare(d.usd, d.est), A.priced ? c(fUsd(d.curateUsd), d.curateUsd) : c('n/a', -1), tok(d.retrievalTok), A.priced ? c(fUsd(d.routerUsd), d.routerUsd) : c('n/a', -1), d.joinedShare == null ? c('-', -1) : c(Math.round(100 * d.joinedShare) + '%', d.joinedShare)]) });
  T.push({ id: 'retrieval', title: 'Retrieval by surface', note: 'Tokens only: an output is paid inside the next prompt with its cache mix. carried = tokens x later messages until compaction (mostly cache reads). read-through = shown notes later Read: a lower bound of use.',
    cols: ['surface', 'outputs', 'tokens', 'tok/output', 'carried', 'shown', 'read-through', 'rate'],
    rows: A.retrieval.sort((a, b) => b.tok - a.tok).map(x => [txt(x.surface), int(x.n), tok(x.tok), tok(x.n ? x.tok / x.n : 0), tok(x.carried), int(x.shown), int(x.readThrough), pct(x.readThrough, x.shown)]) });
  T.push({ id: 'router', title: '9router by model', note: 'All 9router traffic on this machine in the window, not only the bank.',
    cols: ['model', 'requests', 'tokens', 'USD'],
    rows: A.routerByModel.sort((a, b) => b.cost - a.cost).map(x => [txt(x.model), int(x.requests), tok(x.tokens), c(fUsd(x.cost), x.cost)]) });
  const sn = A.project === ALL ? snap : snap.filter(s => s.project === A.project);
  T.push({ id: 'bank', title: 'Bank snapshot (now)', note: 'Valid knowledge notes, rules and uncurated logs and stubs per scope.',
    cols: ['scope', 'notes', 'rules', 'uncurated logs', 'stubs'], rows: sn.map(s => [txt(s.project), int(s.notes), int(s.rules), int(s.logs), int(s.stubs)]) });
  return T;
}

export function renderText(T, head = []) {
  const out = [...head];
  for (const t of T) {
    out.push('', `## ${t.title}`, t.note);
    if (!t.rows.length) { out.push('(none)'); continue; }
    const w = t.cols.map((h, i) => Math.max(h.length, ...t.rows.map(r => r[i].t.length)));
    const line = cells => cells.map((s, i) => i ? s.padStart(w[i]) : s.padEnd(w[i])).join('  ').trimEnd();
    out.push(line(t.cols), ...t.rows.map(r => line(r.map(x => x.t))));
  }
  return out.join('\n') + '\n';
}

// One self-contained page: the per-project tables embedded as JSON (`<` escaped), drawn with textContent only; a project
// filter and click-to-sort columns; no network.
export function renderHtml(byProject, head) {
  const data = JSON.stringify({ head, byProject }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><title>bank cost</title><style>
body{font:13px system-ui,sans-serif;margin:16px;color:#222}table{border-collapse:collapse;margin:4px 0 18px}td,th{padding:2px 8px;border-bottom:1px solid #ddd;white-space:nowrap}
th{cursor:pointer;background:#f4f4f4;text-align:right}td{text-align:right}td:first-child,th:first-child{text-align:left}p.n{color:#666;margin:2px 0;max-width:1100px}.w{overflow-x:auto}
</style></head><body><h1>bank cost</h1><div id="h"></div><label>project <select id="p"></select></label><div id="t"></div>
<script>
const D=${data};const E=(t,s,p)=>{const e=document.createElement(t);if(s!=null)e.textContent=s;if(p)p.appendChild(e);return e;};
for(const l of D.head){E('p',l,document.getElementById('h')).className='n';}
const sel=document.getElementById('p');for(const k of Object.keys(D.byProject)){E('option',k,sel).value=k;}
function draw(){const root=document.getElementById('t');root.replaceChildren();for(const t of D.byProject[sel.value]){E('h2',t.title,root);E('p',t.note,root).className='n';
if(!t.rows.length){E('p','(none)',root);continue;}const w=E('div',null,root);w.className='w';const tb=E('table',null,w),hr=E('tr',null,E('thead',null,tb)),bd=E('tbody',null,tb);let dir=1,col=-1;
const fill=()=>{bd.replaceChildren();for(const r of t.rows){const tr=E('tr',null,bd);for(const x of r)E('td',x.t,tr);}};
t.cols.forEach((h,i)=>{E('th',h,hr).onclick=()=>{dir=col===i?-dir:-1;col=i;t.rows.sort((a,b)=>(a[i].v>b[i].v?1:a[i].v<b[i].v?-1:0)*dir);fill();};});fill();}}
sel.onchange=draw;draw();
</script></body></html>
`;
}

// Projects of the window, the all-projects scope first.
export const projectsOf = rows => [ALL, ...[...new Set(rows.filter(r => r.project && r.project !== '?').map(r => r.project))].sort()];

export const USAGE = 'usage: bank.mjs cost [--days N] [--project p] [--html [--out <file>]] [--json] [--ingest [--bg]] [--no-ingest]';

export function parseArgs(a) {
  const o = { days: 30, project: '', html: false, out: '', json: false, ingestOnly: false, noIngest: false };
  for (let i = 0; i < a.length; i++) {
    const x = a[i], v = () => a[++i];
    if (x === '--days') { o.days = Number(v()); if (!Number.isInteger(o.days) || o.days < 1) return null; }
    else if (x === '--project') { o.project = v(); if (!o.project) return null; }
    else if (x === '--out') { o.out = v(); if (!o.out) return null; }
    else if (x === '--html') o.html = true;
    else if (x === '--json') o.json = true;
    else if (x === '--ingest') o.ingestOnly = true;
    else if (x === '--no-ingest') o.noIngest = true;
    else return null;
  }
  if (o.out && !o.html) return null;
  return o;
}

// The command: ingest (unless --no-ingest), then render. Returns the exit code.
export async function cost(args, { bank = BANK, env = process.env, now = new Date(), out = s => process.stdout.write(s), err = s => process.stderr.write(s) } = {}) {
  const o = parseArgs(args);
  if (!o) { err(USAGE + '\n'); return 2; }
  const head = [];
  if (!o.noIngest) {
    const r = await ingest({ bank, env, progress: m => err(m + '\n') });
    if (r.skipped) { let at = ''; try { at = statSync(ledgerFile(bank)).mtime.toISOString(); } catch { /* none yet */ } head.push(`ingest running elsewhere; data as of ${at || 'never'}`); }
    else if (o.ingestOnly) { err(`cost: ingested ${r.transcripts} transcripts, ${r.runs} runs, ${r.routerDays} 9router days\n`); return 0; }
  }
  if (o.ingestOnly) return 0;
  const all = readLedger(bank), from = fromDay(o.days, now), rows = windowRows(all, from), earliest = earliestDay(all);
  head.unshift(`bank cost ${from}..${today(now)} (${o.days} days)${o.project ? `, project ${o.project}` : ''}; ledger ${ledgerFile(bank)}`);
  const snap = snapshot(bank), scopes = o.project ? [o.project] : projectsOf(rows);
  if (o.json) { out(JSON.stringify({ head, ...aggregate(rows, scopes[0], earliest), snapshot: snap }, null, 1) + '\n'); return 0; }
  if (o.html) {
    if (!o.out) ensureCostDir(bank);
    const file = o.out || dashboardFile(bank);
    writeFileSync(file, renderHtml(Object.fromEntries(scopes.map(p => [p, tables(aggregate(rows, p, earliest), snap)])), head));
    out(file + '\n');
    return 0;
  }
  out(renderText(tables(aggregate(rows, scopes[0], earliest), snap), head));
  return 0;
}
