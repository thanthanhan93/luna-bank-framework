// Weekly unit-minutes shaping (p50 to p95 per CLI and ISO week, per role mini) and its range-bar SVG. Used by: bin/feature/ui/core/audit-catalog.mjs.
import { esc } from './api.mjs';
import { CLIS, ROLES, cliC, niceMax, xLabels } from './charts.mjs';
import { parseRowPeriod } from './audit-data.mjs';
import { classifyCli } from './audit-shaping.mjs';
import { comparePeriods, isoWeek } from '../../../entity/period.mjs';

const LOW_N = 5;
const CLIP_FACTOR = 4;
export const UNIT_MINI_ROLES = [...new Set([...ROLES, 'researcher'])];
export const OTHER_ROLE = 'other';

/**
 * @typedef {{ role: string, cli: string, week: string, p50: number, p95: number, n: number }} FoldedRow
 * @typedef {{ week: string, orig: string, p50: number, p95: number, n: number, low: boolean, running: boolean, clipped: boolean, folded: number, foldedRows: FoldedRow[] }} UnitWeekPoint
 * @typedef {{ cli: string, points: Array<UnitWeekPoint | null> }} UnitCliBars
 * @typedef {{ role: string, weeks: string[], max: number, clis: UnitCliBars[] }} UnitMini
 */

/** @param {string} raw */
const miniRole = (raw) => (UNIT_MINI_ROLES.includes(raw) ? raw : OTHER_ROLE);

/**
 * @param {import('./audit-data.mjs').MeasureRow[] | null | undefined} results
 * @param {string} measureId
 * @param {{ nowWeek?: string }} [opts]
 * @returns {UnitMini[]}
 */
export function shapeUnitWeeks(results, measureId, { nowWeek = isoWeek() } = {}) {
  const prefix = `${measureId}.`;
  /** @type {Map<string, { cli: string, role: string, orig: string, week: string, p50?: number, p95?: number, n: number }>} */
  const raw = new Map();
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || r.value == null || !Number.isFinite(Number(r.value))) continue;
    const parsed = parseRowPeriod(r);
    if (parsed.kind !== 'week' || !parsed.baseId.startsWith(prefix)) continue;
    const parts = parsed.baseId.slice(prefix.length).split('.');
    if (parts.length !== 3 || (parts[2] !== 'p50' && parts[2] !== 'p95')) continue;
    const key = `${parts[0]}\u0000${parts[1]}\u0000${parsed.period}`;
    const cur = raw.get(key) || { cli: classifyCli(parts[0]), role: miniRole(parts[1]), orig: parts[1], week: parsed.period, n: 0 };
    cur[/** @type {'p50' | 'p95'} */ (parts[2])] = Number(r.value);
    cur.n = typeof r.n === 'number' && Number.isFinite(r.n) ? r.n : cur.n;
    raw.set(key, cur);
  }
  /** @type {Map<string, Array<{ cli: string, role: string, orig: string, week: string, p50: number, p95: number, n: number }>>} */
  const groups = new Map();
  for (const e of raw.values()) {
    if (e.p50 == null || e.p95 == null) continue;
    const key = `${e.role}\u0000${e.cli}\u0000${e.week}`;
    const row = { cli: e.cli, role: e.role, orig: e.orig, week: e.week, p50: e.p50, p95: e.p95, n: e.n };
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  const pairs = [...groups.values()].map((rows) => {
    const drawn = rows.reduce((a, b) => (b.n > a.n ? b : a));
    const foldedRows = rows.filter((r) => r !== drawn).map((r) => ({ role: r.orig, cli: r.cli, week: r.week, p50: r.p50, p95: r.p95, n: r.n }));
    return { cli: drawn.cli, role: drawn.role, orig: drawn.orig, week: drawn.week, p50: drawn.p50, p95: drawn.p95, n: drawn.n, folded: new Set(rows.map((r) => r.orig)).size, foldedRows };
  });
  return [...UNIT_MINI_ROLES, OTHER_ROLE].map((role) => shapeMini(role, pairs.filter((p) => p.role === role), nowWeek));
}

/**
 * @param {string} role
 * @param {Array<{ cli: string, orig: string, week: string, p50: number, p95: number, n: number, folded: number, foldedRows: FoldedRow[] }>} rows
 * @param {string} nowWeek
 * @returns {UnitMini}
 */
function shapeMini(role, rows, nowWeek) {
  const weeks = [...new Set(rows.map((p) => p.week))].sort(comparePeriods);
  const topP50 = Math.max(0, ...rows.map((p) => p.p50));
  const base = Math.max(1e-9, topP50, ...rows.filter((p) => p.n >= LOW_N).map((p) => p.p95));
  const max = Math.max(1, Math.min(base, CLIP_FACTOR * topP50)) * 1.1;
  const axis = niceMax(max);
  const clis = [...CLIS, 'other'].filter((c) => rows.some((p) => p.cli === c)).map((cli) => ({
    cli,
    points: weeks.map((week) => {
      const p = rows.find((x) => x.cli === cli && x.week === week);
      if (!p) return null;
      const low = p.n < LOW_N;
      return { week, orig: p.orig, p50: p.p50, p95: p.p95, n: p.n, low, running: week === nowWeek, clipped: p.p95 > Math.min(CLIP_FACTOR * topP50, axis), folded: p.folded, foldedRows: p.foldedRows };
    }),
  }));
  return { role, weeks, max, clis };
}

/**
 * Range bars, one per week and CLI: dot at p50, bar up to p95.
 * @param {number} w
 * @param {UnitMini} mini
 * @param {number} [h]
 */
export function drawUnitWeeks(w, mini, h = 170) {
  const L = 38;
  const R = 10;
  const T = 12;
  const B = 24;
  const iw = Math.max(40, w - L - R);
  const ih = h - T - B;
  const mx = niceMax(mini.max);
  const n = mini.weeks.length;
  /** @param {number} i */
  const X = (i) => L + ((i + 0.5) / n) * iw;
  /** @param {number} v */
  const Y = (v) => T + ih - (Math.min(v, mx) / mx) * ih;
  let s = `<svg width="${w}" height="${h}" role="img">`;
  for (const f of [0, 0.5, 1]) {
    const y = Y(mx * f);
    s += `<line class="${f ? 'grid' : 'base'}" x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}"/><text class="tick" x="${L - 6}" y="${y + 3.5}" text-anchor="end">${esc(String(Math.round(mx * f * 10) / 10))}</text>`;
  }
  s += xLabels(mini.weeks.map((k) => k.slice(5)), X, h - 6, iw, w);
  mini.clis.forEach((cs, si) => {
    const c = cliC(cs.cli);
    const off = (si - (mini.clis.length - 1) / 2) * 14;
    cs.points.forEach((p, i) => {
      if (!p) return;
      const cx = X(i) + off;
      const top = p.clipped ? Y(mx) : Y(p.p95);
      const bot = Y(p.p50);
      const tip = esc(`${cs.cli} ${p.week}${mini.role === OTHER_ROLE ? ` (${p.orig})` : ''}: p50 ${p.p50}m, p95 ${p.p95}m, n=${p.n}${p.low ? ' (low n)' : ''}${p.running ? ' (running week)' : ''}${p.folded > 1 ? ` · shows the largest of ${p.folded} roles folded into other` : ''}`);
      const hollow = p.low || p.running;
      const fade = p.low ? ' opacity=".4"' : '';
      const dash = p.low ? ' stroke-dasharray="2 2"' : p.running ? ' stroke-dasharray="3 2"' : '';
      s += `<rect class="ubar" x="${cx - 4}" y="${top}" width="8" height="${Math.max(2, bot - top)}" rx="2" fill="${hollow ? 'none' : c}" fill-opacity=".45" stroke="${c}" stroke-width="1.2"${fade}${dash}/>`;
      s += `<circle class="dot" cx="${cx}" cy="${bot}" r="3.5" fill="${hollow ? 'var(--panel)' : c}" stroke="${c}" stroke-width="2"${fade}/>`;
      s += `<rect class="hit" x="${cx - 7}" y="${top}" width="14" height="${Math.max(2, bot - top) + 7}" fill="transparent" data-tip="${tip}"/>`;
      if (p.clipped) s += `<path d="M${cx - 5},${top + 7}L${cx + 5},${top + 7}L${cx},${top}Z" fill="${c}"${fade}/><text class="labb" x="${Math.min(cx + 8, w - 60)}" y="${top + 8}" style="fill:${c}"${fade}>p95 ${esc(String(Math.round(p.p95)))}m ↑</text>`;
    });
  });
  return s + '</svg>';
}
