// Measure engine: loads history rows, cuts windows, runs each measure's compute.
import { KIND_TABLE, checkRow } from '../../entity/audit-kinds.mjs';
import { schemaPaths } from '../../entity/audit-schema.mjs';
import { readHistory } from '../../entity/audit-history.mjs';
import { cut } from './windows.mjs';
import { FOREVER } from './forever.mjs';
import { MEASURES } from './measures.mjs';

const pick = (row, paths) => {
  const out = {};
  for (const p of paths) {
    const parts = p.split('.');
    let from = row, to = out;
    for (let i = 0; i < parts.length; i++) {
      if (from === null || typeof from !== 'object' || !(parts[i] in from)) break;
      if (i === parts.length - 1 || from[parts[i]] === null) { to[parts[i]] = from[parts[i]]; break; }
      else { to[parts[i]] ??= Array.isArray(from[parts[i]]) ? [] : {}; to = to[parts[i]]; from = from[parts[i]]; }
    }
  }
  return out;
};

const GROUPING = ['week', 'at'];
export const project = (row, fields) => ({ ...pick(row, GROUPING), ...pick(row, fields) });

const stripCommon = r => { const f = { ...r }; delete f.v; delete f.kind; delete f.key; delete f.week; delete f.at; return f; };

export function loadKinds(bank, names) {
  const byKind = Object.fromEntries(names.map(k => [k, []])), skipped = [];
  for (const r of readHistory(bank)) {
    if (!(r.kind in byKind)) continue;
    const problems = checkRow(r.kind, stripCommon(r), r.v);
    if (problems.length) skipped.push(`${r.kind} ${r.key}: ${problems[0]}`);
    else byKind[r.kind].push(r);
  }
  return { byKind, skipped };
}

const missingFields = (m, rowsByKind) => {
  const out = new Set();
  for (const [kind, fields] of Object.entries(m.inputs.kinds)) for (const r of rowsByKind[kind] ?? []) {
    const have = new Set(schemaPaths(KIND_TABLE[kind].fields[r.v ?? KIND_TABLE[kind].v] ?? {}));
    for (const f of fields) if (!have.has(f)) out.add(`${kind}.${f}`);
  }
  return [...out].sort();
};

/**
 * @param {{ id: string, unit: string, current?: boolean, window: unknown, inputs: { kinds: Record<string, string[]>, forever?: string[] }, compute: (rows: Record<string, unknown[]>, ctx: { period: string, now: number, forever: Record<string, unknown> }) => Array<{ suffix?: string, period?: string, value: number | null, n: number, unit?: string, missing?: string[], covers?: unknown }> }} m
 * @param {Record<string, Array<Record<string, unknown>>>} rowsByKind
 * @param {{ now?: number, forever?: Record<string, unknown> }} [opts]
 */
export function runMeasure(m, rowsByKind, { now, forever = {} } = {}) {
  const out = [];
  try {
    for (const { period, rowsByKind: cutRows } of cut(m.window, rowsByKind, now)) {
      const lacking = missingFields(m, cutRows);
      const rows = Object.fromEntries(Object.entries(m.inputs.kinds).map(([k, fields]) => [k, (cutRows[k] ?? []).map(r => project(r, fields))]));
      const ctx = { period, now, forever: Object.fromEntries((m.inputs.forever ?? []).map(n => [n, forever[n]])) };
      for (const { suffix, period: p, value, n, unit, missing = [], covers } of m.compute(rows, ctx)) out.push({ id: suffix ? `${m.id}.${suffix}` : m.id, period: p ?? period, value, n, unit: unit ?? m.unit, missing: [...missing, ...lacking], ...(covers && { covers }), ...(m.current && { current: true }) });
    }
  } catch (e) { return [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: e.message }]; }
  return out;
}

/** @param {{ bank?: string, now?: number, ids?: string[] | null, offline?: boolean, list?: typeof MEASURES, loaders?: typeof FOREVER }} [opts] */
export async function runMeasures({ bank, now = Date.now(), ids = null, offline = false, list = MEASURES, loaders = FOREVER } = {}) {
  const results = [], skippedRows = [], skippedMeasures = [], foreverCache = new Map();
  for (const { name, load } of list) {
    if (ids && !ids.includes(name)) continue;
    const m = (await load()).default;
    const need = m.inputs.forever ?? [];
    if (offline && need.includes('prs')) { skippedMeasures.push(m.id); continue; }
    const { byKind, skipped } = loadKinds(bank, Object.keys(m.inputs.kinds));
    skippedRows.push(...skipped);
    const forever = {};
    let failure = null;
    for (const n of need) {
      if (!loaders[n]) { failure = `no forever loader ${n}`; break; }
      if (foreverCache.has(n)) { forever[n] = foreverCache.get(n); continue; }
      try { const v = loaders[n]({ bank, now }); forever[n] = v; foreverCache.set(n, v); } catch (e) { failure = e.message; break; }
    }
    results.push(...(failure ? [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: failure }] : runMeasure(m, byKind, { now, forever })));
  }
  return { results, skippedRows: [...new Set(skippedRows)], skippedMeasures };
}
