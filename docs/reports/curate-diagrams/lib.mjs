// Standalone-HTML diagram generator for curate architecture (inline SVG, dark/light toggle, no external deps).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const OUT = import.meta.dirname;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CSS = `
:root{--bg:#10141a;--fg:#e6e9ef;--mut:#9aa4b2;--card:#1a212b;--line:#6b7686;--proc:#1f3a5f;--store:#3b3220;--dec:#3a2a4d;--ok:#1d4a36;--bad:#5a2128;--warn:#5a4a1a;--ext:#26303c;--mark:#00b4d8;--mark-old:#ff5d73;--strk:#44505f;--tag-new:#0e5a40;--tag-rm:#5a1f26}
:root.light{--bg:#f6f7f9;--fg:#16202b;--mut:#566273;--card:#fff;--line:#6b7686;--proc:#d6e6fb;--store:#f6ead0;--dec:#e8dcf5;--ok:#d3f0e0;--bad:#fbd9dd;--warn:#fbefc4;--ext:#e7ebf0;--mark:#0077b6;--mark-old:#d4223b;--strk:#b6bfcb;--tag-new:#d3f0e0;--tag-rm:#fbd9dd}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 -apple-system,Segoe UI,Roboto,sans-serif}
header{display:flex;gap:16px;align-items:center;padding:12px 20px;border-bottom:1px solid var(--strk)}
header h1{font-size:18px;margin:0;flex:1}a{color:#5aa9ff;text-decoration:none}a:hover{text-decoration:underline}
.nav{display:flex;gap:10px;align-items:center}
button{background:var(--card);color:var(--fg);border:1px solid var(--strk);border-radius:6px;padding:4px 10px;cursor:pointer}
main{padding:16px 20px;max-width:1650px;margin:auto}.wrap{overflow:auto;border:1px solid var(--strk);border-radius:8px;background:var(--card)}
svg text{fill:var(--fg);font:12px -apple-system,Segoe UI,sans-serif}svg .t{font-weight:600;font-size:13px}svg .s{fill:var(--mut);font-size:11px}
svg rect.n{stroke:var(--strk);stroke-width:1.3}.proc{fill:var(--proc)}.store{fill:var(--store)}.dec{fill:var(--dec)}.ok{fill:var(--ok)}.bad{fill:var(--bad)}.warn{fill:var(--warn)}.ext{fill:var(--ext)}
svg .e{stroke:var(--line);stroke-width:1.5;fill:none}svg .e.d{stroke-dasharray:5 4}svg .e.x{stroke:var(--mark)}svg .e.rm{stroke:var(--mark-old);stroke-dasharray:3 3}
svg .el{font-size:11px;fill:var(--fg);paint-order:stroke;stroke:var(--card);stroke-width:4px}
svg .mk circle{fill:var(--mark)}svg .mk.old circle{fill:var(--mark-old)}svg .mk text{fill:#fff;font-weight:700;font-size:10px;text-anchor:middle}
svg .lane{fill:none;stroke:var(--strk);stroke-dasharray:3 5}svg .hd{font-weight:700;font-size:13px;fill:var(--mut)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(400px,1fr));gap:14px;margin-top:16px}
.p{background:var(--card);border:1px solid var(--strk);border-radius:8px;padding:12px 14px}
.p h3{margin:0 0 8px;font-size:14px;display:flex;align-items:center;justify-content:space-between}
.p ul{margin:0;padding-left:18px}.p li{margin:4px 0}code{background:var(--ext);padding:1px 5px;border-radius:3px;font-size:12px}
.badge{display:inline-block;background:var(--mark);color:#fff;border-radius:10px;padding:1px 8px;font-weight:700;font-size:11px;margin-right:6px}
.badge.old{background:var(--mark-old)}
.tag{display:inline-block;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:600;margin-left:6px}
.tag.new{background:var(--tag-new);color:#2dc653}.tag.rm{background:var(--tag-rm);color:#ff5d73}
table{border-collapse:collapse;width:100%}td,th{border:1px solid var(--strk);padding:4px 8px;text-align:left;font-size:12px}
.leg{display:flex;flex-wrap:wrap;gap:12px;margin:8px 0;font-size:12px}
.leg span{display:inline-flex;align-items:center;gap:4px}
.leg .proc{background:var(--proc)}.leg .store{background:var(--store)}.leg .dec{background:var(--dec)}.leg .ok{background:var(--ok)}.leg .bad{background:var(--bad)}.leg .ext{background:var(--ext)}
.leg i{display:inline-block;width:12px;height:12px;border:1px solid var(--strk);border-radius:2px}
`;

export function svgOf({ w, h, nodes = [], edges = [], raw = '' }) {
  const by = Object.fromEntries(nodes.map(n => [n.id, n]));
  const clip = (n, tx, ty) => {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return [cx, cy];
    const sx = dx ? (n.w / 2) / Math.abs(dx) : Infinity, sy = dy ? (n.h / 2) / Math.abs(dy) : Infinity, s = Math.min(sx, sy);
    return [cx + dx * s, cy + dy * s];
  };
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--line)"/></marker><marker id="arx" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--mark)"/></marker><marker id="arm" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--mark-old)"/></marker></defs>`;
  o += raw;
  for (const e of edges) {
    const A = by[e.a], B = by[e.b];
    if (!A || !B) throw new Error('bad edge ' + e.a + '>' + e.b);
    const via = e.via || [];
    const first = via[0] || [B.x + B.w / 2, B.y + B.h / 2], last = via[via.length - 1] || [A.x + A.w / 2, A.y + A.h / 2];
    const p0 = clip(A, ...first), p1 = clip(B, ...last);
    const pts = [p0, ...via, p1];
    const mId = e.rm ? 'arm' : e.x ? 'arx' : 'ar';
    o += `<polyline class="e${e.d ? ' d' : ''}${e.x ? ' x' : ''}${e.rm ? ' rm' : ''}" points="${pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ')}" marker-end="url(#${mId})"/>`;
    if (e.l) {
      const i = Math.floor((pts.length - 1) / 2), m = [(pts[i][0] + pts[i + 1][0]) / 2 + (e.lx || 0), (pts[i][1] + pts[i + 1][1]) / 2 + (e.ly || 0)];
      const ls = String(e.l).split('\n');
      ls.forEach((t, k) => { o += `<text class="el" x="${m[0].toFixed(1)}" y="${(m[1] - 4 + k * 13).toFixed(1)}" text-anchor="middle">${esc(t)}</text>`; });
    }
  }
  for (const n of nodes) {
    o += `<g><rect class="n ${n.k || 'proc'}" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.k === 'state' ? n.h / 2 : 7}"/>`;
    o += `<text class="t" x="${n.x + n.w / 2}" y="${n.y + 17}" text-anchor="middle">${esc(n.t)}</text>`;
    (n.s || []).forEach((l, i) => { o += `<text class="s" x="${n.x + n.w / 2}" y="${n.y + 32 + i * 13}" text-anchor="middle">${esc(l)}</text>`; });
    (n.m || []).forEach((m, i) => {
      const cx = n.x + n.w - 10 - i * 25, cy = n.y;
      const isOld = ['a', 'b', 'c', 'd'].includes(m);
      o += `<g class="mk${isOld ? ' old' : ''}"><circle cx="${cx}" cy="${cy}" r="11"/><text x="${cx}" y="${cy + 4}">${m}</text></g>`;
    });
    o += '</g>';
  }
  return o + '</svg>';
}

export const label = (x, y, t, cls = 'hd') => `<text class="${cls}" x="${x}" y="${y}">${esc(t)}</text>`;
export const lane = (x, y, w, h, t) => `<rect class="lane" x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/>` + label(x + 10, y + 18, t);

export const SETTLED = {
  '01': '<b>Ticket 01 (Log Eligibility)</b>: No item governs a log. Logs and stubs are eligible 4 hours after their own last update. Curated files move to <code>log/archive/</code> (read-only); <code>curated: &lt;run&gt; &lt;hash12&gt;</code> stamp is deleted.',
  '02': '<b>Ticket 02 (Independent Stubs)</b>: No log-stub pairing (<code>pairUnits</code> deleted). Each log and non-noise stub is its own unit. <code>liveTr</code> transcript-liveness hold deleted.',
  '03': '<b>Ticket 03 (Staged Conflicts)</b>: Only ONE ready run at a time (<code>READY_CAP</code> removed). A bank target changed since <code>startCommit</code> drops that outcome; source files stay in <code>log/</code> to reprocess. <code>keepSrc</code> deleted.',
  '04': '<b>Ticket 04 (Check Ownership & Refined Safety)</b>: Source files stay in <code>log/</code> during run (mid-run edits accepted as missed; optional <code>curating/</code> gitignored in bank). File moves use safe collision suffixes (<code>&lt;slug&gt;-1.md</code>). Repair handles syntax; Verify rejects duplicate draft targets and drafter fixes them on 1 retry (<code>mergeDraftTargets</code> deleted). Commit moves directly to <code>archive/</code> based on <code>apply.json</code> receipt. <code>stale.mjs</code>, <code>unitProblems</code>, and <code>blame()</code> regex deleted.',
};

export const settledPanel = keys => `<div class="p"><h3>Settled Decisions (Wayfinder 2026-11-13)</h3><ul>${keys.map(k => `<li><span class="badge">${k}</span>${SETTLED[k]}</li>`).join('')}</ul></div>`;

export const DEC = {
  a: '<b>(a) verify unit edit</b>: formerly blamed writer and respawned. <i>Resolved by Ticket 04</i>: <code>unitProblems</code> deleted; mid-run log edits accepted as missed.',
  b: '<b>(b) runner stale output</b>: <code>runner.mjs:137</code> mtime &lt; t0 failed. <i>Resolved by Ticket 04</i>: handled by the single per-role retry.',
  c: '<b>(c) drafter timeout</b>: drafter attempt 2 killed. <i>Resolved by Ticket 04</i>: drafter only retried if drafter itself has schema errors.',
  d: '<b>(d) target-changed drop</b>: <code>apply.mjs:41-57</code> dropped units. <i>Resolved by Ticket 03</i>: only 1 ready run, and dropped outcome returns source files to <code>log/</code> without losing claims.',
};

export const decPanel = keys => `<div class="p"><h3>Historical Pain Points (Now Solved)</h3><ul>${keys.map(k => `<li><span class="badge old">${k}</span>${DEC[k]}</li>`).join('')}</ul></div>`;

export const legend = `<div class="leg"><span><i class="proc"></i>step / code</span><span><i class="store"></i>data / storage</span><span><i class="dec"></i>decision / check</span><span><i class="ok"></i>success state</span><span><i class="bad"></i>failure / error</span><span><i class="ext"></i>external / LLM role</span><span><b style="color:var(--mark)">[01]-[04]</b> New settled decision</span><span><b style="color:var(--mark-old)">(a)-(d)</b> Old pain point</span></div>`;

export function page(file, title, svg, panels = [], intro = '') {
  const nav = `
    <div class="nav">
      <a href="index.html">Index</a> ·
      <a href="overview.html">Overview</a> ·
      <a href="gate.html">Gate</a> ·
      <a href="prep.html">Prep</a> ·
      <a href="driver.html">Driver</a> ·
      <a href="verify.html">Verify</a> ·
      <a href="stale-drop.html">Drop/Stale</a> ·
      <a href="apply-commit.html">Apply/Commit</a> ·
      <a href="concurrency.html">Concurrency</a>
    </div>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>
<header><h1>${esc(title)}</h1>${nav}<button id="th">dark / light</button></header>
<main>${intro ? `<p style="font-size:15px;line-height:1.6;margin-bottom:12px">${intro}</p>` : ''}${legend}<div class="wrap" style="margin-top:8px">${svg}</div><div class="grid">${panels.join('')}</div>
<p style="color:var(--mut);font-size:12px;margin-top:20px">New Architecture: settled via Wayfinder tickets 01-04 (2026-11-13) in <code>curate-simplify-map-1113</code>. Baseline evidence: <code>bank:.cache/curate/20261113-055127-luna-bank-framework/</code>.</p></main>
<script>const r=document.documentElement;if(localStorage.th==='light'||(!localStorage.th&&matchMedia('(prefers-color-scheme: light)').matches))r.classList.add('light');document.getElementById('th').onclick=()=>{r.classList.toggle('light');localStorage.th=r.classList.contains('light')?'light':'dark'}</script></body></html>`;
  writeFileSync(join(OUT, file), html);
}

export const panel = (h, items) => `<div class="p"><h3>${h}</h3><ul>${items.map(i => `<li>${i}</li>`).join('')}</ul></div>`;
export const tablePanel = (h, head, rows) => `<div class="p"><h3>${h}</h3><table><tr>${head.map(x => `<th>${x}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;

export function timelineSvg(x0, y0, W) {
  const T = 1400, sc = W / T, row = 26;
  const bars = [
    ['extractor#1 (extract)', 0.1, 56, 'ok', '$0.175 · 56 s'],
    ['extractor#2 (validate retry)', 56.1, 149, 'ok', '$0.359 · 93 s'],
    ['writer#1', 196.2, 444, 'ok', '$1.400 · 248 s'],
    ['drafter#1', 196.2, 766, 'ok', '$1.559 · 570 s  <- old (c)'],
    ['verify#1 FAILED', 766.4, 766.8, 'bad', 'unit file edited during run + duplicate draft target'],
    ['writer#2 (respawn)', 766.8, 1123, 'bad', 'ok:false "stale" · $2.444 · 357 s  <- old (a)(b)'],
    ['drafter#2 (respawn)', 766.8, 1366, 'bad', 'timeout 600027 ms · no cost line  <- old (a)(c)'],
  ];
  let o = label(x0, y0 - 8, 'Historical run 20261113-055127 timeline (evidence of old failure modes)');
  const lblW = 190;
  const X = s => x0 + lblW + s * sc;
  for (let s = 0; s <= 1400; s += 200) o += `<line x1="${X(s)}" x2="${X(s)}" y1="${y0 + 4}" y2="${y0 + 8 + bars.length * row}" stroke="var(--strk)" stroke-dasharray="2 4"/><text class="s" x="${X(s)}" y="${y0 + 20 + bars.length * row}" text-anchor="middle">${s}s</text>`;
  bars.forEach(([n, a, b, k, t], i) => {
    const y = y0 + 8 + i * row;
    const x = X(a), w = Math.max(3, (b - a) * sc);
    o += `<rect class="n ${k}" x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${row - 4}" rx="3"/>`;
    o += `<text class="t" x="${x0}" y="${y + 14}">${esc(n)}</text>`;
    o += `<text class="s" x="${(x + w + 6).toFixed(1)}" y="${y + 14}">${esc(t)}</text>`;
  });
  return o;
}
