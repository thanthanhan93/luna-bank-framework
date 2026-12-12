// Hook latency shaping and drawing: Live p50-to-p95 log bars per CLI and event, Audit weekly p50/p95 series per CLI. Used by: bin/feature/ui/views/live-reliability.mjs, bin/feature/ui/views/audit-reliability.mjs.
import { esc as hEsc } from './api.mjs';
import { CLIS, cliC } from './charts.mjs';
import { isoWeek, dayOf, monthOf, periodKind, monthOfWeek, monthOfDay, weekOfDay, comparePeriods } from '../../../entity/period.mjs';
import { combineSamples, commonCombineKind, sampleOf } from '../../../entity/audit-combine.mjs';

/** @typedef {{ cli: string, event: string, p50: number | null, p95: number | null, n: number | null }} HookLatencyRow */
/** @typedef {{ win?: string, rows?: HookLatencyRow[] }} HookLatencyPayload */
/** @typedef {Omit<import('../../../entity/audit-combine.mjs').MeasureRow, 'missing'> & { missing?: boolean | string[] }} HookLatencyMeasureRow */
/** @typedef {import('../../../entity/audit-combine.mjs').Sample} Sample */

const MEASURE_PREFIX = 'hook-latency-by-event.';
const EMPTY_LABEL = 'no hook timing in this window';

/** @param {number} ms */
export const fmtMs = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

/** @param {number | null | undefined} v */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * @param {HookLatencyPayload | null | undefined} payload
 * @returns {Array<HookLatencyRow | { cli: string, ghost: true }>}
 */
export function liveHookLatencyRows(payload) {
  const rows = (Array.isArray(payload?.rows) ? payload.rows : [])
    .filter((r) => r && typeof r.cli === 'string' && num(r.p50) != null);
  /** @type {Array<HookLatencyRow | { cli: string, ghost: true }>} */
  const out = [];
  const cliOrder = [...CLIS, ...new Set(rows.map((r) => r.cli).filter((c) => !CLIS.includes(c)))];
  for (const cli of cliOrder) {
    const mine = rows.filter((r) => r.cli === cli);
    if (mine.length) out.push(...mine);
    else if (CLIS.includes(cli)) out.push({ cli, ghost: true });
  }
  return out;
}

/**
 * @param {number} w
 * @param {ReturnType<typeof liveHookLatencyRows>} rows
 */
export function drawHookLatency(w, rows) {
  const L0 = 170;
  const R0 = 70;
  const iw = Math.max(40, w - L0 - R0);
  const rh = 28;
  const h = rows.length * rh + 24;
  /** @param {number} v */
  const lx = (v) => (Math.log10(Math.max(10, v) / 10) / Math.log10(1000)) * iw;
  let s = `<svg width="${w}" height="${h}" role="img">`;
  for (const t of [10, 100, 1000, 10000]) {
    s += `<line class="grid" x1="${L0 + lx(t)}" x2="${L0 + lx(t)}" y1="0" y2="${h - 18}"/><text class="tick" x="${L0 + lx(t)}" y="${h - 4}" text-anchor="middle">${t >= 1000 ? t / 1000 + ' s' : t + ' ms'}</text>`;
  }
  rows.forEach((r, i) => {
    const y = i * rh + 6;
    const cy = y + 9;
    if ('ghost' in r) {
      s += `<text class="lab" x="${L0 - 8}" y="${cy + 4}" text-anchor="end">${hEsc(r.cli)}</text>`
        + `<rect x="${L0}" y="${cy - 5}" width="${iw * 0.5}" height="10" rx="3" fill="none" stroke="var(--ghost)" stroke-dasharray="4 3" data-tip="${hEsc(`${r.cli}: ${EMPTY_LABEL}`)}"/>`
        + `<text class="tick" x="${L0 + iw * 0.5 + 8}" y="${cy + 4}">${EMPTY_LABEL}</text>`;
      return;
    }
    const col = cliC(r.cli);
    const p50 = /** @type {number} */ (num(r.p50));
    const p95 = num(r.p95);
    s += `<text class="lab" x="${L0 - 8}" y="${cy + 4}" text-anchor="end">${hEsc(`${r.cli} ${r.event}`)}</text>`;
    if (p95 != null) s += `<rect x="${L0 + lx(p50)}" y="${cy - 4}" width="${Math.max(2, lx(p95) - lx(p50))}" height="8" rx="3" fill="${col}" fill-opacity=".3"/>`;
    s += `<circle cx="${L0 + lx(p50)}" cy="${cy}" r="5" fill="${col}"/>`;
    if (p95 != null) s += `<circle cx="${L0 + lx(p95)}" cy="${cy}" r="3.5" fill="var(--panel)" stroke="${col}" stroke-width="1.5"/>`;
    const tip = `${r.cli} ${r.event}: p50 ${fmtMs(p50)}${p95 != null ? `, p95 ${fmtMs(p95)}` : ''}${r.n ? `, n ${r.n}` : ''}`;
    s += `<rect class="hit" x="${L0}" y="${y}" width="${iw}" height="${rh - 6}" data-tip="${hEsc(tip)}"/>`
      + `<text class="labb" x="${L0 + iw + 8}" y="${cy + 4}">${fmtMs(p50)}</text>`;
  });
  return s + '</svg>';
}

/** @param {ReturnType<typeof liveHookLatencyRows>} rows */
export function liveHookLatencyTable(rows) {
  return [
    ['cli', 'hook', 'p50 ms', 'p95 ms', 'n'],
    ...rows.map((r) => ('ghost' in r
      ? [r.cli, EMPTY_LABEL, '–', '–', '–']
      : [r.cli, r.event, String(Math.round(/** @type {number} */ (num(r.p50)))), num(r.p95) == null ? '–' : String(Math.round(/** @type {number} */ (r.p95))), r.n == null ? '–' : String(r.n)])),
  ];
}

/**
 * Shape `hook-latency-by-event` measure rows for one event into per-CLI p50/p95 series in seconds.
 * At per=month a month row the engine computed from raw durations wins over week and day rows rolled up into that month; per=week and per=day ignore month rows.
 *
 * @param {HookLatencyMeasureRow[] | null | undefined} results
 * @param {{ event?: string, per?: 'day' | 'week' | 'month', nowDay?: string, nowWeek?: string, nowMonth?: string }} [opts]
 */
export function shapeAuditHookLatency(results, opts = {}) {
  const event = opts.event || 'SessionStart';
  const per = opts.per || 'week';
  /** @typedef {{ p50?: Sample, p95?: Sample }} RowCell */
  /** @type {Map<string, Map<string, RowCell>>} */
  const dayByCli = new Map();
  /** @type {Map<string, Map<string, RowCell>>} */
  const weekByCli = new Map();
  /** @type {Map<string, Map<string, RowCell>>} */
  const monthByCli = new Map();
  /** @type {HookLatencyMeasureRow[]} */
  const matched = [];
  for (const r of results || []) {
    if (!r || typeof r.id !== 'string' || !r.id.startsWith(MEASURE_PREFIX)) continue;
    if (typeof r.period !== 'string' || num(r.value) == null) continue;
    const own = periodKind(r.period);
    if (own !== 'day' && own !== 'week' && own !== 'month') continue;
    const parts = r.id.slice(MEASURE_PREFIX.length).split('.');
    const stat = parts.pop();
    const cli = parts.shift();
    if (!cli || (stat !== 'p50' && stat !== 'p95') || parts.join('.') !== event || !CLIS.includes(cli)) continue;
    matched.push(r);
    const target = own === 'day' ? dayByCli : own === 'week' ? weekByCli : monthByCli;
    let periodsMap = target.get(cli);
    if (!periodsMap) target.set(cli, periodsMap = new Map());
    const cell = periodsMap.get(r.period) || {};
    cell[stat] = sampleOf(/** @type {import('../../../entity/audit-combine.mjs').MeasureRow} */ (r));
    periodsMap.set(r.period, cell);
  }
  const agg = commonCombineKind(matched);

  /** Join the cells of one bucket per stat by the measure's combine kind, in seconds. @param {RowCell[]} cells */
  const combineCells = (cells) => {
    /** @type {{ p50?: number, p95?: number }} */
    const out = {};
    for (const stat of /** @type {const} */ (['p50', 'p95'])) {
      const list = cells.flatMap((c) => (c[stat] ? [c[stat]] : []));
      const v = list.length ? combineSamples(list, agg).value : null;
      if (v != null) out[stat] = v / 1000;
    }
    return out;
  };

  /** @param {Map<string, RowCell>} src @param {(p: string) => string | null} bucketOf @param {Map<string, { p50?: number, p95?: number }>} dest */
  const rollup = (src, bucketOf, dest) => {
    /** @type {Map<string, RowCell[]>} */
    const groups = new Map();
    for (const [p, cell] of src) {
      const b = bucketOf(p);
      if (b === null) continue;
      let list = groups.get(b);
      if (!list) groups.set(b, list = []);
      list.push(cell);
    }
    for (const [b, list] of groups) if (!dest.has(b)) dest.set(b, combineCells(list));
  };
  /** @param {string} p */
  const monthOfPeriod = (p) => (periodKind(p) === 'day' ? monthOfDay(p) : monthOfWeek(p));

  const useDay = dayByCli.size > 0 && per === 'day';
  const useMonth = per === 'month';
  const nowLimit = useDay
    ? (opts.nowDay || dayOf(Date.now()))
    : useMonth
      ? (opts.nowMonth || monthOf(Date.now()))
      : (opts.nowWeek || isoWeek());
  /** @type {Map<string, Map<string, { p50?: number, p95?: number }>>} */
  const byCli = new Map();
  const periodSet = new Set();
  for (const cli of CLIS) {
    /** @type {Map<string, { p50?: number, p95?: number }>} */
    const merged = new Map();
    const wMap = weekByCli.get(cli);
    const dMap = dayByCli.get(cli);
    const mMap = monthByCli.get(cli);
    if (useDay) {
      if (dMap) for (const [p, cell] of dMap) merged.set(p, combineCells([cell]));
    } else if (useMonth) {
      if (mMap) for (const [p, cell] of mMap) merged.set(p, combineCells([cell]));
      rollup(new Map([...(wMap ?? []), ...(dMap ?? [])]), monthOfPeriod, merged);
    } else {
      if (wMap) for (const [p, cell] of wMap) merged.set(p, combineCells([cell]));
      if (dMap) rollup(dMap, weekOfDay, merged);
    }
    if (merged.size) {
      byCli.set(cli, merged);
      for (const p of merged.keys()) periodSet.add(p);
    }
  }

  const weeks = [...periodSet].sort(comparePeriods);
  const series = CLIS.filter((c) => byCli.has(c)).map((cli) => {
    const m = byCli.get(cli);
    return {
      cli,
      name: `${cli} ${event}`,
      c: cliC(cli),
      v: weeks.map((wk) => m?.get(wk)?.p50 ?? null),
      hi: weeks.map((wk) => m?.get(wk)?.p95 ?? null),
    };
  });
  return {
    weeks,
    run: weeks.map((wk) => wk === nowLimit),
    series,
    absent: CLIS.filter((c) => !byCli.has(c)),
  };
}

/** @param {ReturnType<typeof shapeAuditHookLatency>} shaped */
export function auditHookLatencyTable(shaped) {
  const fmt = (/** @type {number | null} */ v) => (v == null ? '–' : v.toFixed(1));
  /** @type {string[][]} */
  const rows = [['week', 'cli', 'p50 s', 'p95 s']];
  shaped.weeks.forEach((wk, i) => {
    for (const s of shaped.series) {
      if (s.v[i] != null || s.hi[i] != null) rows.push([wk, s.cli, fmt(s.v[i]), fmt(s.hi[i])]);
    }
  });
  return rows;
}
