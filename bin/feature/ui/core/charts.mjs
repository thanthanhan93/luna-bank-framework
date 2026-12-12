// Bank UI chart engine, entity colour tokens, KPI strip, and table/scroll helpers. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from './api.mjs';

/**
 * @typedef {{
 *   name: string,
 *   c: string,
 *   v: Array<number | null>,
 *   hi?: Array<number | null>,
 *   dash?: boolean,
 * }} ChartSeries
 * @typedef {{
 *   x: string[],
 *   series: ChartSeries[],
 *   f: (v: number) => string,
 *   h?: number,
 *   run?: boolean[],
 *   ghost?: boolean,
 *   noEnd?: boolean,
 *   cap?: number,
 *   max?: number,
 *   ref?: { v: number, l: string },
 *   yMax?: number,
 *   marks?: Array<{ i: number, tip: string }>,
 *   stacked?: boolean,
 *   bw?: number,
 *   noX?: boolean,
 * }} ChartOptions
 * @typedef {{
 *   l: string,
 *   v?: string | number | null,
 *   cur?: number | null,
 *   prev?: number | null,
 *   good?: 'up' | 'down' | 'flat',
 *   f?: (v: number) => string,
 *   sub?: string,
 *   gap?: string,
 *   tip?: string,
 *   vs?: string,
 * }} KpiItem
 * @typedef {{
 *   id: string,
 *   t: string,
 *   help: string,
 *   span?: number,
 *   gap?: string | string[],
 *   html?: string,
 *   draw?: (w: number) => string,
 *   table?: unknown[][] | (() => unknown[][]),
 *   tools?: string,
 *   bare?: boolean,
 *   leg?: string,
 *   now?: string,
 * }} PanelSpec
 */

/** @param {unknown} v @returns {string} */
const hEsc = (v) => esc(String(v ?? ''));

export const F = {
  /** @param {number | null | undefined} v */
  usd: (v) => (v == null ? '–' : '$' + (v >= 1e9 ? (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v >= 100 ? String(Math.round(v)) : v >= 10 ? v.toFixed(0) : v.toFixed(2))),
  /** @param {number | null | undefined} v */
  pct: (v) => (v == null ? '–' : Math.round(v * 100) + '%'),
  /** @param {number | null | undefined} v */
  n: (v) => (v == null ? '–' : v >= 1e9 ? (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : v >= 10000 ? Math.round(v / 1000) + 'k' : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : (v % 1 ? v.toFixed(v < 1 ? 2 : 1) : String(v))),
  /** @param {number | null | undefined} v */
  h: (v) => (v == null ? '–' : v.toFixed(v < 1 ? 2 : 1) + ' h'),
  /** @param {number | null | undefined} v */
  m: (v) => {
    if (v == null) return '–';
    if (v === 0) return '0m';
    if (v < 1) return Math.round(v * 60) + 's';
    if (v < 60) return Math.round(v) + 'm';
    const hrs = v / 60;
    if (hrs >= 1000) return F.n(Math.round(hrs)) + 'h';
    if (hrs >= 10) return Math.round(hrs) + 'h';
    return hrs.toFixed(1).replace(/\.0$/, '') + 'h';
  },
  /** @param {number | null | undefined} v */
  ms: (v) => (v == null ? '–' : v >= 1000 ? (v / 1000).toFixed(1) + 's' : Math.round(v) + 'ms'),
  /** @param {number | null | undefined} v */
  tok: (v) => (v == null ? '–' : v >= 1e9 ? (v / 1e9).toFixed(1).replace('.0', '') + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1).replace('.0', '') + 'M' : v >= 1000 ? Math.round(v / 1000) + 'k' : String(Math.round(v))),
};

/**
 * @param {string} u
 * @param {number | null | undefined} v
 * @returns {string}
 */
export const fmtU = (u, v) => (u === 'usd' ? F.usd(v) : u === 'pct' ? F.pct(v) : u === 'h' ? F.h(v) : u === 'm' ? F.m(v) : u === 'ms' ? F.ms(v) : u === 'tok' ? F.tok(v) : F.n(v));

export const CLIS = ['claude', 'opencode', 'agy'];
export const ROLES = ['lead', 'dispatcher', 'implementer', 'reviewer', 'curate', 'researcher'];
export const COST_ROLES = [...ROLES.filter((r) => r !== 'dispatcher'), 'user', 'other'];
export const CURATE_ROLES = ['extractor', 'drafter', 'writer'];
export const BANK_LAYERS = ['knowledge', 'rule', 'skill'];
export const MODELS = ['opus', 'sonnet', 'gemini'];

/** @type {Record<string, string>} */
export const PRKIND = { prompt: 'var(--pk1)', guard: 'var(--pk2)' };
/** @type {Record<string, string>} */
export const ACTC = { block: 'var(--blk)', inject: 'var(--inj)' };

/** @type {ReadonlyArray<[string, string, string | null, string]>} */
export const EKINDS = [
  ['rolemap', 'Role-map miss', null, '◆'],
  ['guard', 'Guard error', null, '■'],
  ['quota', 'Quota stop', null, '●'],
  ['tool', 'Tool error', null, '✚'],
  ['orca', 'Orca error', null, '▲'],
  ['adapter', 'Adapter error', null, '★'],
];

/** @type {Record<string, string>} */
export const EKC = Object.fromEntries(EKINDS.map(([k], i) => [k, `var(--ek${i + 1})`]));

/** @type {ReadonlyArray<readonly [string, string]>} */
export const FKINDS = [
  ['spec', 'Spec'],
  ['bug', 'Bug'],
  ['silent-failure', 'Silent failure'],
  ['test', 'Test'],
  ['inventory', 'Inventory'],
  ['standards', 'Standards'],
  ['docs', 'Docs'],
  ['other', 'Other'],
];

/** @type {Record<string, string>} */
export const FKC = Object.fromEntries(FKINDS.map(([k], i) => [k, `var(--fk${i + 1})`]));

/** @param {string} c */
export const cliC = (c) => {
  const idx = CLIS.indexOf(c);
  return idx >= 0 ? `var(--c${idx + 1})` : 'var(--c-other)';
};

/** @param {string} r */
export const roleC = (r) => {
  if (r === 'user') return 'var(--c10)';
  const idx = ROLES.indexOf(r);
  return idx >= 0 ? `var(--c${idx + 4})` : 'var(--c-other)';
};

/** @param {string} r */
export const curateRoleC = (r) => {
  const idx = CURATE_ROLES.indexOf(r);
  return idx >= 0 ? `var(--cr${idx + 1})` : 'var(--c-other)';
};

/** @param {string} l */
export const layerC = (l) => {
  const idx = BANK_LAYERS.indexOf(l);
  return idx >= 0 ? `var(--ly${idx + 1})` : 'var(--c-other)';
};

/** @param {string} m */
export const modelC = (m) => {
  const idx = MODELS.indexOf(m);
  return idx >= 0 ? `var(--m${idx + 1})` : 'var(--c-other)';
};

/** @type {Record<string, [string, string]>} */
export const ST = {
  ok: ['✓', 'ok'],
  watch: ['▲', 'watch'],
  act: ['✖', 'act'],
  none: ['○', 'no data'],
};

/**
 * @param {'ok' | 'watch' | 'act' | 'none'} s
 * @param {string} [word]
 * @returns {string}
 */
export const stb = (s, word) => `<span class="stb st-${s}">${ST[s][0]} ${hEsc(word || ST[s][1])}</span>`;

/** @type {Record<string, string>} */
export const GAPS = {
  G1: 'G1: live tokens and cost per session',
  G2: 'G2: CI check status per PR',
  G4: 'G4: role and item attribution in the ledger',
  G5: 'G5: live tool calls and tool errors',
  G7: 'G7: context-window fill and compactions per session',
  G8: 'G8: account quota usage',
  G9: 'G9: hook latency for opencode and agy',
  G10: 'G10: local test run results',
  collector: 'New collector: adapters write each error or hook heartbeat as a signal row with cli and event',
  sample: 'Hand-labelled precision sample per invariant (LBF-104)',
};

/** @param {string} g */
export const gapTag = (g) => `<span class="gap" data-tip="${hEsc(GAPS[g] || GAPS[g.split(' ')[0]] || g)}">needs ${hEsc(g)}</span>`;

/** @param {string} k */
export const ekGlyph = (k) => EKINDS.find((x) => x[0] === k)?.[3] || '';

/** @param {string} k */
export const ekBadge = (k) => {
  const e = EKINDS.find((x) => x[0] === k);
  const c = EKC[k] || 'var(--c-other)';
  const mark = e?.[3]
    ? `<span class="ekg" aria-hidden="true" style="color:${c}">${hEsc(e[3])}</span>`
    : `<i style="background:${c}"></i>`;
  return `<span class="ekb">${mark}${hEsc(e ? e[1] : k)}</span>`;
};

/** @param {number} v */
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/**
 * @param {string[]} xs
 * @param {(i: number) => number} X
 * @param {number} y
 * @param {number} iw
 * @param {number} [w] chart width; an edge label that would leave it is anchored to the edge
 */
export function xLabels(xs, X, y, iw, w) {
  const n = xs.length;
  if (!n) return '';
  const mw = Math.max(...xs.map((s) => String(s).length)) * 6.4 + 10;
  const step = Math.max(1, Math.ceil(mw / (iw / Math.max(1, n - 1 || 1))));
  let s = '';
  xs.forEach((l, i) => {
    if ((n - 1 - i) % step) return;
    const half = String(l).length * 3.3;
    const x = X(i);
    const [ax, anchor] = w && x + half > w ? [w - 1, 'end'] : x - half < 0 ? [1, 'start'] : [x, 'middle'];
    s += `<text class="tick" x="${ax}" y="${y}" text-anchor="${anchor}">${hEsc(l)}</text>`;
  });
  return s;
}

/**
 * @param {Array<readonly [string, string, boolean?, string?]>} items
 * @returns {string}
 */
export const legend = (items) =>
  `<div class="legend">${items
    .map(([n, c, dash, glyph]) => {
      const mark = glyph
        ? `<span class="ekg" aria-hidden="true" style="color:${c}">${hEsc(glyph)}</span>`
        : `<i class="sw" style="background:${c};${dash ? 'opacity:.4;outline:1px dashed ' + c : ''}"></i>`;
      return `<span>${mark}${hEsc(n)}</span>`;
    })
    .join('')}</div>`;

export const cliLegend = () => legend(CLIS.map((c) => [c, cliC(c)]));
/** @param {readonly string[]} [rs] */
export const roleLegend = (rs = ROLES) => legend(rs.map((r) => [r, roleC(r)]));
export const modelLegend = () => legend(MODELS.map((m) => [m, modelC(m)]));
export const findingKindLegend = () => legend(FKINDS.map(([k, l]) => [l, FKC[k]]));
export const ekLegend = () => legend(EKINDS.map(([k, l, , g]) => [l, EKC[k], false, g]));

/**
 * @param {unknown[][]} rows
 * @returns {string}
 */
export function tableHTML(rows) {
  if (!rows.length) return '<table></table>';
  const head = rows[0].map((c) => `<th>${hEsc(c)}</th>`).join('');
  const body = rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${hEsc(c)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/**
 * @param {string[]} x
 * @param {Array<{ name: string, v: Array<number | null> }>} series
 * @param {(v: number) => string} f
 * @returns {string[][]}
 */
export function seriesTable(x, series, f) {
  return [
    ['period', ...series.map((s) => s.name)],
    ...x.map((l, i) => [l, ...series.map((s) => (s.v[i] == null ? '–' : f(/** @type {number} */ (s.v[i]))))]),
  ];
}

/**
 * @param {Array<[string, string?]> | null} cols
 * @param {string} rowsHtml
 * @param {number} [h]
 * @returns {string}
 */
export const scrollBox = (cols, rowsHtml, h) =>
  `<div class="scrollbox"${h ? ` style="max-height:${h}px"` : ''}>${cols ? `<div class="lh">${cols.map(([t, st]) => `<span style="${st || ''}">${hEsc(t)}</span>`).join('')}</div>` : ''}${rowsHtml}</div>`;

/**
 * @param {number[]} vals
 * @param {string} c
 * @param {number} [w]
 * @param {number} [h]
 * @param {boolean} [ghost]
 * @returns {string}
 */
export function spark(vals, c, w = 130, h = 28, ghost = false) {
  if (!vals.length) return '';
  const mx = Math.max(...vals, 1);
  const n = vals.length;
  /** @param {number} i */
  const X = (i) => 2 + (n <= 1 ? (w - 4) / 2 : (i * (w - 4)) / (n - 1));
  /** @param {number} v */
  const Y = (v) => h - 3 - (v / mx) * (h - 6);
  const d = vals.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" class="${ghost ? 'ghost' : ''}" aria-hidden="true"><path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" class="ln"/><circle cx="${X(n - 1)}" cy="${Y(vals[n - 1])}" r="2.5" fill="${c}"/></svg>`;
}

/**
 * @param {Array<{ l: string, v: number, lo?: number, text?: string, c?: string, segs?: Array<{ name: string, v: number, c: string }>, tip?: string, sub?: string, pre?: string }>} rows
 * @param {{ f: (v: number) => string, max?: number, lw?: number, vw?: number, ghost?: boolean, mono?: boolean }} o
 * @returns {string}
 */
export function hbars(rows, o) {
  const mx = o.max || Math.max(...rows.map((r) => r.v), 1);
  const labelStyle = `width:${o.lw || 150}px;flex:none${o.mono ? ';font-family:var(--font-mono)' : ''}`;
  return `<div class="${o.ghost ? 'ghost' : ''}">` + rows.map((r) => {
    const track = r.segs
      ? `<span style="flex:1;height:10px;position:relative;background:var(--grid);border-radius:4px;overflow:hidden;display:flex">${r.segs.filter((s) => s.v > 0).map((s) => `<i style="width:${Math.max(0.6, (s.v / mx) * 100)}%;height:100%;background:${s.c};flex:none" data-tip="${hEsc(r.l + ' · ' + s.name + ': ' + o.f(s.v))}"></i>`).join('')}</span>`
      : `<span style="flex:1;height:10px;position:relative;background:var(--grid);border-radius:4px"><i style="position:absolute;left:${((r.lo || 0) / mx) * 100}%;top:0;bottom:0;width:${Math.max(0.6, ((r.v - (r.lo || 0)) / mx) * 100)}%;background:${r.c || 'var(--seq-3)'};border-radius:4px;${o.ghost ? 'opacity:.35;outline:1px dashed currentColor' : ''}"></i></span>`;
    return `<div class="row" data-tip="${hEsc(r.tip || (r.l + ': ' + o.f(r.v)))}"><span style="${labelStyle}" class="grow">${r.pre || ''}${hEsc(r.l)}</span>${track}<span style="width:${o.vw || 70}px;text-align:right;font-variant-numeric:tabular-nums">${hEsc(r.text ?? o.f(r.v))}${r.sub ? ` <span class="mute">${hEsc(r.sub)}</span>` : ''}</span></div>`;
  }).join('') + '</div>';
}

/**
 * @param {number} w
 * @param {ChartOptions} o
 * @returns {string}
 */
export function lineChart(w, o) {
  const h = o.h || 170;
  const L = 46;
  const T = 14;
  const B = 24;
  const multi = o.series.length > 1;
  const nameW = !o.noEnd && multi && o.series.length <= 4 ? Math.min(100, Math.max(...o.series.map((s) => s.name.length)) * 6.3 + 14) : 0;
  const lastW = multi || o.noEnd ? 0 : 52;
  const R = Math.max(14, nameW, lastW);
  const iw = Math.max(40, w - L - R);
  const ih = h - T - B;
  const n = o.x.length;
  const all = o.series.flatMap((s) => (s.v || []).concat(s.hi || []).filter((v) => v != null));
  let mx = niceMax(Math.max(o.ref ? o.ref.v * 1.1 : 0, o.yMax ?? 0, .../** @type {number[]} */ (all), 1e-9) * 1.08);
  if (o.cap && mx > o.cap) mx = o.cap;
  /** @param {number} i */
  const X = (i) => L + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  /** @param {number} v */
  const Y = (v) => T + ih - (v / mx) * ih;
  let s = `<svg width="${w}" height="${h}" class="${o.ghost ? 'ghost' : ''}" role="img">`;
  for (const f of [0, 0.5, 1]) {
    const y = Y(mx * f);
    s += `<line class="${f ? 'grid' : 'base'}" x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}"/><text class="tick" x="${L - 6}" y="${y + 3.5}" text-anchor="end">${hEsc(o.f(mx * f))}</text>`;
  }
  if (o.ref) {
    const y = Y(o.ref.v);
    s += `<line x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}" stroke="var(--crit)" stroke-width="1.2" stroke-dasharray="5 3"/><text class="tick" x="${L + 4}" y="${y - 4}">${hEsc(o.ref.l)}</text>`;
  }
  s += xLabels(o.x, X, h - 6, iw, w);
  /** @type {Array<{ y: number, x: number, name: string, val: string }>} */
  const ends = [];
  for (const se of o.series) {
    if (se.hi) {
      let up = '';
      let dn = '';
      se.v.forEach((v, i) => {
        const hi = se.hi?.[i];
        if (v == null || hi == null) return;
        up += (up ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(hi).toFixed(1);
      });
      for (let i = se.v.length - 1; i >= 0; i--) {
        if (se.v[i] == null || se.hi[i] == null) continue;
        dn += 'L' + X(i).toFixed(1) + ',' + Y(/** @type {number} */ (se.v[i])).toFixed(1);
      }
      if (up) s += `<path d="${up + dn}Z" fill="${se.c}" fill-opacity=".16" stroke="none"/>`;
      let d2 = '';
      se.hi.forEach((v, i) => {
        if (v == null) return;
        d2 += (d2 ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1);
      });
      s += `<path d="${d2}" fill="none" stroke="${se.c}" stroke-width="1.2" stroke-dasharray="${se.dash ? '4 3' : ''}" opacity=".8"/>`;
      se.hi.forEach((v, i) => {
        if (v == null) return;
        s += `<circle cx="${X(i)}" cy="${Y(v)}" r="3" fill="var(--panel)" stroke="${se.c}" stroke-width="1.5"/><circle class="hit" cx="${X(i)}" cy="${Y(v)}" r="9" data-tip="${hEsc(se.name + ' p95, ' + o.x[i] + ': ' + o.f(v))}"/>`;
      });
    }
    let d = '';
    let dr = '';
    let pi = -1;
    se.v.forEach((v, i) => {
      if (v == null) return;
      const run = o.run && o.run[i];
      const pt = `${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
      if (run && pi >= 0) dr = `M${X(pi).toFixed(1)},${Y(/** @type {number} */ (se.v[pi])).toFixed(1)}L${pt}`;
      else d += (d && pi === i - 1 ? 'L' : 'M') + pt;
      pi = i;
    });
    s += `<path class="ln" d="${d}" fill="none" stroke="${se.c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${se.dash ? 'stroke-dasharray="5 4" opacity=".7"' : ''}/>`;
    if (dr) s += `<path d="${dr}" fill="none" stroke="${se.c}" stroke-width="2" stroke-dasharray="3 3" opacity=".6"/>`;
    let li = -1;
    se.v.forEach((v, i) => { if (v != null && !(o.run && o.run[i])) li = i; });
    const thin = n > 60;
    se.v.forEach((v, i) => {
      if (v == null) return;
      const run = o.run && o.run[i];
      const tip = `${se.name}${se.hi ? ' p50' : ''}, ${o.x[i]}${run ? ' (running, not final)' : ''}: ${o.f(v)}`;
      s += `<circle class="hit" cx="${X(i)}" cy="${Y(v)}" r="10" data-tip="${hEsc(tip)}"/><circle class="dot" cx="${X(i)}" cy="${Y(v)}" r="${i === li ? 4.5 : thin ? 1.6 : 3.5}" fill="${run ? 'var(--panel)' : se.c}" stroke="${run ? se.c : 'var(--panel)'}" stroke-width="${run ? 1.5 : thin && i !== li ? 0 : 2}"/>`;
    });
    if (li >= 0) ends.push({ y: Y(/** @type {number} */ (se.v[li])), x: X(li), name: se.name, val: o.f(/** @type {number} */ (se.v[li])) });
  }
  for (const m of o.marks || []) {
    const v = o.series[0]?.v[m.i];
    if (v == null) continue;
    const x = X(m.i);
    const y = Y(v);
    s += `<path class="cmark" d="M${x.toFixed(1)},${(y - 8).toFixed(1)}l6,8l-6,8l-6,-8Z" fill="var(--c4)" stroke="var(--panel)" stroke-width="2"/><circle class="hit" cx="${x}" cy="${y}" r="10" data-tip="${hEsc(m.tip)}"/>`;
  }
  if (multi && nameW) {
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
    for (const e of ends) s += `<text class="lab" x="${L + iw + 8}" y="${Math.min(h - B, e.y) + 4}">${hEsc(e.name)}</text>`;
  } else if (!multi && !o.noEnd && ends[0]) {
    const e = ends[0];
    const right = e.x > L + iw - 30;
    s += `<text class="labb" x="${right ? L + iw + 7 : e.x + 8}" y="${e.y + 4}">${hEsc(e.val)}</text>`;
  }
  return s + '</svg>';
}

/**
 * @param {number} w
 * @param {ChartOptions} o
 * @returns {string}
 */
export function barChart(w, o) {
  const h = o.h || 170;
  const L = 46;
  const R = 10;
  const T = 12;
  const B = 24;
  const iw = Math.max(40, w - L - R);
  const ih = h - T - B;
  const n = Math.max(1, o.x.length);
  const tot = o.x.map((_, i) => o.series.reduce((a, s) => a + (s.v[i] || 0), 0));
  const mx = o.max ?? niceMax(Math.max(...(o.stacked ? tot : o.series.flatMap((s) => s.v.map((v) => v || 0))), o.ref ? o.ref.v * 1.1 : 0, 1e-9) * 1.05);
  const band = iw / n;
  const bw = Math.min(o.bw || 24, band * 0.62);
  /** @param {number} i */
  const X = (i) => L + band * i + band / 2;
  /** @param {number} v */
  const Y = (v) => T + ih - (v / mx) * ih;
  let s = `<svg width="${w}" height="${h}" class="${o.ghost ? 'ghost' : ''}" role="img">`;
  for (const f of [0, 0.5, 1]) {
    const y = Y(mx * f);
    s += `<line class="${f ? 'grid' : 'base'}" x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}"/><text class="tick" x="${L - 6}" y="${y + 3.5}" text-anchor="end">${hEsc(o.f(mx * f))}</text>`;
  }
  s += xLabels(o.x.map(String), X, h - 6, iw + band, w);
  o.x.forEach((_, i) => {
    const run = o.run && o.run[i];
    let acc = 0;
    const ns = o.series.length;
    o.series.forEach((se, j) => {
      const v = se.v[i];
      if (v == null || v === 0) return;
      let x;
      let y;
      let hh;
      let ww;
      if (o.stacked) {
        const y0 = Y(acc);
        const y1 = Y(acc + v);
        acc += v;
        y = y1;
        hh = Math.max(1, y0 - y1 - (acc > v ? 2 : 0));
        x = X(i) - bw / 2;
        ww = bw;
      } else {
        ww = (bw - (ns - 1) * 2) / ns;
        x = X(i) - bw / 2 + j * (ww + 2);
        y = Y(v);
        hh = Y(0) - y;
      }
      s += `<rect class="mk" x="${x}" y="${y}" width="${Math.max(1, ww)}" height="${Math.max(1, hh)}" rx="2" fill="${se.c}" ${run ? 'fill-opacity=".35" stroke="' + se.c + '" stroke-dasharray="2 2"' : ''} ${se.dash ? 'fill-opacity=".25" stroke="' + se.c + '" stroke-dasharray="3 2"' : ''}/>`;
    });
    const tip = o.x[i] + (run ? ' (running, not final)' : '') + ': ' + o.series.map((se) => se.name + ' ' + o.f(se.v[i] || 0)).join(', ') + (ns > 1 && o.stacked ? ', total ' + o.f(tot[i]) : '');
    s += `<rect class="hit" x="${X(i) - band / 2}" y="${T}" width="${band}" height="${ih}" data-tip="${hEsc(tip)}"/>`;
  });
  if (o.ref) {
    const y = Y(o.ref.v);
    s += `<line x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}" stroke="var(--crit)" stroke-width="1.2" stroke-dasharray="5 3"/><text class="tick" x="${L + iw - 2}" y="${y - 4}" text-anchor="end">${hEsc(o.ref.l)}</text>`;
  }
  return s + '</svg>';
}

/**
 * @param {number} w
 * @param {ChartOptions} o
 * @returns {string}
 */
export function segBars(w, o) {
  const h = o.h || 150;
  const L = 46;
  const R = 10;
  const T = 10;
  const B = o.noX ? 6 : 24;
  const iw = Math.max(40, w - L - R);
  const ih = h - T - B;
  const n = Math.max(1, o.x.length);
  const tot = o.x.map((_, i) => o.series.reduce((a, s) => a + (s.v[i] || 0), 0));
  const mx = niceMax(Math.max(...tot, 1e-9) * 1.05);
  const band = iw / n;
  const bw = Math.min(o.bw || 26, band * 0.62);
  /** @param {number} i */
  const X = (i) => L + band * i + band / 2;
  /** @param {number} v */
  const Y = (v) => T + ih - (v / mx) * ih;
  let s = `<svg width="${w}" height="${h}" role="img">`;
  for (const f of [0, 1]) {
    const y = Y(mx * f);
    s += `<line class="${f ? 'grid' : 'base'}" x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}"/><text class="tick" x="${L - 6}" y="${y + 3.5}" text-anchor="end">${hEsc(o.f(mx * f))}</text>`;
  }
  if (!o.noX) s += xLabels(o.x.map(String), X, h - 6, iw + band, w);
  o.x.forEach((_, i) => {
    const run = o.run && o.run[i];
    let acc = 0;
    for (const se of o.series) {
      const v = se.v[i];
      if (!v) continue;
      const y0 = Y(acc);
      const y1 = Y(acc + v);
      acc += v;
      const hh = Math.max(1, y0 - y1 - (acc > v ? 1.5 : 0));
      s += `<rect class="mk" x="${X(i) - bw / 2}" y="${y1}" width="${bw}" height="${hh}" rx="2" fill="${se.c}" ${run ? 'fill-opacity=".35" stroke="' + se.c + '" stroke-dasharray="2 2"' : ''} data-tip="${hEsc(se.name + ', ' + o.x[i] + (run ? ' (running, not final)' : '') + ': ' + o.f(v))}"/>`;
    }
  });
  return s + '</svg>';
}

/**
 * @param {number | null | undefined} cur
 * @param {number | null | undefined} prev
 * @param {'up' | 'down' | 'flat'} [good]
 * @param {string} [vsLabel]
 * @returns {string}
 */
export function badge(cur, prev, good = 'flat', vsLabel = 'previous period') {
  if (cur == null || prev == null) return '';
  if (prev === 0 && cur === 0) return `<span class="bdg flat" data-tip="${hEsc('same as ' + vsLabel)}">= 0%</span>`;
  const ch = prev === 0 ? 1 : (cur - prev) / Math.abs(prev);
  const pct = Math.round(Math.abs(ch) * 100);
  if (Math.abs(ch) < 0.03) return `<span class="bdg flat" data-tip="${hEsc('within 3% of ' + vsLabel)}">→ flat</span>`;
  const up = ch > 0;
  if (good === 'flat') return `<span class="bdg neu" data-tip="${hEsc('neither good nor bad; vs ' + vsLabel)}">${up ? '▲' : '▼'} ${pct}%</span>`;
  const ok = (good === 'up') === up;
  return `<span class="bdg ${ok ? 'good' : 'bad'}" data-tip="${hEsc((ok ? 'better' : 'worse') + ' than ' + vsLabel)}">${up ? '▲' : '▼'} ${pct}% ${ok ? '✓' : '✗'}</span>`;
}

/**
 * @param {KpiItem[]} ks
 * @param {string} [vsLabel]
 * @returns {string}
 */
export function kpiStrip(ks, vsLabel = 'previous period') {
  return `<section class="pn kpis s12" aria-label="Key numbers">${ks.map((k) => {
    const val = k.v != null ? hEsc(k.v) : (k.f ? hEsc(k.f(/** @type {number} */ (k.cur))) : hEsc(k.cur));
    const tip = k.tip || (k.l + (k.prev != null && k.f ? ': previous ' + k.f(k.prev) : ''));
    const statusHtml = k.gap ? gapTag(k.gap) : badge(k.cur, k.prev, k.good || 'flat', k.vs || vsLabel);
    const subHtml = k.sub ? `<span class="ks">${hEsc(k.sub)}</span>` : '';
    return `<div class="kpi${k.gap ? ' gk' : ''}" data-tip="${hEsc(tip)}"><span class="kl">${hEsc(k.l)}</span><span class="kv">${val}</span><span class="kr">${statusHtml}${subHtml}</span></div>`;
  }).join('')}</section>`;
}

/** @param {string} topic */
export const nowLink = (topic) => `<a class="nowl" href="#live/${hEsc(topic)}" data-tip="Open the matching Live screen: what is happening now">now →</a>`;

/**
 * @param {PanelSpec} o
 * @param {PanelSpec[]} [drawQueue]
 * @param {{ lens?: string }} [ctx]
 * @returns {string}
 */
export function panel(o, drawQueue, ctx = {}) {
  if (o.draw && drawQueue) drawQueue.push(o);
  const tb = o.table ? `<button type="button" class="tbtn" data-tbl="${hEsc(o.id)}" aria-pressed="false" data-tip="Show the numbers as a table">Table</button>` : '';
  const gaps = o.gap ? (Array.isArray(o.gap) ? o.gap : [o.gap]).map(gapTag).join('') : '';
  const nowHtml = o.now && ctx.lens === 'audit' ? nowLink(o.now) : '';
  const tblHtml = o.table ? `<div class="tbl">${tableHTML(typeof o.table === 'function' ? o.table() : o.table)}</div>` : '';
  return `<section class="pn s${o.span || 6}${o.bare ? ' bare' : ''}${o.gap ? ' ghosted' : ''}" id="p-${hEsc(o.id)}"><div class="ph"><h2>${hEsc(o.t)}</h2><button type="button" class="info" data-tip="${hEsc('Helps you: ' + o.help)}" aria-label="About ${hEsc(o.t)}">i</button>${gaps}<span class="tools">${o.tools || ''}${nowHtml}${tb}</span></div>${o.leg || ''}<div class="viz" data-v="${hEsc(o.id)}">${o.html || ''}</div>${tblHtml}</section>`;
}

/** @param {string} title @param {string} [sub] */
export const groupHeader = (title, sub) => `<div class="grp-h"><b>${hEsc(title)}</b><span>${hEsc(sub || '')}</span></div>`;

/** @param {string} title @param {unknown[][]} rows */
export const detailTable = (title, rows) => `<details class="det"><summary>${hEsc(title)}</summary><div class="tblw">${tableHTML(rows)}</div></details>`;
