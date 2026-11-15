#!/usr/bin/env node
// Token-waste audit of Claude Code sessions. Usage: see USAGE below. Zero deps.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { today as localToday } from '../bin/infra/time.mjs';

const READ_BIG_LINES = 300, BASH_BIG_BYTES = 15000, CW_REBUILD_TOKENS = 30000, BIG_ITEM_TOKENS = 4000;
const TOP_SOURCES = 12, TOP_ITEMS = 8, TOP_RUNS = 5, TOP_FILES = 5, CHARS_PER_TOKEN = 3.5, IMAGE_BYTES = 6000;
const IMG_EXT = /\.(png|jpe?g|gif|webp|pdf)$/i;
const USAGE = 'node tools/session-audit.mjs [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--project <substr>] [--session <id prefix>] [--forks] [--json] [--root <dir>] [--router-db <path>]';

function parseArgs(argv) {
  const o = { json: false, forks: false };
  const today = localToday();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (a === '--json') o.json = true;
    else if (a === '--forks') o.forks = true;
    else if (a.startsWith('--')) o[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
    else throw new Error('bad arg ' + a + '\n' + USAGE);
  }
  o.since ||= today; o.root ||= path.join(os.homedir(), '.claude/projects');
  o.routerDb ||= path.join(os.homedir(), '.9router/db/data.sqlite');
  return o;
}

const readJsonl = f => { const out = []; for (const l of fs.readFileSync(f, 'utf8').split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch {} } return out; };
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const ctxOf = u => (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
const bashKey = c => { const s = c.replace(/^(cd \S+ (&&|;) )+/, '').trim(); const bp = s.startsWith('rtk bypass'); const w = s.replace(/^rtk bypass /, '').split(/[\s|;]+/); return 'Bash:' + (bp ? 'rtk bypass ' : '') + w.slice(0, bp ? 1 : 1).join(' ').slice(0, 24); };
const add = (m, k, v = 1) => { m[k] = (m[k] || 0) + v; };
const top = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
const lineCache = new Map();
const lines = f => { if (!lineCache.has(f)) { let n = 0; try { n = fs.readFileSync(f, 'utf8').split('\n').length; } catch {} lineCache.set(f, n); } return lineCache.get(f); };

const newSeen = () => ({ seenBash: new Set(), seenRead: new Set(), seenRes: new Set(), resultBytes: 0 });

// Transcript files modified since `lo`: main sessions and subagent runs, narrowed by --project and --session.
function listTranscripts(o, lo) {
  const mainFiles = [], subFiles = [];
  for (const d of fs.readdirSync(o.root)) {
    const p = path.join(o.root, d); if (!fs.statSync(p).isDirectory() || (o.project && !d.includes(o.project))) continue;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const fp = path.join(p, e.name);
      if (e.isFile() && e.name.endsWith('.jsonl') && (!o.session || e.name.startsWith(o.session)) && fs.statSync(fp).mtimeMs >= lo) mainFiles.push(fp);
      if (e.isDirectory() && (!o.session || e.name.startsWith(o.session))) {
        const sd = path.join(fp, 'subagents'); if (!fs.existsSync(sd)) continue;
        for (const s of fs.readdirSync(sd)) if (/^agent-.*\.jsonl$/.test(s) && fs.statSync(path.join(sd, s)).mtimeMs >= lo) subFiles.push(path.join(sd, s));
      }
    }
  }
  return { mainFiles, subFiles };
}

// fork guard: a dead fork copy's records are a prefix of the live copy's; audit the live one only. Removes the dead copies from mainFiles.
function dropDeadForks(mainFiles) {
  const forks = forkGuard(mainFiles);
  if (forks.families.length) {
    const dead = new Set(forks.families.flatMap(fam => fam.dead.map(d => d.file)));
    for (let i = mainFiles.length - 1; i >= 0; i--) if (dead.has(mainFiles[i])) mainFiles.splice(i, 1);
  }
  return forks;
}

// The audit context: the report being filled plus what every step reads (window test, waste counters, per-model totals).
function newContext(o, lo, hi, mainFiles, subFiles, forks) {
  const R = {
    window: { since: o.since, until: o.until || null }, mainSessions: mainFiles.length, subRuns: subFiles.length,
    forks,
    totals: { main: {}, sub: {} }, growth: {}, base: {}, rebuilds: {}, compactions: { manual: 0, auto: 0, preTokens: [] }, subagents: { groups: [], top: [] },
    waste: { readBig: 0, readBigFiles: {}, dupReads: 0, dupFiles: {}, bypass: 0, bigBash: 0, spawns: 0 },
  };
  return {
    R, waste: R.waste, spawnIds: new Set(),
    inWin: r => { if (!r.timestamp) return true; const t = Date.parse(r.timestamp); return t >= lo && t <= hi; },
    tot: (kind, model) => (R.totals[kind][model] ??= { turns: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }),
  };
}

// usage per unique message id: max of every counter (streamed records grow)
function usageByFile(recs, inWin) {
  const by = new Map();
  for (const r of recs) {
    const m = r.message;
    if (m?.role === 'assistant' && m.usage && inWin(r)) {
      const u = m.usage; let e = by.get(m.id);
      if (!e) by.set(m.id, e = { model: m.model || '?', input: 0, cw: 0, cr: 0, out: 0 });
      e.input = Math.max(e.input, u.input_tokens || 0); e.cw = Math.max(e.cw, u.cache_creation_input_tokens || 0); e.cr = Math.max(e.cr, u.cache_read_input_tokens || 0); e.out = Math.max(e.out, u.output_tokens || 0);
    }
  }
  return by;
}

// Adds each message's usage to the totals of its model.
function countTurns(C, kind, by) {
  for (const e of by.values()) { const t = C.tot(kind, e.model); t.turns++; t.input += e.input; t.cacheWrite += e.cw; t.cacheRead += e.cr; t.output += e.out; }
}

// Waste counters of one transcript: spawns, rtk bypass, big Reads, big Bash output, repeated Reads; st collects the result bytes.
function toolSignals(recs, st, C) {
  const { inWin, waste, spawnIds } = C;
  const pend = {}, readCount = {};
  for (const r of recs) {
    if (!inWin(r) || !Array.isArray(r.message?.content)) continue;
    for (const c of r.message.content) {
      if (c.type === 'tool_use') {
        pend[c.id] = c;
        if ((c.name === 'Agent' || c.name === 'Task') && !spawnIds.has(c.id)) { spawnIds.add(c.id); waste.spawns++; }
        if (c.name === 'Bash' && /^(cd \S+ (&&|;) )*rtk bypass/.test(c.input?.command || '') && !st.seenBash.has(c.id)) { waste.bypass++; }
        if (c.name === 'Bash') st.seenBash.add(c.id);
        if (c.name === 'Read' && c.input?.file_path && !IMG_EXT.test(c.input.file_path) && !st.seenRead.has(c.id)) {
          st.seenRead.add(c.id); const fp = c.input.file_path;
          if (!c.input.offset && !c.input.limit && lines(fp) > READ_BIG_LINES) { waste.readBig++; add(waste.readBigFiles, fp); }
          add(readCount, fp + '@' + (c.input.offset || 0));
        }
      } else if (c.type === 'tool_result') {
        const p = pend[c.tool_use_id]; const b = JSON.stringify(c.content ?? '').length;
        if (p?.name === 'Bash' && b > BASH_BIG_BYTES && !st.seenRes.has(c.tool_use_id)) { st.seenRes.add(c.tool_use_id); waste.bigBash++; }
        st.resultBytes += b;
      }
    }
  }
  for (const [k, n] of Object.entries(readCount)) if (n > 1) { waste.dupReads += n - 1; add(waste.dupFiles, k.replace(/@0$/, ''), n - 1); }
}

// Compactions (manual or auto, with their pre-compaction tokens) and the gap before each large cache rebuild.
function scanCompactionsAndRebuilds(recs, by, C, gaps) {
  const { R, inWin } = C;
  const seen = new Set(); let lastT = 0;
  for (const r of recs) {
    if (r.compactMetadata && inWin(r)) { const k = r.compactMetadata.trigger === 'manual' ? 'manual' : 'auto'; R.compactions[k]++; R.compactions.preTokens.push(r.compactMetadata.preTokens || 0); }
    const m = r.message; if (m?.role !== 'assistant' || !m.usage || !inWin(r)) continue;
    const t = Date.parse(r.timestamp) || 0; const e = by.get(m.id);
    if (!seen.has(m.id)) { seen.add(m.id); if (e.cw > CW_REBUILD_TOKENS && lastT) { const g = (t - lastT) / 60000; const b = g < 5 ? '<5m' : g < 60 ? '5-60m' : '>60m'; gaps[b][0]++; gaps[b][1] += e.cw; } }
    if (t) lastT = t;
  }
}

// base: attachments before the first assistant call
function scanBase(recs, G, inWin) {
  let done = false; const local = {};
  for (const r of recs) {
    if (done) break; if (!inWin(r)) continue;
    if (r.message?.role === 'assistant' && r.message.usage) { G.ctx0.push(ctxOf(r.message.usage)); done = true; break; }
    if (r.attachment) { const a = r.attachment; add(local, a.hookName || a.type, JSON.stringify(a.content ?? a.stdout ?? a).length); }
    else if (r.message?.role === 'user') add(local, 'first user msg', JSON.stringify(r.message.content).length);
  }
  if (done) { G.baseN++; for (const [k, v] of Object.entries(local)) add(G.attach, k, v); }
}

// One entry per assistant call (first record of each message id): its context size and output tokens.
function growthCalls(recs, inWin) {
  const calls = [], byId = {};
  recs.forEach((r, i) => { const m = r.message; if (m?.role === 'assistant' && m.usage && inWin(r)) { if (!byId[m.id]) { byId[m.id] = { i, ctx: ctxOf(m.usage), out: 0 }; calls.push(byId[m.id]); } byId[m.id].out = Math.max(byId[m.id].out, m.usage.output_tokens || 0); byId[m.id].last = i; } });
  return calls;
}

// What entered the context, as {i, key, bytes, label?}: compactions, attachments, user text and tool results.
function growthItems(recs, inWin) {
  const pend = {}, items = [];
  recs.forEach((r, i) => {
    if (!inWin(r)) return;
    if (r.subtype === 'compact_boundary') items.push({ i, key: 'COMPACT', bytes: 0 });
    if (r.attachment) { const a = r.attachment; items.push({ i, key: 'attach:' + (a.hookName || a.type), bytes: JSON.stringify(a.content ?? a.stdout ?? a).length }); }
    const m = r.message; if (!m) return;
    if (m.role === 'assistant') { if (Array.isArray(m.content)) for (const c of m.content) if (c.type === 'tool_use') pend[c.id] = c; return; }
    if (typeof m.content === 'string') { const s = m.content; items.push({ i, bytes: s.length, key: r.isCompactSummary ? 'compact-summary' : /<command-name>/.test(s) ? 'slash-cmd' : /<task-notification>/.test(s) ? 'task-notification (bg agent result)' : /^<local-command|<bash-/.test(s) ? 'user !cmd output' : 'user prompt' }); return; }
    if (Array.isArray(m.content)) for (const c of m.content) {
      if (c.type === 'tool_result') {
        const p = pend[c.tool_use_id]; const s = JSON.stringify(c.content ?? ''); const img = s.includes('"type":"image"');
        let k = img ? 'image' : p?.name === 'Bash' ? bashKey(p.input.command) : p?.name === 'Agent' ? 'Agent result' : 'tool:' + (p?.name || '?');
        if (p?.name === 'Agent' && /async agent launched/i.test(s)) k = 'Agent launch ack';
        items.push({ i, key: k, bytes: img ? IMAGE_BYTES : s.length, label: p?.name === 'Read' ? p.input.file_path : p?.name === 'Bash' ? p.input.command.slice(0, 70) : p?.input?.description });
      } else if (c.type === 'text') items.push({ i, bytes: c.text.length, key: r.isCompactSummary ? 'compact-summary' : /^Base directory for this skill/.test(c.text) ? 'skill body' : /<task-notification>/.test(c.text) ? 'task-notification (bg agent result)' : 'user prompt' });
    }
  });
  return items;
}

// Splits each context growth between two calls over the items that arrived in between, weighted by bytes and by the turns the growth stays in context.
function attributeGrowth(calls, items, f, G) {
  const compIdx = items.filter(x => x.key === 'COMPACT').map(x => x.i);
  const segEnd = ci => { const nc = compIdx.find(x => x > calls[ci].i) ?? Infinity; let j = ci; while (j + 1 < calls.length && calls[j + 1].i < nc) j++; return j; };
  const gadd = (k, tok, tt) => { const a = (G.agg[k] ??= { tok: 0, tt: 0, n: 0 }); a.tok += tok; a.tt += tt; a.n++; };
  G.baseTok += calls[0].ctx; G.baseTT += calls[0].ctx * (segEnd(0) + 1);
  for (let ci = 0; ci + 1 < calls.length; ci++) {
    const a = calls[ci], b = calls[ci + 1]; const delta = b.ctx - a.ctx; if (delta <= 0) continue;
    const life = segEnd(ci + 1) - ci;
    const between = items.filter(x => x.i > a.last && x.i < b.i && x.key !== 'COMPACT');
    const outTok = Math.min(a.out, delta); gadd('assistant output (text+thinking+tool_use args)', outTok, outTok * life);
    const rest = delta - outTok, tb = between.reduce((s, x) => s + x.bytes, 0);
    if (!tb) { gadd('unattributed', rest, rest * life); continue; }
    for (const x of between) { const t = rest * x.bytes / tb; gadd(x.key, t, t * life); if (t > BIG_ITEM_TOKENS) G.big.push({ tok: t, life, key: x.key, label: (x.label || '').replace(os.homedir(), '~').replace(/\s+/g, ' ').slice(0, 80), session: path.basename(f).slice(0, 8) }); }
  }
}

// All signals of one main session: turns, waste, compactions, base attachments and context growth.
function scanMainSession(f, C, G) {
  const recs = readJsonl(f); const by = usageByFile(recs, C.inWin);
  countTurns(C, 'main', by);
  toolSignals(recs, newSeen(), C);
  scanCompactionsAndRebuilds(recs, by, C, G.gaps);
  scanBase(recs, G, C.inWin);
  const calls = growthCalls(recs, C.inWin);
  if (calls.length < 2) return;
  attributeGrowth(calls, growthItems(recs, C.inWin), f, G);
}

// Turns the growth accumulators into R.growth, R.base, R.rebuilds and the top waste files.
function finishGrowth(R, G) {
  const { agg } = G;
  const ttTotal = Object.values(agg).reduce((s, v) => s + v.tt, 0) + G.baseTT;
  R.growth = {
    baseTokens: G.baseTok, baseTokenTurns: G.baseTT, totalTokenTurns: ttTotal,
    sources: top(Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, v.tt])), TOP_SOURCES).map(([k, tt]) => ({ source: k, tokens: Math.round(agg[k].tok), tokenTurns: Math.round(tt), pct: ttTotal ? +(100 * tt / ttTotal).toFixed(1) : 0, n: agg[k].n })),
    items: G.big.sort((a, b) => b.tok * b.life - a.tok * a.life).slice(0, TOP_ITEMS).map(x => ({ ...x, tok: Math.round(x.tok) })),
  };
  R.base = { sessions: G.baseN, medianFirstCall: median(G.ctx0), attachments: top(G.attach, 10).map(([k, v]) => ({ type: k, avgChars: Math.round(v / G.baseN), avgTok: Math.round(v / G.baseN / CHARS_PER_TOKEN) })) };
  R.rebuilds = Object.fromEntries(Object.entries(G.gaps).map(([k, [n, tok]]) => [k, { n, tokens: tok }]));
  R.waste.readBigFiles = top(R.waste.readBigFiles, TOP_FILES); R.waste.dupFiles = top(R.waste.dupFiles, TOP_FILES);
}

// Subagent runs: totals per model, waste, groups by type and model, and the biggest runs.
function auditSubagents(subFiles, C) {
  const { R } = C;
  const groups = {}, runs = [];
  for (const f of subFiles) {
    const recs = readJsonl(f); const by = usageByFile(recs, C.inWin); if (!by.size) continue;
    let meta = {}; try { meta = JSON.parse(fs.readFileSync(f.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch {}
    const mc = {}; let tokens = 0;
    for (const e of by.values()) { const t = C.tot('sub', e.model); t.turns++; t.input += e.input; t.cacheWrite += e.cw; t.cacheRead += e.cr; t.output += e.out; add(mc, e.model); tokens += e.input + e.cw + e.cr + e.out; }
    const actual = top(mc, 1)[0][0]; const st = newSeen();
    toolSignals(recs, st, C);
    const key = `${meta.agentType || '?'} | ${meta.model || '?'} -> ${actual}`;
    const g = (groups[key] ??= { key, runs: 0, turns: 0, kb: 0 }); g.runs++; g.turns += by.size; g.kb += st.resultBytes / 1000;
    runs.push({ tokens, turns: by.size, type: meta.agentType || '?', model: actual, description: (meta.description || '').slice(0, 60) });
  }
  R.subagents.groups = Object.values(groups).sort((a, b) => b.runs - a.runs).map(g => ({ key: g.key, runs: g.runs, avgTurns: +(g.turns / g.runs).toFixed(1), avgResultKB: +(g.kb / g.runs).toFixed(0) }));
  R.subagents.top = runs.sort((a, b) => b.tokens - a.tokens).slice(0, TOP_RUNS);
}

export function collect(o) {
  const lo = new Date(o.since + 'T00:00:00').getTime();
  const hi = o.until ? new Date(o.until + 'T23:59:59.999').getTime() : Infinity;
  const { mainFiles, subFiles } = listTranscripts(o, lo);
  const forks = dropDeadForks(mainFiles);
  const C = newContext(o, lo, hi, mainFiles, subFiles, forks);
  const G = { agg: {}, big: [], baseTok: 0, baseTT: 0, ctx0: [], attach: {}, baseN: 0, gaps: { '<5m': [0, 0], '5-60m': [0, 0], '>60m': [0, 0] } };
  for (const f of mainFiles) scanMainSession(f, C, G);
  finishGrowth(C.R, G);
  auditSubagents(subFiles, C);
  C.R.compactions.preMedian = median(C.R.compactions.preTokens);
  C.R.cost = routerCost(o, lo, hi);
  return C.R;
}

// Fork guard (audit 2026-10-22 item 4): forking a session in Claude Code leaves a dead copy of
// the transcript behind - same first conversation record, shorter history (40c6bbdd is a dead
// copy of c861dd71; a handoff picked the wrong one). Copies are grouped by that record's uuid
// (forkedFrom.sessionId adopts uuid-less copies into the parent's family); the pick is the copy
// that continues later (later last-record timestamp, then more records), the rest are dead.
// Unreadable or anchor-less files are never paired, so they are never dropped by the caller.
export function forkGuard(files) {
  const read = f => {
    let firstUuid = null, lastTs = 0, n = 0, forkedFrom = '';
    try {
      for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
        if (!l) continue; let r; try { r = JSON.parse(l); } catch { continue; }
        n++;
        const t = Date.parse(r.timestamp || '') || 0; if (t > lastTs) lastTs = t;
        if (!firstUuid && (r.type === 'user' || r.type === 'assistant') && r.uuid) firstUuid = r.uuid;
        if (!forkedFrom && r.forkedFrom?.sessionId) forkedFrom = String(r.forkedFrom.sessionId);
      }
    } catch { return null; }
    return { file: f, id: path.basename(f, '.jsonl'), firstUuid, lastTs, n, forkedFrom };
  };
  const infos = files.map(read).filter(Boolean);
  const byId = new Map(infos.map(i => [i.id, i]));
  const fams = new Map();
  for (const i of infos) {
    const k = i.firstUuid || (i.forkedFrom && byId.get(i.forkedFrom)?.firstUuid) || null;
    if (!k) continue; // no anchor shared with another copy: stand-alone transcript
    if (!fams.has(k)) fams.set(k, []);
    fams.get(k).push(i);
  }
  const families = [...fams.entries()].filter(([, m]) => m.length > 1).map(([key, m]) => {
    const s = [...m].sort((a, b) => b.lastTs - a.lastTs || b.n - a.n || (a.file < b.file ? -1 : 1));
    let warn = '';
    if (s[0].lastTs === s[1].lastTs && s[0].n === s[1].n) warn = 'identical last timestamp and length; pick is arbitrary - read both fork points by hand';
    else if (s[0].lastTs === s[1].lastTs) warn = 'same last timestamp; picked by record count - check the fork point by hand';
    return { key, members: s, pick: s[0], dead: s.slice(1), warn };
  });
  return { families };
}

// --forks mode: resolve a transcript for a handoff/curator. No mtime window (a dead copy is
// often older than --since) and no --session prefilter (pairing needs the siblings); --session
// then only narrows the report to the families the asked id belongs to.
export function collectForks(o) {
  const files = [];
  for (const d of fs.readdirSync(o.root)) {
    const p = path.join(o.root, d);
    if (!fs.statSync(p).isDirectory() || (o.project && !d.includes(o.project))) continue;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) if (e.isFile() && e.name.endsWith('.jsonl')) files.push(path.join(p, e.name));
  }
  const g = forkGuard(files);
  return o.session ? { ...g, families: g.families.filter(fam => fam.members.some(m => m.id.startsWith(o.session))) } : g;
}

export function renderForks(F, o = {}) {
  const L = [`Fork transcripts under ${o.root}${o.project ? ` (project ~${o.project})` : ''}: ${F.families.length} ${F.families.length === 1 ? 'family' : 'families'}`];
  for (const fam of F.families) {
    L.push(`- family ${fam.key.slice(0, 8)} (${fam.members.length} copies): pick ${path.basename(fam.pick.file)} (last ${isoT(fam.pick.lastTs)}, ${fam.pick.n} records${fam.pick.forkedFrom ? `; forked from ${fam.pick.forkedFrom.slice(0, 8)}` : ''})`);
    for (const d of fam.dead) L.push(`  dead ${path.basename(d.file)} (last ${isoT(d.lastTs)}, ${d.n} records)`);
    if (fam.warn) L.push(`  warn: ${fam.warn}`);
  }
  if (o.session) for (const fam of F.families) {
    const me = fam.members.find(m => m.id.startsWith(o.session));
    if (!me) continue;
    L.push(me === fam.pick ? `${me.id}: live copy of family ${fam.key.slice(0, 8)} (${fam.members.length} copies)` : `${me.id}: dead fork copy - read ${fam.pick.id} instead (continues to ${isoT(fam.pick.lastTs)})`);
  }
  if (!F.families.length) L.push(o.session ? `no fork pair involves ${o.session}` : 'no fork copies found');
  return L.join('\n');
}

function routerCost(o, lo, hi) {
  try {
    if (!fs.existsSync(o.routerDb)) return null;
    return import('node:sqlite').then(({ DatabaseSync }) => {
      const db = new DatabaseSync(o.routerDb, { readOnly: true });
      const rows = db.prepare('SELECT model, COUNT(*) n, SUM(promptTokens) p, SUM(completionTokens) c, SUM(cost) usd FROM usageHistory WHERE timestamp >= ? AND timestamp <= ? GROUP BY model ORDER BY usd DESC').all(new Date(lo).toISOString(), new Date(hi === Infinity ? Date.now() : hi).toISOString());
      db.close(); return rows.map(r => ({ model: r.model, requests: r.n, promptTokens: r.p, completionTokens: r.c, usd: +(r.usd || 0).toFixed(2) }));
    }).catch(() => null);
  } catch { return null; }
}

const M = n => (n / 1e6).toFixed(2) + 'M', K = n => Math.round(n / 1e3) + 'k';
const isoT = t => t ? new Date(t).toISOString().slice(0, 19) + 'Z' : 'no timestamp';
export function render(R) {
  const L = [`Session audit ${R.window.since}..${R.window.until || 'now'}: ${R.mainSessions} main sessions, ${R.subRuns} subagent runs`];
  L.push('', '## Totals per model (turns | uncached in | cache write | cache read | output)');
  for (const kind of ['main', 'sub']) for (const [m, t] of Object.entries(R.totals[kind]).sort((a, b) => b[1].turns - a[1].turns)) L.push(`${kind.padEnd(4)} ${m}: ${t.turns} | ${M(t.input)} | ${M(t.cacheWrite)} | ${M(t.cacheRead)} | ${M(t.output)}`);
  if (R.cost) { L.push('9router USD: ' + (R.cost.map(c => `${c.model} $${c.usd}`).join(', ') || 'no rows')); } else L.push('9router: db missing or unreadable; raw tokens only (no blended cost)');
  const g = R.growth;
  L.push('', `## Main context growth (token-turns = tokens x calls resident; total ${M(g.totalTokenTurns)})`);
  L.push(`first-call base: ${M(g.baseTokenTurns)} (${g.totalTokenTurns ? (100 * g.baseTokenTurns / g.totalTokenTurns).toFixed(0) : 0}%)`);
  for (const s of g.sources) L.push(`${String(s.pct).padStart(5)}% ${s.source} | ${M(s.tokens)} added | n=${s.n}`);
  L.push('top single items (k tok x resident calls):'); for (const x of g.items) L.push(`  ${K(x.tok)} x${x.life} ${x.key} | ${x.label}`);
  L.push('', `## Base context: median first call ${R.base.medianFirstCall} tok over ${R.base.sessions} sessions`);
  for (const a of R.base.attachments.slice(0, 6)) L.push(`  ${a.type}: avg ${a.avgChars} chars (~${a.avgTok} tok)`);
  L.push('', `## Cache rebuilds (main cache write > ${CW_REBUILD_TOKENS} by gap since previous call)`);
  L.push('  ' + Object.entries(R.rebuilds).map(([k, v]) => `${k}: ${v.n} (${M(v.tokens)})`).join(' | '));
  L.push('', `## Compactions: manual ${R.compactions.manual}, auto ${R.compactions.auto}, median preTokens ${R.compactions.preMedian}`);
  L.push('', '## Subagents (type | requested -> actual: runs, avg turns, avg result KB)');
  for (const s of R.subagents.groups.slice(0, 10)) L.push(`  ${s.key}: ${s.runs}, ${s.avgTurns}, ${s.avgResultKB}`);
  L.push('top runs:'); for (const r of R.subagents.top) L.push(`  ${M(r.tokens)} ${r.type} ${r.model} ${r.turns} turns | ${r.description}`);
  const w = R.waste;
  L.push('', '## Waste signals');
  L.push(`  Read w/o offset/limit on >${READ_BIG_LINES} lines: ${w.readBig}` + (w.readBigFiles.length ? ' | ' + w.readBigFiles.map(([f, n]) => `${path.basename(f)} x${n}`).join(', ') : ''));
  L.push(`  same file+offset re-read: ${w.dupReads}` + (w.dupFiles.length ? ' | ' + w.dupFiles.map(([f, n]) => `${path.basename(f)} x${n}`).join(', ') : ''));
  L.push(`  rtk bypass: ${w.bypass} | Bash output >${BASH_BIG_BYTES}B: ${w.bigBash} | Agent spawns (deduped): ${w.spawns}`);
  if (R.forks?.families?.length) {
    L.push('', `## Fork transcripts (dead copies skipped: ${R.forks.families.reduce((s, f) => s + f.dead.length, 0)})`);
    for (const f of R.forks.families) {
      L.push(`  family ${f.key.slice(0, 8)}: kept ${path.basename(f.pick.file)} (${f.pick.n} records, last ${isoT(f.pick.lastTs)}); skipped ${f.dead.map(d => `${path.basename(d.file)} (${d.n} records, last ${isoT(d.lastTs)})`).join(', ')}`);
      if (f.warn) L.push(`  warn: ${f.warn}`);
    }
  }
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = parseArgs(process.argv.slice(2));
  if (o.forks) { const F = collectForks(o); console.log(o.json ? JSON.stringify(F, null, 1) : renderForks(F, o)); }
  else { const R = collect(o); R.cost = await R.cost; console.log(o.json ? JSON.stringify(R, null, 1) : render(R)); }
}
