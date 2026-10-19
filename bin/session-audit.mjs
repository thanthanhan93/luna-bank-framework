#!/usr/bin/env node
// Token-waste audit of Claude Code sessions. Usage: see USAGE below. Zero deps.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const READ_BIG_LINES = 300, BASH_BIG_BYTES = 15000, CW_REBUILD_TOKENS = 30000, BIG_ITEM_TOKENS = 4000;
const TOP_SOURCES = 12, TOP_ITEMS = 8, TOP_RUNS = 5, TOP_FILES = 5, CHARS_PER_TOKEN = 3.5, IMAGE_BYTES = 6000;
const IMG_EXT = /\.(png|jpe?g|gif|webp|pdf)$/i;
const USAGE = 'node bin/session-audit.mjs [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--project <substr>] [--session <id prefix>] [--json] [--root <dir>] [--router-db <path>]';

export function parseArgs(argv) {
  const o = { json: false }; const t = new Date();
  const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (a === '--json') o.json = true;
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

export function collect(o) {
  const lo = new Date(o.since + 'T00:00:00').getTime();
  const hi = o.until ? new Date(o.until + 'T23:59:59.999').getTime() : Infinity;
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
  const inWin = r => { if (!r.timestamp) return true; const t = Date.parse(r.timestamp); return t >= lo && t <= hi; };
  const R = {
    window: { since: o.since, until: o.until || null }, mainSessions: mainFiles.length, subRuns: subFiles.length,
    totals: { main: {}, sub: {} }, growth: {}, base: {}, rebuilds: {}, compactions: { manual: 0, auto: 0, preTokens: [] }, subagents: { groups: [], top: [] },
    waste: { readBig: 0, readBigFiles: {}, dupReads: 0, dupFiles: {}, bypass: 0, bigBash: 0, spawns: 0 },
  };
  const tot = (kind, model) => (R.totals[kind][model] ??= { turns: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
  const waste = R.waste, spawnIds = new Set();
  // usage per unique message id: max of every counter (streamed records grow)
  const usageByFile = recs => { const by = new Map(); for (const r of recs) { const m = r.message; if (m?.role === 'assistant' && m.usage && inWin(r)) { const u = m.usage; let e = by.get(m.id); if (!e) by.set(m.id, e = { model: m.model || '?', input: 0, cw: 0, cr: 0, out: 0 }); e.input = Math.max(e.input, u.input_tokens || 0); e.cw = Math.max(e.cw, u.cache_creation_input_tokens || 0); e.cr = Math.max(e.cr, u.cache_read_input_tokens || 0); e.out = Math.max(e.out, u.output_tokens || 0); } } return by; };
  const toolSignals = (recs, st) => {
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
  };
  const agg = {}, big = []; let baseTok = 0, baseTT = 0; const ctx0 = [], attach = {}; let baseN = 0;
  const gadd = (k, tok, tt) => { const a = (agg[k] ??= { tok: 0, tt: 0, n: 0 }); a.tok += tok; a.tt += tt; a.n++; };
  const gaps = { '<5m': [0, 0], '5-60m': [0, 0], '>60m': [0, 0] };

  for (const f of mainFiles) {
    const recs = readJsonl(f); const by = usageByFile(recs);
    for (const e of by.values()) { const t = tot('main', e.model); t.turns++; t.input += e.input; t.cacheWrite += e.cw; t.cacheRead += e.cr; t.output += e.out; }
    toolSignals(recs, { seenBash: new Set(), seenRead: new Set(), seenRes: new Set(), resultBytes: 0 });
    // compactions, cache rebuild gaps
    const seen = new Set(); let lastT = 0;
    for (const r of recs) {
      if (r.compactMetadata && inWin(r)) { const k = r.compactMetadata.trigger === 'manual' ? 'manual' : 'auto'; R.compactions[k]++; R.compactions.preTokens.push(r.compactMetadata.preTokens || 0); }
      const m = r.message; if (m?.role !== 'assistant' || !m.usage || !inWin(r)) continue;
      const t = Date.parse(r.timestamp) || 0; const e = by.get(m.id);
      if (!seen.has(m.id)) { seen.add(m.id); if (e.cw > CW_REBUILD_TOKENS && lastT) { const g = (t - lastT) / 60000; const b = g < 5 ? '<5m' : g < 60 ? '5-60m' : '>60m'; gaps[b][0]++; gaps[b][1] += e.cw; } }
      if (t) lastT = t;
    }
    // base: attachments before the first assistant call
    let done = false; const local = {};
    for (const r of recs) {
      if (done) break; if (!inWin(r)) continue;
      if (r.message?.role === 'assistant' && r.message.usage) { ctx0.push(ctxOf(r.message.usage)); done = true; break; }
      if (r.attachment) { const a = r.attachment; add(local, a.hookName || a.type, JSON.stringify(a.content ?? a.stdout ?? a).length); }
      else if (r.message?.role === 'user') add(local, 'first user msg', JSON.stringify(r.message.content).length);
    }
    if (done) { baseN++; for (const [k, v] of Object.entries(local)) add(attach, k, v); }
    // growth attribution
    const calls = [], byId = {};
    recs.forEach((r, i) => { const m = r.message; if (m?.role === 'assistant' && m.usage && inWin(r)) { if (!byId[m.id]) { byId[m.id] = { i, ctx: ctxOf(m.usage), out: 0 }; calls.push(byId[m.id]); } byId[m.id].out = Math.max(byId[m.id].out, m.usage.output_tokens || 0); byId[m.id].last = i; } });
    if (calls.length < 2) continue;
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
    const compIdx = items.filter(x => x.key === 'COMPACT').map(x => x.i);
    const segEnd = ci => { const nc = compIdx.find(x => x > calls[ci].i) ?? Infinity; let j = ci; while (j + 1 < calls.length && calls[j + 1].i < nc) j++; return j; };
    baseTok += calls[0].ctx; baseTT += calls[0].ctx * (segEnd(0) + 1);
    for (let ci = 0; ci + 1 < calls.length; ci++) {
      const a = calls[ci], b = calls[ci + 1]; const delta = b.ctx - a.ctx; if (delta <= 0) continue;
      const life = segEnd(ci + 1) - ci;
      const between = items.filter(x => x.i > a.last && x.i < b.i && x.key !== 'COMPACT');
      const outTok = Math.min(a.out, delta); gadd('assistant output (text+thinking+tool_use args)', outTok, outTok * life);
      const rest = delta - outTok, tb = between.reduce((s, x) => s + x.bytes, 0);
      if (!tb) { gadd('unattributed', rest, rest * life); continue; }
      for (const x of between) { const t = rest * x.bytes / tb; gadd(x.key, t, t * life); if (t > BIG_ITEM_TOKENS) big.push({ tok: t, life, key: x.key, label: (x.label || '').replace(os.homedir(), '~').replace(/\s+/g, ' ').slice(0, 80), session: path.basename(f).slice(0, 8) }); }
    }
  }
  const ttTotal = Object.values(agg).reduce((s, v) => s + v.tt, 0) + baseTT;
  R.growth = {
    baseTokens: baseTok, baseTokenTurns: baseTT, totalTokenTurns: ttTotal,
    sources: top(Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, v.tt])), TOP_SOURCES).map(([k, tt]) => ({ source: k, tokens: Math.round(agg[k].tok), tokenTurns: Math.round(tt), pct: ttTotal ? +(100 * tt / ttTotal).toFixed(1) : 0, n: agg[k].n })),
    items: big.sort((a, b) => b.tok * b.life - a.tok * a.life).slice(0, TOP_ITEMS).map(x => ({ ...x, tok: Math.round(x.tok) })),
  };
  R.base = { sessions: baseN, medianFirstCall: median(ctx0), attachments: top(attach, 10).map(([k, v]) => ({ type: k, avgChars: Math.round(v / baseN), avgTok: Math.round(v / baseN / CHARS_PER_TOKEN) })) };
  R.rebuilds = Object.fromEntries(Object.entries(gaps).map(([k, [n, tok]]) => [k, { n, tokens: tok }]));
  R.waste.readBigFiles = top(waste.readBigFiles, TOP_FILES); R.waste.dupFiles = top(waste.dupFiles, TOP_FILES);

  // subagents
  const groups = {}, runs = [];
  for (const f of subFiles) {
    const recs = readJsonl(f); const by = usageByFile(recs); if (!by.size) continue;
    let meta = {}; try { meta = JSON.parse(fs.readFileSync(f.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch {}
    const mc = {}; let tokens = 0;
    for (const e of by.values()) { const t = tot('sub', e.model); t.turns++; t.input += e.input; t.cacheWrite += e.cw; t.cacheRead += e.cr; t.output += e.out; add(mc, e.model); tokens += e.input + e.cw + e.cr + e.out; }
    const actual = top(mc, 1)[0][0]; const st = { seenBash: new Set(), seenRead: new Set(), seenRes: new Set(), resultBytes: 0 };
    toolSignals(recs, st);
    const key = `${meta.agentType || '?'} | ${meta.model || '?'} -> ${actual}`;
    const g = (groups[key] ??= { key, runs: 0, turns: 0, kb: 0 }); g.runs++; g.turns += by.size; g.kb += st.resultBytes / 1000;
    runs.push({ tokens, turns: by.size, type: meta.agentType || '?', model: actual, description: (meta.description || '').slice(0, 60) });
  }
  R.subagents.groups = Object.values(groups).sort((a, b) => b.runs - a.runs).map(g => ({ key: g.key, runs: g.runs, avgTurns: +(g.turns / g.runs).toFixed(1), avgResultKB: +(g.kb / g.runs).toFixed(0) }));
  R.subagents.top = runs.sort((a, b) => b.tokens - a.tokens).slice(0, TOP_RUNS);
  R.compactions.preMedian = median(R.compactions.preTokens);
  R.cost = routerCost(o, lo, hi);
  return R;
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
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = parseArgs(process.argv.slice(2)); const R = collect(o); R.cost = await R.cost;
  console.log(o.json ? JSON.stringify(R, null, 1) : render(R));
}
