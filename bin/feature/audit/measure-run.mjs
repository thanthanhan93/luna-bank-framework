// Measure engine. A measure `{id, row, inputs: {kinds: {<kind>: [fields]}, forever: [...]}, window, unit, compute(rows, ctx), cases}` runs when the report runs; nothing is stored.
// Result shape: { id, period, value, n, unit, missing, error }; `compute` returns `[{suffix?, value, n, missing?, covers?}]` per period, the runner adds id, period and unit.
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
      if (i === parts.length - 1) to[parts[i]] = from[parts[i]];
      else { to[parts[i]] ??= Array.isArray(from[parts[i]]) ? [] : {}; to = to[parts[i]]; from = from[parts[i]]; }
    }
  }
  return out;
};

const GROUPING = ['week', 'at'];
export const project = (row, fields) => ({ ...pick(row, GROUPING), ...pick(row, fields) });

const stripCommon = ({ v, kind, key, week, at, ...f }) => f;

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

// A declared field the row's own version lacks is reported missing, never inferred.
const missingFields = (m, rowsByKind) => {
  const out = new Set();
  for (const [kind, fields] of Object.entries(m.inputs.kinds)) for (const r of rowsByKind[kind] ?? []) {
    const have = new Set(schemaPaths(KIND_TABLE[kind].fields[r.v ?? KIND_TABLE[kind].v] ?? {}));
    for (const f of fields) if (!have.has(f)) out.add(`${kind}.${f}`);
  }
  return [...out].sort();
};

export function runMeasure(m, rowsByKind, { now, forever = {} } = {}) {
  const out = [];
  try {
    for (const { period, rowsByKind: cutRows } of cut(m.window, rowsByKind, now)) {
      const lacking = missingFields(m, cutRows);
      const rows = Object.fromEntries(Object.entries(m.inputs.kinds).map(([k, fields]) => [k, (cutRows[k] ?? []).map(r => project(r, fields))]));
      const ctx = { now, forever: Object.fromEntries((m.inputs.forever ?? []).map(n => [n, forever[n]])) };
      for (const { suffix, value, n, missing = [], covers } of m.compute(rows, ctx)) out.push({ id: suffix ? `${m.id}.${suffix}` : m.id, period, value, n, unit: m.unit, missing: [...missing, ...lacking], ...(covers && { covers }) });
    }
  } catch (e) { return [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: e.message }]; }
  return out;
}

export async function runMeasures({ bank, now = Date.now(), ids = null, offline = false, list = MEASURES, loaders = FOREVER } = {}) {
  const results = [], skippedRows = [], skippedMeasures = [];
  for (const { name, load } of list) {
    if (ids && !ids.includes(name)) continue;
    const m = (await load()).default;
    const need = m.inputs.forever ?? [];
    if (offline && need.includes('prs')) { skippedMeasures.push(m.id); continue; }
    const { byKind, skipped } = loadKinds(bank, Object.keys(m.inputs.kinds));
    skippedRows.push(...skipped);
    const forever = {};
    let failure = null;
    for (const n of need) { if (!loaders[n]) failure = `no forever loader ${n}`; else forever[n] = loaders[n]({ bank, now }); }
    results.push(...(failure ? [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: failure }] : runMeasure(m, byKind, { now, forever })));
  }
  return { results, skippedRows: [...new Set(skippedRows)], skippedMeasures };
}
