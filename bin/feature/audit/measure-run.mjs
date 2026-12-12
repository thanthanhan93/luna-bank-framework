// Measure engine: loads history rows, cuts windows, runs each measure's compute.
import { KIND_TABLE, checkRow } from '../../entity/audit-kinds.mjs';
import { schemaPaths } from '../../entity/audit-schema.mjs';
import { readHistoryCached } from '../../entity/audit-history.mjs';
import { combineKindOf } from '../../entity/audit-combine.mjs';
import { cut, cutCoarser, COARSER } from './windows.mjs';
import { FOREVER } from './forever.mjs';
import { MEASURES } from './measures.mjs';

/** @param {Record<string, unknown>} row @param {string[]} paths @returns {Record<string, unknown>} */
const pick = (row, paths) => {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const p of paths) {
    const parts = p.split('.');
    /** @type {Record<string, unknown>} */
    let from = row;
    /** @type {Record<string, unknown>} */
    let to = out;
    for (let i = 0; i < parts.length; i++) {
      if (from === null || typeof from !== 'object' || !(parts[i] in from)) break;
      if (i === parts.length - 1 || from[parts[i]] === null) { to[parts[i]] = from[parts[i]]; break; }
      else { to[parts[i]] ??= Array.isArray(from[parts[i]]) ? [] : {}; to = /** @type {Record<string, unknown>} */ (to[parts[i]]); from = /** @type {Record<string, unknown>} */ (from[parts[i]]); }
    }
  }
  return out;
};

const GROUPING = ['week', 'at'];
/** @param {Record<string, unknown>} row @param {string[]} fields */
export const project = (row, fields) => ({ ...pick(row, GROUPING), ...pick(row, fields) });

/** @param {Record<string, unknown>} r */
const stripCommon = r => { const f = { ...r }; delete f.v; delete f.kind; delete f.key; delete f.week; delete f.at; return f; };

/** @param {string} bank One history read; each row is validated once however many measures ask for its kind. */
export function historyLoader(bank) {
  const rows = readHistoryCached(bank);
  /** @type {Map<unknown, string[]>} */
  const verdicts = new Map();
  /** @param {string[]} names */
  return names => {
    /** @type {Record<string, Array<Record<string, unknown>>>} */
    const byKind = Object.fromEntries(names.map(k => [k, []]));
    /** @type {string[]} */
    const skipped = [];
    for (const r of rows) {
      if (!(r.kind in byKind)) continue;
      let problems = verdicts.get(r);
      if (!problems) { problems = checkRow(r.kind, stripCommon(r), r.v); verdicts.set(r, problems); }
      if (problems.length) skipped.push(`${r.kind} ${r.key}: ${problems[0]}`);
      else byKind[r.kind].push(r);
    }
    return { byKind, skipped };
  };
}

/** @param {string} bank @param {string[]} names */
export const loadKinds = (bank, names) => historyLoader(bank)(names);

const EMPTY_SCHEMA = {};
/** @type {WeakMap<object, Set<string>>} */
const pathsOf = new WeakMap();
/** @param {Record<string, unknown>} schema */
const schemaPathSet = schema => {
  let set = pathsOf.get(schema);
  if (!set) { set = new Set(schemaPaths(schema)); pathsOf.set(schema, set); }
  return set;
};

/** @param {{ inputs: { kinds: Record<string, string[]> } }} m @param {Record<string, Array<Record<string, unknown>>>} rowsByKind */
const missingFields = (m, rowsByKind) => {
  const table = /** @type {Record<string, { v: number, fields: Record<number, Record<string, unknown>> }>} */ (KIND_TABLE);
  const out = new Set();
  for (const [kind, fields] of Object.entries(m.inputs.kinds)) for (const r of rowsByKind[kind] ?? []) {
    const have = schemaPathSet(table[kind].fields[/** @type {number} */ (r.v) ?? table[kind].v] ?? EMPTY_SCHEMA);
    for (const f of fields) if (!have.has(f)) out.add(`${kind}.${f}`);
  }
  return [...out].sort();
};

/** @typedef {{ id: string, unit: string, current?: boolean, coarser?: boolean, window: unknown, combine: unknown, inputs: { kinds: Record<string, string[]>, forever?: string[] }, compute: (rows: Record<string, unknown[]>, ctx: { period: string, now: number, forever: Record<string, unknown> }) => Array<{ suffix?: string, period?: string, value: number | null, n: number, num?: number, den?: number, samples?: number[], unit?: string, missing?: string[], covers?: Record<string, unknown> }> }} Measure */

/**
 * A measure that declares `coarser: true` gets its recompute results computed at the coarser calendar grains of its window.
 * Its compute must treat the rows of a period as a bag (a week holds seven days of rows), and its inputs are history rows only: a forever source is not cut by period.
 * @param {Measure} m
 * @returns {Array<'week' | 'month'>}
 */
const coarserGrains = m => (m.coarser === true && typeof m.window === 'string' ? COARSER[m.window] ?? [] : []);

/**
 * @typedef {{ id: string, period: string | null, value: number | null, n: number, unit: string, combine?: import('../../entity/audit-combine.mjs').CombineKind, missing: string[], num?: number, den?: number, samples?: number[], covers?: Record<string, unknown>, current?: boolean, coarser?: boolean, error?: string }} Result
 * @typedef {Result & { explicitPeriod?: boolean }} PeriodResult
 */

/**
 * One period's results.
 * @returns {PeriodResult[]}
 * @param {Measure} m @param {string} period @param {Record<string, Array<Record<string, unknown>>>} cutRows @param {number} now @param {Record<string, unknown>} forever
 */
function periodResults(m, period, cutRows, now, forever) {
  const lacking = missingFields(m, cutRows);
  const rows = Object.fromEntries(Object.entries(m.inputs.kinds).map(([k, fields]) => [k, (cutRows[k] ?? []).map(/** @param {Record<string, unknown>} r */ r => project(r, fields))]));
  const ctx = { period, now, forever: Object.fromEntries((m.inputs.forever ?? []).map(n => [n, forever[n]])) };
  return m.compute(rows, ctx).map(({ suffix, period: p, value, n, num, den, samples, unit, missing = [], covers }) => ({ id: suffix ? `${m.id}.${suffix}` : m.id, explicitPeriod: p !== undefined, period: p ?? period, value, n, unit: unit ?? m.unit, combine: combineKindOf(m.combine, suffix ?? ''), missing: [...missing, ...lacking], ...(num !== undefined && { num, den }), ...(samples && { samples }), ...(covers && { covers }), ...(m.current && { current: true }) }));
}

/** @param {PeriodResult} r @returns {Result} */
const withoutExplicit = r => { const out = { ...r }; delete out.explicitPeriod; return out; };

/**
 * @param {Measure} m
 * @param {Record<string, Array<Record<string, unknown>>>} rowsByKind
 * @param {{ now?: number, forever?: Record<string, unknown> }} [opts]
 */
export function runMeasure(m, rowsByKind, { now, forever = {} } = {}) {
  /** @type {Result[]} */
  const out = [];
  try {
    for (const { period, rowsByKind: cutRows } of cut(/** @type {string} */ (m.window), rowsByKind, /** @type {number} */ (now))) out.push(...periodResults(m, /** @type {string} */ (period), cutRows, /** @type {number} */ (now), forever).map(withoutExplicit));
  } catch (e) { const err = /** @type {Error} */ (e); return [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: err.message }]; }
  return out;
}

/**
 * The `recompute` results of a measure at each coarser calendar grain than its window (`coarser: true`), computed over that period's own rows: finer results of a recompute measure cannot be joined, so the engine computes the week and the month itself.
 * A result the window already gives for the same id and period is not repeated.
 * @param {Measure} m
 * @param {Record<string, Array<Record<string, unknown>>>} rowsByKind
 * @param {{ now?: number, forever?: Record<string, unknown> }} [opts]
 */
export function runCoarserGrains(m, rowsByKind, { now, forever = {} } = {}) {
  /** @type {Result[]} */
  const out = [];
  const grains = coarserGrains(m);
  if (!grains.length) return [];
  const own = runMeasure(m, rowsByKind, { now, forever });
  if (own.some(r => r.error)) return [];
  const seen = new Set(own.map(r => `${r.id}\0${r.period}`));
  try {
    for (const grain of grains) for (const { period, rowsByKind: cutRows } of cutCoarser(/** @type {string} */ (m.window), grain, rowsByKind)) {
      for (const r of periodResults(m, /** @type {string} */ (period), cutRows, /** @type {number} */ (now), forever)) {
        const key = `${r.id}\0${r.period}`;
        if (r.combine !== 'recompute' || r.explicitPeriod || seen.has(key)) continue;
        seen.add(key);
        out.push({ ...withoutExplicit(r), coarser: true });
      }
    }
  } catch (e) { const err = /** @type {Error} */ (e); return [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: err.message }]; }
  return out;
}

/** @param {{ bank?: string, now?: number, ids?: string[] | null, offline?: boolean, list?: typeof MEASURES, loaders?: typeof FOREVER }} [opts] */
export async function runMeasures({ bank, now = Date.now(), ids = null, offline = false, list = MEASURES, loaders = FOREVER } = {}) {
  const b = /** @type {string} */ (bank);
  const loaderMap = /** @type {Record<string, (opts: { bank: string, now: number }) => unknown>} */ (loaders);
  const results = [], skippedRows = [], skippedMeasures = [], foreverCache = new Map(), kindsOf = historyLoader(b);
  for (const { name, load } of list) {
    if (ids && !ids.includes(name)) continue;
    const m = /** @type {Parameters<typeof runMeasure>[0]} */ (/** @type {unknown} */ ((await load()).default));
    const need = m.inputs.forever ?? [];
    if (offline && need.includes('prs')) { skippedMeasures.push(m.id); continue; }
    const { byKind, skipped } = kindsOf(Object.keys(m.inputs.kinds));
    skippedRows.push(...skipped);
    /** @type {Record<string, unknown>} */
    const forever = {};
    let failure = null;
    for (const n of need) {
      if (!loaderMap[n]) { failure = `no forever loader ${n}`; break; }
      if (foreverCache.has(n)) { forever[n] = foreverCache.get(n); continue; }
      try { const v = loaderMap[n]({ bank: b, now }); forever[n] = v; foreverCache.set(n, v); } catch (e) { const err = /** @type {Error} */ (e); failure = err.message; break; }
    }
    results.push(...(failure ? [{ id: m.id, period: null, value: null, n: 0, unit: m.unit, missing: [], error: failure }] : [...runMeasure(m, byKind, { now, forever }), ...runCoarserGrains(m, byKind, { now, forever })]));
  }
  return { results, skippedRows: [...new Set(skippedRows)], skippedMeasures };
}
