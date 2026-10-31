// Cost ingest: Claude Code transcripts, curate run dirs and 9router into the cost ledger (bin/cost-ledger.mjs), incrementally.
// Domain module; imports node: builtins, paths.mjs, time.mjs, tokens.mjs, cc-usage.mjs, router-usage.mjs, curate-runs.mjs, curate-bg-agent.mjs, cost-ledger.mjs.
// Rows hold numbers, ids, names and paths only, never prompt or tool text.
import { readFileSync, readdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { join, basename } from 'node:path';
import { BANK, curateCache, projectOf } from './paths.mjs';
import { today } from './time.mjs';
import { tokenCost } from './tokens.mjs';
import { projectsDir, subagentDir, usageByMessage, agentLabel } from './cc-usage.mjs';
import { routerDb, readRouter, byOutput, joinRouter, rateOf, priceFamily } from './router-usage.mjs';
import { runCounts, readAgentRows } from './curate-runs.mjs';
import { ROLES, BG_MODEL } from './curate-bg-agent.mjs';
import { appendGen, readSeen, writeSeen, withIngestLock, compact } from './cost-ledger.mjs';

// Bump when a parse rule changes: the next ingest re-reads every source, so no row keeps an old rule.
export const PARSE_V = 5;
const dayOf = ms => today(new Date(ms));
const records = text => text.split('\n').flatMap(l => { try { return l.trim() ? [{ r: JSON.parse(l), raw: l }] : []; } catch { return []; } });
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x?.text || '').join('\n') : '';
export const RUN_RE = /\.cache\/curate\/(\d{8}-\d{6}-[\w.-]+?)\//;
// Curate agents whose usage links to a run: today's ROLES plus `curate-dedup`, retired by the funnel rewrite but present in old runs.
const CURATE_AGENTS = new Set([...Object.values(ROLES).map(r => r.agent), 'curate-dedup']);
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A run dir under one of the bank's roots (a smoke test's scratch bank names runs too, but they are not this bank's runs).
const bankRunRe = roots => !roots.length ? /$^/ : new RegExp(`(?:${roots.map(reEsc).join('|')})/${RUN_RE.source}`);
// Matched on the raw JSON line, where a preceding newline is the two characters `\n` (so no `\b` before `run`).
const PREP_RE = /(?:^|\\n|[^\w])run (\d{8}-\d{6}-[\w.-]+) [\w.-]+: \d+ units/;
// Conversation records; others (`api-request-blob`, `queue-operation`) repeat message content without a timestamp.
const CONV = new Set(['user', 'assistant', 'attachment']);

// Retrieval surface of one tool call, one owner of the match rule; null = not a bank read. Bash: `bank.mjs search|recent|context <sub>`
// anywhere (calls are often wrapped: `cd x && node ".../bank.mjs" search ...`) or a `bank` command word; a Bash `context <sub>` (skills,
// curate agents) is `context <sub> (bash)`, apart from the SessionStart injection. Read: paths under the bank (any of its spellings).
export function surfaceOf(block, bankRoots) {
  if (block?.type !== 'tool_use') return null;
  if (block.name === 'Bash') {
    const m = /(?:bank\.mjs"?|(?:^|[;&|(]\s*)bank)\s+(search|recent|context\s+[a-z][\w-]*)\b/.exec(block.input?.command || '');
    return !m ? null : m[1].startsWith('context') ? m[1].replace(/\s+/, ' ') + ' (bash)' : m[1];
  }
  if (block.name !== 'Read') return null;
  const p = block.input?.file_path || '';
  for (const b of bankRoots) {
    if (p.startsWith(b + '/knowledge/')) return 'note read';
    if (p.startsWith(b + '/work/') && p.includes('/log/')) return 'log read';
  }
  return null;
}
const shownOf = (surface, text) => surface.startsWith('context index') ? [...text.matchAll(/^- ([\w.-]+):/gm)].map(m => m[1])
  : surface === 'search' ? [...text.matchAll(/^knowledge\/[^\t\n]*?([\w.-]+)\.md\t/gm)].map(m => m[1]) : [];

// One transcript (main or subagent) into usage and retrieval rows.
// ctx: {session, agent ('main' or a subagent label), bankRoots, idx (byOutput of 9router), rate(model, day)}.
export function parseTranscript(text, ctx) {
  const R = records(text), recs = R.map(x => x.r);
  const cwd = recs.find(r => r?.cwd)?.cwd || '', project = projectOf(cwd);
  // run link: a curate subagent names its run dir in its first records (another subagent naming one is not curate work); a main transcript has orchestrator windows from the prep line to the last record naming the run.
  const runRe = bankRunRe((ctx.bankRoots || []).map(b => b.replace(/\/+$/, '')));
  const subRun = CURATE_AGENTS.has(ctx.agent) ? (R.slice(0, 3).map(x => runRe.exec(x.raw)?.[1]).find(Boolean) || '') : '';
  const windows = [];
  if (ctx.agent === 'main') {
    R.forEach((x, i) => {
      if (x.r?.type !== 'user') return;
      const m = PREP_RE.exec(x.raw);
      if (!m || windows.some(w => w.run === m[1])) return;
      let end = i; for (let j = R.length - 1; j > i; j--) if (R[j].raw.includes(m[1])) { end = j; break; }
      windows.push({ run: m[1], start: i, end });
    });
  }
  const runAt = i => subRun || windows.find(w => i >= w.start && i <= w.end)?.run || '';
  const msMs = i => Date.parse(recs[i]?.timestamp) || 0;

  const usage = new Map(), msgIdx = [], taken = new Set();
  for (const e of usageByMessage(recs).values()) {
    if (e.model === '<synthetic>') continue; // Claude Code's local placeholder message: no API call
    const ms = msMs(e.i), day = ms ? dayOf(ms) : '?', run = runAt(e.i);
    const agent = ctx.agent === 'main' && run ? 'orchestrator' : ctx.agent;
    const key = [day, agent, e.model, run].join('|');
    let u = usage.get(key);
    if (!u) usage.set(key, u = { k: 'usage', day, project, session: ctx.session, agent, model: e.model, run, msgs: 0, joined: 0, in: 0, cw: 0, cr: 0, out: 0, usd: 0, usdEst: 0, unpriced: 0 });
    u.msgs++; u.in += e.input; u.cw += e.cw; u.cr += e.cr; u.out += e.out;
    const tok = e.input + e.cw + e.cr + e.out, hit = ctx.idx && joinRouter({ ms, out: e.out, prompt: e.input + e.cw + e.cr }, ctx.idx, taken);
    if (hit) { u.usd += hit.cost; u.joined++; }
    else { const rate = ctx.rate?.(e.model, day); if (rate != null) u.usdEst += tok * rate; else u.unpriced += tok; }
    msgIdx.push(e.i);
  }
  msgIdx.sort((a, b) => a - b);

  // retrieval: SessionStart context attachments, bank search/recent calls, note and log Reads.
  const bounds = R.map((x, i) => x.r?.type === 'system' && x.r?.subtype === 'compact_boundary' ? i : -1).filter(i => i >= 0);
  const carriedFrom = i => { const stop = bounds.find(b => b > i) ?? Infinity; return msgIdx.filter(j => j > i && j < stop).length; };
  const outs = [], calls = new Map(), reads = new Set();
  R.forEach(({ r }, i) => {
    if (!CONV.has(r?.type)) return;
    const a = r?.attachment;
    if (a?.type === 'hook_success' && a.hookEvent === 'SessionStart') {
      const m = /bank\.mjs"?\s+context\s+(\w+)/.exec(a.command || '');
      if (m) outs.push({ i, surface: 'context ' + m[1], text: a.stdout || '' });
    }
    for (const b of Array.isArray(r?.message?.content) ? r.message.content : []) {
      if (b?.type === 'tool_use') {
        const s = surfaceOf(b, ctx.bankRoots);
        if (s) calls.set(b.id, s);
        if (b.name === 'Read' && s === 'note read') reads.add({ i, slug: basename(b.input.file_path).replace(/\.md$/, '') });
      } else if (b?.type === 'tool_result' && calls.has(b.tool_use_id)) outs.push({ i, surface: calls.get(b.tool_use_id), text: textOf(b.content) });
    }
  });
  const ret = new Map();
  for (const o of outs) {
    const ms = msMs(o.i), day = ms ? dayOf(ms) : '?', key = [day, o.surface].join('|');
    let x = ret.get(key);
    if (!x) ret.set(key, x = { k: 'retrieval', day, project, session: ctx.session, agent: ctx.agent, surface: o.surface, n: 0, tok: 0, carried: 0, shown: 0, readThrough: 0 });
    const tok = tokenCost(Buffer.byteLength(o.text)), shown = shownOf(o.surface, o.text);
    x.n++; x.tok += tok; x.carried += tok * carriedFrom(o.i); x.shown += shown.length;
    const later = new Set([...reads].filter(rd => rd.i > o.i).map(rd => rd.slug));
    x.readThrough += new Set(shown.filter(s => later.has(s))).size;
  }
  return [...usage.values(), ...ret.values()];
}

// One run dir into a curate row plus one usage row per background agent role (agents.jsonl; background runs leave no transcript).
export function parseRun(dir, rate) {
  const id = basename(dir), c = runCounts(dir);
  const day = c.started ? dayOf(c.started) : `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`;
  const rows = [{ k: 'curate', day, run: id, ...c }];
  const by = new Map();
  for (const a of readAgentRows(dir)) {
    const agent = ROLES[a.role]?.agent || a.role, model = a.model || BG_MODEL; // a call with no result json has model null; every call requests BG_MODEL
    let u = by.get(agent);
    if (!u) by.set(agent, u = { k: 'usage', day, project: c.project || '?', session: '', agent, model, run: id, bg: true, msgs: 0, in: 0, cw: 0, cr: 0, out: 0, usd: 0, usdEst: 0, unpriced: 0, calls: 0, failed: 0, unknown: 0, budgetBound: 0, reportedUsd: 0, ms: 0 });
    u.calls++; u.ms += a.ms || 0;
    if (!a.ok) u.failed++;
    if (typeof a.reportedUsd === 'number') u.reportedUsd += a.reportedUsd;
    if (a.in == null) { u.unknown++; u.budgetBound += ROLES[a.role]?.budgetUsd || 0; continue; }
    u.msgs++; u.in += a.in; u.cw += a.cw || 0; u.cr += a.cr || 0; u.out += a.out || 0;
    const tok = a.in + (a.cw || 0) + (a.cr || 0) + (a.out || 0), r = rate(model, day);
    if (r != null) u.usdEst += tok * r; else u.unpriced += tok;
  }
  return [...rows, ...by.values()];
}

// 9router requests into usd-day rows per local day and model.
export function routerDays(reqs) {
  const m = new Map();
  for (const q of reqs) {
    const day = dayOf(q.ms), key = day + '|' + q.model;
    let d = m.get(key);
    if (!d) m.set(key, d = { k: 'usd-day', day, model: q.model, cost: 0, tokens: 0, requests: 0 });
    d.cost += q.cost; d.tokens += q.p + q.c; d.requests++;
  }
  return [...m.values()];
}

// Transcript files: <projects>/<slug>/<session>.jsonl and their <session>/subagents/agent-<id>.jsonl.
export function transcriptFiles(root) {
  const out = [];
  const ls = d => { try { return readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  for (const p of ls(root)) {
    if (!p.isDirectory()) continue;
    const pd = join(root, p.name);
    for (const f of ls(pd)) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
      const main = join(pd, f.name), session = f.name.replace(/\.jsonl$/, '');
      out.push({ file: main, session, agent: 'main' });
      for (const s of ls(subagentDir(main))) {
        if (!s.isFile() || !/^agent-.+\.jsonl$/.test(s.name)) continue;
        const sf = join(subagentDir(main), s.name);
        let type; try { type = JSON.parse(readFileSync(sf.replace(/\.jsonl$/, '.meta.json'), 'utf8')).agentType; } catch { /* no meta */ }
        out.push({ file: sf, session, agent: agentLabel(type) });
      }
    }
  }
  return out;
}

const sig = f => { try { const s = statSync(f); return `${s.size}:${Math.floor(s.mtimeMs)}`; } catch { return ''; } };
const runSig = d => { let m = 0; const walk = x => { for (const e of readdirSync(x, { withFileTypes: true })) { const p = join(x, e.name); if (e.isDirectory()) { if (e.name === 'writer') walk(p); } else m = Math.max(m, statSync(p).mtimeMs); } }; try { walk(d); } catch { /* gone */ } return String(Math.floor(m)); };

// Incremental ingest under the ingest lock. Returns {skipped} when another ingest holds the lock, else counts of re-read sources.
export async function ingest({ bank = BANK, env = process.env, progress = () => {}, now = Date.now() } = {}) {
  return withIngestLock(bank, async () => {
    let seen = readSeen(bank); const gen = now;
    if (seen.v !== PARSE_V) seen = { v: PARSE_V, files: {}, runs: {}, routerDay: '' };
    const reqs = await readRouter(env.COST_ROUTER_DB || routerDb(env)) || [];
    const days = routerDays(reqs), idx = reqs.length ? byOutput(reqs) : null;
    const rate = (model, day) => rateOf(days, priceFamily(model), day);
    const bankRoots = [...new Set([bank, (() => { try { return realpathSync(bank); } catch { return bank; } })()].map(b => b.replace(/\/+$/, '')))];
    const done = { transcripts: 0, runs: 0, routerDays: 0 };

    const all = transcriptFiles(projectsDir(env)), live = new Set(all.map(t => t.file));
    // a cleaned transcript keeps its ledger rows, not its seen entry; an empty listing (another CLAUDE_CONFIG_DIR, e.g. eval) prunes nothing
    if (all.length) for (const f of Object.keys(seen.files)) if (!live.has(f)) delete seen.files[f];
    const files = all.filter(t => sig(t.file) && seen.files[t.file] !== sig(t.file));
    let batch = {};
    const flush = () => { if (Object.keys(batch).length) { appendGen(bank, batch, gen); batch = {}; writeSeen(bank, seen); } };
    files.forEach((t, n) => {
      const s = sig(t.file);
      try { batch[t.file] = parseTranscript(readFileSync(t.file, 'utf8'), { session: t.session, agent: t.agent, bankRoots, idx, rate }); } catch { return; }
      seen.files[t.file] = s; done.transcripts++;
      if (n % 200 === 199) { flush(); progress(`cost: ingested ${n + 1}/${files.length} transcripts`); }
    });
    flush();

    const cache = curateCache(bank);
    for (const id of existsSync(cache) ? readdirSync(cache) : []) {
      const d = join(cache, id);
      if (!existsSync(join(d, 'units.json'))) continue;
      const s = runSig(d);
      if (seen.runs[id] === s) continue;
      batch['run:' + id] = parseRun(d, rate); seen.runs[id] = s; done.runs++;
    }
    const from = seen.routerDay;
    for (const d of days) if (d.day >= from) (batch['9router:' + d.day] ||= []).push(d);
    done.routerDays = Object.keys(batch).filter(k => k.startsWith('9router:')).length;
    if (days.length) seen.routerDay = days.reduce((a, d) => d.day > a ? d.day : a, '');
    flush();
    compact(bank);
    return done;
  });
}
